import { InstancedMesh, Matrix4 } from "three";
import { hasCustomShader, hasSameLook, isOpaqueMaterial, isSameMaterial } from "../lib/materials";
import Scene from "./Scene";
import type { BufferGeometry, Material, Mesh, Object3D } from "three";
import type Element from "../entities/Element";
import type Entity from "../entities/Entity";

export interface InstancingMember {
    mesh: any;
    material: Material;
    element: Entity;
    matrix: Matrix4 | null;
    ejected: boolean;
}

export interface InstancingGroup {
    geometry: BufferGeometry;
    /**
     * What the batch is drawn with: always our own copy. THREE prepares a material's program for
     * single objects or for an InstancedMesh, so one that is used for both draws wrongly. Never
     * `transparent`, so that the batch is drawn with the solid objects.
     */
    material: any;
    /** The material every member uses, when it is one object: changing it changes the batch. */
    shared: any;
    /** Whether the members' materials are marked transparent (see isOpaqueMaterial). */
    transparent: boolean;
    castShadow: boolean;
    receiveShadow: boolean;
    instancedMesh: InstancedMesh;
    members: InstancingMember[];
}

export interface InstancingStats {
    groups: number;
    meshes: number;
}

// Every frame compares the values games animate. The rest are compared for one member in this many
// per frame, so a change to one of those is drawn within as many frames.
const FULL_COMPARE_INTERVAL = 16;
// A mesh that left its batch may come back after this many frames. The wait doubles each time it
// leaves, so that one whose material a script keeps changing does not force a rebuild for ever.
const FIRST_WAIT = 60;
const EDITOR_LAYERS_MASK = (1 << 1) | (1 << 2);
// Built on first use so that importing this module never needs a full THREE.Matrix4.
let zeroScaleMatrix: Matrix4 = null;
const getZeroScaleMatrix = (): Matrix4 => {
    if (!zeroScaleMatrix) zeroScaleMatrix = new Matrix4().makeScale(0, 0, 0);
    return zeroScaleMatrix;
};

const groupKey = (mesh: any): string =>
    [
        mesh.geometry.uuid,
        Boolean(mesh.castShadow),
        Boolean(mesh.receiveShadow),
        Boolean(mesh.material.transparent),
    ].join("|");

// Makes `copy` draw like `material`. Returns false when it cannot.
const copyMaterial = (copy: any, material: any): boolean => {
    copy.copy(material);
    copy.transparent = false;
    copy.needsUpdate = true;
    return isSameMaterial(copy, material);
};

const hasHiddenAncestor = (mesh: Object3D): boolean => {
    let current = mesh.parent;
    while (current) {
        if (current.visible === false) return true;
        current = current.parent;
    }
    return false;
};

const isEligible = (mesh: any): boolean => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh) return false;
    // Only leaf meshes: a mesh with children would be hidden together with them.
    if (mesh.children.length > 0) return false;
    // Hidden by someone else: leave it alone (a mesh hidden by instancing was already shown).
    if (mesh.visible === false) return false;
    if (!mesh.geometry || !mesh.material) return false;
    if (Array.isArray(mesh.material) || hasCustomShader(mesh.material)) return false;
    if ((mesh.layers.mask & EDITOR_LAYERS_MASK) !== 0) return false;
    return true;
};

// Hidden source meshes must serialise as if they were visible: `Object3D.toJSON` writes
// `visible: false`, and element bodies are embedded in saves and in the hierarchy.
const hideMesh = (mesh: Mesh): void => {
    const serialise = mesh.toJSON;

    mesh.visible = false;
    // userData is copied by Object3D.clone, so a clone of a batched mesh stays recognisable
    // as hidden by us (and not by the user).
    mesh.userData.mageInstancingHidden = true;
    mesh.toJSON = function (meta?: any) {
        const visible = this.visible;
        this.visible = true;
        try {
            const output = serialise.call(this, meta);
            const object = output && output.object;

            // Object3D.toJSON embeds userData by reference: copy it without our tag, and drop
            // it when empty, exactly as the untouched mesh would have serialised.
            if (object && object.userData) {
                // eslint-disable-next-line @typescript-eslint/no-unused-vars
                const { mageInstancingHidden, ...userData } = object.userData;
                if (Object.keys(userData).length > 0) {
                    object.userData = userData;
                } else {
                    delete object.userData;
                }
            }

            return output;
        } finally {
            this.visible = visible;
        }
    };
};

const showMesh = (mesh: Mesh): void => {
    mesh.visible = true;
    delete mesh.userData.mageInstancingHidden;
    delete mesh.toJSON;
};

/**
 * Draws repeated identical meshes of model elements as one THREE.InstancedMesh each, without
 * touching the elements themselves. Only drawing is redirected: the source meshes stay in the
 * scene (hidden), so picking, physics, scripts and serialisation are unchanged.
 */
export class Instancing {
    declare enabled: boolean;
    declare dirty: boolean;
    declare elementsVersion: number;
    declare groups: InstancingGroup[];
    declare frame: number;
    /** Meshes that left a batch: how long they wait, and the frame they may come back. */
    declare waiting: WeakMap<Object3D, { wait: number; until: number }>;
    declare nextReturn: number;

    constructor() {
        this.enabled = false;
        this.dirty = false;
        this.elementsVersion = -1;
        this.groups = [];
        this.frame = 0;
        this.waiting = new WeakMap();
        this.nextReturn = Infinity;
    }

    isEnabled(): boolean {
        return this.enabled;
    }

    setEnabled(flag: boolean): void {
        const enabled = Boolean(flag);

        if (enabled === this.enabled) return;

        this.enabled = enabled;

        if (enabled) {
            this.waiting = new WeakMap();
            this.nextReturn = Infinity;
            this.dirty = true;
        } else {
            this.clear();
            const scene = Scene.getScene();
            if (scene) scene.autoUpdate = true;
            this.dirty = false;
            this.elementsVersion = -1;
        }
    }

    markDirty(): void {
        this.dirty = true;
    }

    getStats(): InstancingStats {
        return {
            groups: this.groups.length,
            meshes: this.groups.reduce((total, group) => total + group.members.length, 0),
        };
    }

    update(): void {
        if (!this.enabled) return;

        const scene = Scene.getScene();
        if (!scene) return;

        // Scene.add/remove bump elementsVersion: a changed counter means the elements changed.
        if (Scene.elementsVersion !== this.elementsVersion) {
            this.elementsVersion = Scene.elementsVersion;
            this.dirty = true;
        }

        this.frame++;
        if (this.frame >= this.nextReturn) this.dirty = true;

        // The instance matrices copied below must be this frame's, not last frame's.
        scene.autoUpdate = false;
        scene.updateMatrixWorld();

        if (this.dirty) this.regroup();

        // An ejection during sync marks the instancer dirty; rebuild before returning.
        // Each pass ejects at least one mesh or ends, so this terminates.
        while (!this.sync() && this.enabled) {
            this.regroup();
        }
    }

    /**
     * Writes changed matrices and ejects invalid members.
     * Returns true when the groups are still valid.
     */
    sync(): boolean {
        const elements = new Set(Scene.elements);
        let valid = true;

        this.groups.forEach(group => {
            let changed = false;

            if (group.shared && !this.followShared(group)) {
                valid = false;
                return;
            }

            group.members.forEach((member, index) => {
                const { mesh, material, element } = member;

                if (member.ejected) return;

                if (
                    mesh.geometry !== group.geometry ||
                    mesh.material !== material ||
                    (!group.shared && !this.isUpToDate(group, material, index)) ||
                    Boolean(mesh.castShadow) !== group.castShadow ||
                    Boolean(mesh.receiveShadow) !== group.receiveShadow ||
                    !elements.has(element)
                ) {
                    this.eject(member);
                    valid = false;
                    return;
                }

                const matrix = hasHiddenAncestor(mesh) ? getZeroScaleMatrix() : mesh.matrixWorld;

                if (!member.matrix || !member.matrix.equals(matrix)) {
                    member.matrix = (member.matrix || new Matrix4()).copy(matrix);
                    group.instancedMesh.setMatrixAt(index, matrix);
                    changed = true;
                }
            });

            if (changed) group.instancedMesh.instanceMatrix.needsUpdate = true;
        });

        return valid;
    }

    isUpToDate(group: InstancingGroup, material: any, index = 0): boolean {
        if (Boolean(material.transparent) !== group.transparent) return false;
        return (this.frame + index) % FULL_COMPARE_INTERVAL === 0
            ? isSameMaterial(material, group.material)
            : hasSameLook(material, group.material);
    }

    /**
     * Copies a change of the shared material to the batch. Returns false when the meshes can no
     * longer be drawn as one, for example because they started to fade.
     */
    followShared(group: InstancingGroup): boolean {
        const { shared, material } = group;
        if (this.isUpToDate(group, shared)) return true;

        return (
            Boolean(shared.transparent) === group.transparent &&
            !hasCustomShader(shared) &&
            isOpaqueMaterial(shared) &&
            copyMaterial(material, shared)
        );
    }

    eject(member: InstancingMember): void {
        member.ejected = true;
        showMesh(member.mesh);
        const wait = 2 * (this.waiting.get(member.mesh)?.wait || FIRST_WAIT / 2);
        // Rounded up, so that meshes that left at about the same time come back in one rebuild.
        const until = Math.ceil((this.frame + wait) / FIRST_WAIT) * FIRST_WAIT;
        this.waiting.set(member.mesh, { wait, until });
        this.dirty = true;
    }

    /** Rebuilds every group from the current scene elements. */
    regroup(): void {
        // Reusing our material copies saves THREE from setting each one up again.
        const copies = [...this.groups];
        this.removeGroups();
        this.dirty = false;
        this.nextReturn = Infinity;

        const scene = Scene.getScene();
        // Meshes by geometry and shadows, then by materials that draw alike.
        const buckets = new Map<string, InstancingMember[][]>();
        const seen = new Set<Object3D>();

        Scene.elements.forEach(element => {
            if (
                !element.hasBody() ||
                !element.isModel() ||
                (element as Element).hasAnimationHandler()
            )
                return;

            const body = element.getBody();

            body.traverse((mesh: any) => {
                // A clone of a batched mesh inherits visible=false and our flag but is in no
                // group: show it again so it is judged like any other mesh.
                if (mesh.userData.mageInstancingHidden) showMesh(mesh);
                if (mesh === body || seen.has(mesh) || !isEligible(mesh)) return;

                seen.add(mesh);
                const until = this.waiting.get(mesh)?.until;
                if (until > this.frame) {
                    this.nextReturn = Math.min(this.nextReturn, until);
                    return;
                }

                const key = groupKey(mesh);
                const { material } = mesh;
                const member = { mesh, material, element, matrix: null, ejected: false };

                if (!buckets.has(key)) buckets.set(key, []);
                const alike = buckets
                    .get(key)
                    .find(([first]) => isSameMaterial(first.material, material));
                if (alike) alike.push(member);
                else buckets.get(key).push([member]);
            });
        });

        buckets.forEach(sets =>
            sets.forEach(members => {
                const [{ mesh: first, material: source }] = members;
                if (members.length < 2 || !isOpaqueMaterial(source)) return;

                const reusable = copies.findIndex(
                    copy =>
                        copy.geometry === first.geometry && isSameMaterial(copy.material, source),
                );
                const material =
                    reusable >= 0 ? copies.splice(reusable, 1)[0].material : source.clone();
                if (reusable < 0 && !copyMaterial(material, source)) {
                    // It has something copy() does not know about: leave the meshes alone.
                    material.dispose();
                    return;
                }

                const instancedMesh = new InstancedMesh(first.geometry, material, members.length);

                instancedMesh.castShadow = Boolean(first.castShadow);
                instancedMesh.receiveShadow = Boolean(first.receiveShadow);
                instancedMesh.frustumCulled = false;
                // Picks must always land on the real element, never on the batch.
                instancedMesh.raycast = () => {};
                instancedMesh.userData.mageInstancing = true;

                members.forEach(({ mesh }) => hideMesh(mesh));

                scene.add(instancedMesh);
                this.groups.push({
                    geometry: first.geometry,
                    material,
                    shared: members.every(member => member.material === source) ? source : null,
                    transparent: Boolean(source.transparent),
                    castShadow: instancedMesh.castShadow,
                    receiveShadow: instancedMesh.receiveShadow,
                    instancedMesh,
                    members,
                });
            }),
        );

        copies.forEach(({ material }) => material.dispose());
    }

    /** Stops drawing in batches: every source mesh is shown again. */
    clear(): void {
        const copies = this.groups;
        this.removeGroups();
        copies.forEach(({ material }) => material.dispose());
    }

    /**
     * Removes every InstancedMesh and shows the source meshes again. Only the InstancedMesh is
     * disposed: geometry and material belong to the asset cache and the live elements, and our
     * own material copies are the caller's to reuse or dispose.
     */
    removeGroups(): void {
        this.groups.forEach(({ instancedMesh, members }) => {
            members.forEach(({ mesh, ejected }) => {
                if (!ejected) showMesh(mesh);
            });

            if (instancedMesh.parent) instancedMesh.parent.remove(instancedMesh);
            instancedMesh.dispose();
        });

        this.groups = [];
    }
}

export default new Instancing();
