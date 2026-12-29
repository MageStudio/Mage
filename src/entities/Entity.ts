import { createMachine, interpret } from "xstate";
import { EventDispatcher, Vector3, Quaternion, Euler } from "three";
import {
    TAG_ALREADY_EXISTS,
    TAG_NOT_EXISTING_REMOVAL,
    TAG_CANT_BE_REMOVED,
    STATE_MACHINE_NOT_AVAILABLE,
    SCRIPT_NOT_FOUND,
    ENTITY_TYPE_NOT_ALLOWED,
    USER_DATA_IS_MISSING,
    KEY_VALUE_IS_MISSING,
    ENTITY_CANT_ADD_NOT_ENTITY,
    ENTITY_NOT_SET,
    ENTITY_SUBTYPE_NOT_ALLOWED,
    ELEMENT_NAME_NOT_PROVIDED,
    DEPRECATIONS,
} from "../lib/messages";
import Scripts from "../scripts/Scripts";
import Scene from "../core/Scene";
import UI from "../ui/hud";
import Universe from "../core/universe";

import { isScene, serializeQuaternion, serializeVector } from "../lib/meshUtils";

import {
    DEFAULT_TAG,
    ENTITY_EVENTS,
    ENTITY_TYPES,
    FLAT_ENTITY_SUBTYPES,
    FLAT_ENTITY_TYPES,
} from "./constants";
import { startTween } from "../lib/easing";
import type { TweenHandle, TweenOptions } from "../lib/easing";
import type { Object3D } from "three";
import type { LabelDefinition, LabelHandle } from "../ui/hud/labels";
import type { HierarchyNode, HierarchyOptions } from "../core/Scene";

// Options every entity accepts. Subclasses add their own; unknown keys are kept in `options`.
export interface EntityOptions {
    serializable?: boolean;
    tag?: string;
    tags?: string[];
    name?: string;
    [key: string]: any;
}

// An entity's THREE body. Bodies are any Object3D subclass (mesh, light, camera, sprite...),
// so subclass-specific properties are reachable without a cast.
export type EntityBody = Object3D & Record<string, any>;

export interface SetBodyOptions {
    body?: EntityBody;
    geometry?: any;
    material?: any;
    [key: string]: any;
}

export interface AddOptions {
    waitForBody?: number;
    waitForBodyMaxRetries?: number;
}

export interface ScriptEntry {
    script: any;
    name: string;
    enabled: boolean;
    options: Record<string, any>;
    index: number;
}

export interface AddScriptOptions {
    enabled?: boolean;
    [key: string]: any;
}

export interface Vector3Like {
    x?: number;
    y?: number;
    z?: number;
}

export interface QuaternionLike {
    x?: number;
    y?: number;
    z?: number;
    w?: number;
}

export interface WorldTransform {
    position: Vector3;
    rotation: Euler;
    quaternion: Quaternion;
}

export interface ScriptJSON {
    name: string;
    options: Record<string, any>;
    isStatic: boolean;
}

// Serialized entity, as written by toJSON. Subclasses add their own keys.
export interface EntityJSON {
    [key: string]: any;
}

export type MovementKind = "position" | "rotation" | "scale" | "opacity";

export default class Entity extends EventDispatcher {
    declare options: EntityOptions;
    declare dynamicScripts: ScriptEntry[];
    declare staticScripts: ScriptEntry[];
    declare tags: string[];
    declare children: Entity[];
    declare isMage: boolean;
    declare parent: Entity | false;
    declare disposed: boolean;
    declare entityType: string;
    declare entitySubtype: string;
    declare serializable: boolean;
    declare body: EntityBody;
    declare name: string;
    declare stateMachine: any;
    declare scriptsEnabled: boolean;
    declare movements: Partial<Record<MovementKind, TweenHandle>>;

    constructor(options: EntityOptions = {}) {
        const { serializable = true, tag = "", tags = [] } = options;
        super();

        this.options = {
            ...options,
            serializable,
            tag,
            tags,
        };

        this.dynamicScripts = [];
        this.staticScripts = [];
        this.tags = [];
        this.children = [];
        this.isMage = true;
        this.parent = false;
        this.disposed = false;
        this.movements = {};

        this.entityType = ENTITY_TYPES.UNKNOWN;
        this.entitySubtype = ENTITY_TYPES.UNKNOWN;

        this.addTags([DEFAULT_TAG, tag, ...tags]);
        this.serializable = serializable;
    }

    extendOptions = (options: EntityOptions): void => {
        this.options = {
            ...this.options,
            ...options,
        };
    };

    static create(...options: any[]): Entity {
        return new (this as any)(...options);
    }

    isSerializable(): boolean {
        return !!this.serializable;
    }

    setSerializable(serializable = true): void {
        this.serializable = serializable;
    }

    isDisposed(): boolean {
        return this.disposed;
    }

    reset(): void {
        this.dynamicScripts = [];
        this.staticScripts = [];
        this.children = [];
        this.isMage = true;
        this.parent = false;
        this.tags = [DEFAULT_TAG];
    }

    // TODO: this is ridiculous, it's introducing a 200ms delay for no reason if delay is missing.
    waitForBody(delay = 200, maxTries = 1): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            const check = (tries: number): void => {
                setTimeout(() => {
                    if (this.hasBody()) {
                        resolve();
                    } else if (tries <= maxTries) {
                        check(tries + 1);
                    } else {
                        reject();
                    }
                }, delay);
            };

            check(0);
        });
    }

    hasBody(): boolean {
        return !!this.body;
    }

    getBody(): this["body"] {
        return this.body;
    }

    getBodyByName = (name: string): Object3D | undefined => {
        if (name && this.hasBody()) {
            return this.getBody().getObjectByName(name);
        }

        console.warn(ELEMENT_NAME_NOT_PROVIDED);
    };

    setBody({ body }: SetBodyOptions = {}): void {
        this.body = body;
    }

    hasParent(): boolean {
        return !!this.parent;
    }

    getParent(): Entity | false {
        return this.parent;
    }

    setParent(parent: Entity | false): void {
        this.parent = parent;
    }

    add(
        child: Entity | Entity[],
        container: Object3D = this.getBody(),
        { waitForBody = 0, waitForBodyMaxRetries = 1 }: AddOptions = {},
    ): Promise<any> {
        if (this.hasBody()) {
            const _add = (toAdd: Entity): Promise<any> => {
                if (toAdd instanceof Entity) {
                    return toAdd
                        .waitForBody(waitForBody, waitForBodyMaxRetries)
                        .then(() => {
                            this.children.push(toAdd);
                            toAdd.setParent(this);
                            container.add(toAdd.getBody());
                            return toAdd;
                        })
                        .catch(console.log);
                } else {
                    console.log(ENTITY_CANT_ADD_NOT_ENTITY);
                    return Promise.reject(ENTITY_CANT_ADD_NOT_ENTITY);
                }
            };

            if (Array.isArray(child)) {
                return Promise.all(child.map(_add));
            } else {
                return _add(child);
            }
        } else {
            console.log(ENTITY_NOT_SET);
            return Promise.reject(ENTITY_NOT_SET);
        }
    }

    isParentOf(child: any): boolean {
        if (!child) return false;

        // TODO(ts): the comparators shadow `child` and match each of this.children against itself, so any child makes this true
        let comparator = (child: any): boolean => !!child.getBody().getObjectById(child.id);
        if (child.isMage) {
            comparator = (child: any): boolean => child.getBody().getObjectById(child.id());
        }

        return this.children.filter(comparator).length > 0;
    }

    has(child: any): boolean {
        if (!child) return false;

        if (child.isMage) {
            return this.equals(child) || this.isParentOf(child);
        } else {
            return !!this.getBody().getObjectById(child.id);
        }
    }

    remove(element: any): void {
        if (this.hasBody() && this.has(element)) {
            if (element.isMage) {
                this.body.remove(element.getBody());
                const index = this.children.findIndex(m => m.equals(element));

                if (index !== -1) this.children.splice(index, 1);
            } else {
                this.body.remove(element.getBody());
            }
        }
    }

    addTo(target: Entity, childName?: string): void {
        if (target && target.isMage) {
            if (childName) {
                target.add(this, target.getBodyByName(childName));
            } else {
                target.add(this);
            }
        }
    }

    hasChildren(): boolean {
        return this.children.length > 0;
    }

    /**
     * Checks if the given ancestor is in this entity's parent chain.
     * Used to prevent circular references when reparenting.
     * @param {Entity} ancestor - The potential ancestor entity
     * @returns {boolean} True if ancestor is in the parent chain
     */
    isDescendantOf(ancestor: Entity | null): boolean {
        if (!ancestor) return false;
        let current: any = this.getParent();
        while (current) {
            if (
                current === ancestor ||
                (current.uuid && ancestor.uuid && current.uuid() === ancestor.uuid())
            ) {
                return true;
            }
            current = current.getParent ? current.getParent() : null;
        }
        return false;
    }

    /**
     * Reparents this entity to a new parent while preserving world position.
     * Uses THREE.js attach() to maintain the entity's world transform.
     * @param {Entity|null} newParent - The new parent entity, or null to move to scene root
     * @returns {Entity} This entity for chaining
     */
    reparent(newParent: Entity | null): this {
        if (!this.hasBody()) return this;

        const oldParent = this.getParent();

        // Detach from old parent's Entity children array
        if (oldParent && oldParent.children) {
            const index = oldParent.children.findIndex(
                c => c === this || (c.uuid && this.uuid && c.uuid() === this.uuid()),
            );
            if (index !== -1) oldParent.children.splice(index, 1);
        }

        // NOTE: do NOT remove the body from its current THREE.js parent here.
        // attach() preserves the world transform by reading body.parent.matrixWorld,
        // and internally re-parents via add() (which detaches from the old parent).
        // Removing first nulls body.parent, so attach() skips the world-preservation
        // step and the entity snaps to its stale local coordinates instead.
        const body = this.getBody();

        if (newParent && newParent.hasBody()) {
            // Attach to new parent (preserves world position)
            newParent.children.push(this);
            this.setParent(newParent);
            newParent.getBody().attach(body);
        } else {
            // Move to scene root (also preserves world position)
            this.setParent(false);
            Scene.getScene().attach(body);
        }

        return this;
    }

    getHierarchy(options: HierarchyOptions = {}): HierarchyNode {
        const { parseJSON = false } = options;
        return {
            element: this.toJSON(parseJSON),
            children: this.children.map(e => e.getHierarchy(options)),
        };
    }

    addTag = (tagName: string): boolean => {
        if (!tagName) return false;

        if (!this.hasTag(tagName)) {
            this.tags.push(tagName);
            return true;
        } else {
            console.log(TAG_ALREADY_EXISTS, tagName);
            return false;
        }
    };

    addTags(tags: string[] = []): void {
        tags.forEach(this.addTag);
    }

    removeTag(tagName: string): boolean {
        if (tagName === DEFAULT_TAG) {
            console.log(TAG_CANT_BE_REMOVED);
            return false;
        }

        if (this.hasTag(tagName)) {
            this.tags.splice(this.tags.indexOf(tagName), 1);
            return true;
        } else {
            console.log(TAG_NOT_EXISTING_REMOVAL);
            return false;
        }
    }

    removeAllTags(): void {
        this.tags = [DEFAULT_TAG];
    }

    hasTag(tagName: string): boolean {
        return this.tags.includes(tagName);
    }

    getTags(): string[] {
        return this.tags;
    }

    disposeScripts(): void {
        if (this.hasScripts()) {
            const length = this.allScripts().length;
            for (let i = 0; i < length; i++) {
                const { script } = this.allScripts()[i];
                script.onDispose();
                script.__setStartedFlag(false);
            }
        }
    }

    start(): void {
        if (this.hasScripts()) {
            this.allScripts().forEach(({ script, enabled, options }) => {
                if (enabled) {
                    script.start(this, options);
                    script.__setStartedFlag(true);
                }
            });
        }
    }

    update(dt: number): void {
        if (this.hasScripts()) {
            this.dynamicScripts.forEach(({ script, enabled }) => {
                if (script && enabled) {
                    script.update(dt);
                }
            });
        }
    }

    onPhysicsUpdate(dt: number): void {
        if (this.hasScripts()) {
            this.dynamicScripts.forEach(({ script, enabled }) => {
                if (script && enabled) {
                    script.physicsUpdate(dt);
                }
            });
        }
    }

    onPause(): void {
        if (this.hasScripts()) {
            this.dynamicScripts.forEach(({ script, enabled }) => {
                if (script && enabled) {
                    script.onPause();
                }
            });
        }
    }

    onResume(): void {
        if (this.hasScripts()) {
            this.dynamicScripts.forEach(({ script, enabled }) => {
                if (script && enabled) {
                    script.onResume();
                }
            });
        }
    }

    disposeBody(): void {
        this.getBody().clear();
        if (this.getBody().dispose && !isScene(this.getBody())) {
            this.getBody().dispose();
        }
    }

    /**
     * Creates (or replaces) the entity's floating label, a DOM element in the HUD layer that
     * follows the entity's projected position. Returns its handle.
     */
    setLabel(definition: LabelDefinition = {}): LabelHandle {
        return UI.setLabel(this, definition);
    }

    getLabel(): LabelHandle {
        return UI.getLabel(this);
    }

    hasLabel(): boolean {
        return UI.hasLabel(this);
    }

    removeLabel(): void {
        UI.removeLabel(this);
    }

    dispose(): void {
        this.stopMovements();

        if (this.hasLabel()) {
            this.removeLabel();
        }

        if (this.hasChildren()) {
            this.children.forEach(child => {
                child.dispose();
            });
        }

        if (this.hasBody()) {
            this.stopStateMachine();
            this.disposeScripts();

            Scene.remove(this.getBody());
            this.disposeBody();
        }

        this.dispatchEvent({
            type: ENTITY_EVENTS.DISPOSE,
        });

        this.reset();

        this.disposed = true;
    }

    /**
     * TODO: the entire state machine system needs to be a component
     * e.g.
     *
     * const stateMachine = new StateMachineComponent();
     * element.addComponent(stateMachine);
     *
     * element.getComponent("statemachine").dosomething;
     */

    hasStateMachine = (): boolean => !!this.stateMachine;

    addStateMachine(description: any): void {
        this.stateMachine = interpret(createMachine(description)).onTransition(state => {
            this.dispatchEvent({
                type: ENTITY_EVENTS.STATE_MACHINE.CHANGE,
                state,
            });
        });

        if (description.autostart) {
            this.startStateMachine();
        }
    }

    startStateMachine(): void {
        if (this.hasStateMachine()) {
            this.stateMachine.start();
        } else {
            console.log(STATE_MACHINE_NOT_AVAILABLE);
        }
    }

    stopStateMachine(): void {
        if (this.hasStateMachine()) {
            this.stateMachine.stop();
        }
    }

    changeState(event: any): void {
        if (this.hasStateMachine()) {
            this.stateMachine.send(event);
        } else {
            console.log(STATE_MACHINE_NOT_AVAILABLE);
        }
    }

    /**
     * TODO: ScriptComponent to handle scripts
     * e.g.
     *
     * const scriptComponent = new ScriptsComponent();
     * element.addComponent(physicscomponent);
     *
     * element.getComponent("physics").play("animationId");
     */

    getScript(name: string): any {
        if (!this.hasScript(name)) {
            console.warn(SCRIPT_NOT_FOUND);
            return false;
        }

        const { script } = this.allScripts().filter(script => script.name === name)[0];
        return script;
    }

    hasScripts = (): boolean => this.getScripts().length > 0;

    getScripts = (): ScriptEntry[] => [...this.dynamicScripts, ...this.staticScripts];

    allScripts = (): ScriptEntry[] => {
        console.log(DEPRECATIONS.ENTITY_ALL_SCRIPTS);
        return this.getScripts();
    };

    hasScript(name: string): number {
        return this.allScripts().filter(script => script.name === name).length;
    }

    addScript(name: string, options: AddScriptOptions = {}): any {
        const script = Scripts.get(name);
        const { enabled = true } = options;

        if (script) {
            const payload = {
                script,
                name,
                enabled,
                options,
            };

            if (script.__isStatic()) {
                this.staticScripts.push({
                    ...payload,
                    index: this.staticScripts.length,
                });
            } else {
                this.dynamicScripts.push({
                    ...payload,
                    index: this.dynamicScripts.length,
                });
            }

            if (enabled) {
                script.start(this, options);
            }
        } else {
            console.log(SCRIPT_NOT_FOUND);
        }

        return script;
    }

    updateScriptsIndexes = (): void => {
        const update = (s: ScriptEntry, i: number): number => (s.index = i);

        this.dynamicScripts.forEach(update);
        this.staticScripts.forEach(update);
    };

    removeScript(name: string): void {
        const all = this.allScripts();
        const allIndex = all.findIndex(script => script.name === name);
        const { script, index } = all[allIndex];

        if (script) {
            script.onDispose();
            if (script.__isStatic()) {
                this.staticScripts.splice(index, 1);
            } else {
                this.dynamicScripts.splice(index, 1);
            }

            this.updateScriptsIndexes();
        } else {
            console.log(SCRIPT_NOT_FOUND);
        }
    }

    enableScripts(): void {
        this.scriptsEnabled = true;
    }

    disableScripts(): void {
        this.scriptsEnabled = false;
    }

    setEntityType(type: string): void {
        if (FLAT_ENTITY_TYPES.includes(type)) {
            this.entityType = type;
        } else {
            console.log(ENTITY_TYPE_NOT_ALLOWED, type);
            this.entityType = ENTITY_TYPES.UNKNOWN;
        }
    }

    getEntityType(): string {
        return this.entityType;
    }

    setEntitySubtype(subtype: string): void {
        if (FLAT_ENTITY_SUBTYPES.includes(subtype)) {
            this.entitySubtype = subtype;
        } else {
            console.log(ENTITY_SUBTYPE_NOT_ALLOWED, subtype);
            this.entitySubtype = ENTITY_TYPES.UNKNOWN;
        }
    }

    getEntitySubtype(): string {
        return this.entitySubtype;
    }

    isMesh = (): boolean => this.getEntityType() === ENTITY_TYPES.MESH.TYPE;
    isModel = (): boolean => this.getEntityType() === ENTITY_TYPES.MODEL.TYPE;
    isScenery = (): boolean => this.getEntityType() === ENTITY_TYPES.SCENERY.TYPE;
    isParticle = (): boolean => this.getEntityType() === ENTITY_TYPES.PARTICLE.TYPE;
    isSprite = (): boolean => this.getEntityType() === ENTITY_TYPES.SPRITE.TYPE;
    isLight = (): boolean => this.getEntityType() === ENTITY_TYPES.LIGHT.TYPE;
    isHelper = (): boolean => this.getEntityType() === ENTITY_TYPES.HELPER.TYPE;
    isEffect = (): boolean =>
        [ENTITY_TYPES.SCENERY.TYPE, ENTITY_TYPES.PARTICLE.TYPE].includes(this.getEntityType());
    isType = (type: string): boolean => this.getEntityType() === type;
    isSubtype = (subtype: string): boolean => this.getEntitySubtype() === subtype;

    getScale(): { x: number; y: number; z: number } {
        return {
            x: this.body.scale.x,
            y: this.body.scale.y,
            z: this.body.scale.z,
        };
    }

    setScale(howbig: Vector3Like): void {
        if (this.hasBody()) {
            const scale = {
                ...this.getScale(),
                ...howbig,
            };

            // Ensure values are numbers (not strings) to prevent rendering issues
            const sx = Number(scale.x) || 1;
            const sy = Number(scale.y) || 1;
            const sz = Number(scale.z) || 1;

            this.body.scale.set(sx, sy, sz);

            // Update matrix world for all children including skinned meshes
            this.getBody().updateMatrixWorld(true);
        }
    }

    getQuaternion(): Quaternion | undefined {
        if (this.hasBody()) {
            return this.getBody().quaternion.clone();
        }
    }

    setQuaternion({ x, y, z, w }: QuaternionLike): void {
        // Ensure values are numbers (not strings) to prevent rendering issues
        const qx = Number(x) || 0;
        const qy = Number(y) || 0;
        const qz = Number(z) || 0;
        const qw = Number(w) || 1;

        this.getBody().quaternion.set(qx, qy, qz, qw);

        // Update matrix world and skeleton for skinned meshes
        this.getBody().updateMatrixWorld(true);
        this.getBody().traverse((child: any) => {
            if (child.isSkinnedMesh && child.skeleton) {
                child.skeleton.update();
            }
        });
    }

    getPosition(): Vector3 {
        return this.getBody().position.clone();
    }

    setPosition(where: Vector3Like): void {
        if (this.hasBody()) {
            const { x, y, z } = this.getPosition();
            const position = {
                x,
                y,
                z,
                ...where,
            };

            // Ensure values are numbers (not strings) to prevent rendering issues
            const px = Number(position.x) || 0;
            const py = Number(position.y) || 0;
            const pz = Number(position.z) || 0;

            this.getBody().position.set(px, py, pz);

            // Update matrix world to ensure skinned mesh skeletons follow the parent transform
            this.getBody().updateMatrixWorld(true);

            // For skinned meshes, we need to rebind the skeleton after position change
            // The bindMatrix captures where the mesh was when bound, so we need to update it
            this.getBody().traverse((child: any) => {
                if (child.isSkinnedMesh && child.skeleton) {
                    // Rebind with current matrix to update the bind pose
                    child.bind(child.skeleton, child.matrixWorld);
                }
            });
        }
    }

    getRotation(): Euler {
        return this.getBody().rotation.clone();
    }

    setRotation(how: Vector3Like): void {
        if (this.hasBody()) {
            const { x, y, z } = this.getRotation();
            const rotation = {
                x,
                y,
                z,
                ...how,
            };

            // Ensure values are numbers (not strings) to prevent rendering issues
            const rx = Number(rotation.x) || 0;
            const ry = Number(rotation.y) || 0;
            const rz = Number(rotation.z) || 0;

            this.getBody().rotation.set(rx, ry, rz);

            // Update matrix world for all children including skinned meshes
            this.getBody().updateMatrixWorld(true);
        }
    }

    getWorldTransform(): WorldTransform {
        const position = this.getBody().getWorldPosition(new Vector3());
        const quaternion = this.getBody().getWorldQuaternion(new Quaternion(0, 0, 0, 1));
        const rotation = new Euler(0, 0, 0, "XYZ").setFromQuaternion(quaternion, "XYZ");

        return {
            position,
            rotation,
            quaternion,
        };
    }

    setWorldTransform(worldTransform: { position: Vector3; quaternion: Quaternion }): void {
        const { position, quaternion } = worldTransform;
        this.getBody().position.copy(position);
        this.getBody().quaternion.copy(quaternion);

        // Update matrix world and skeleton for skinned meshes
        this.getBody().updateMatrixWorld(true);
        this.getBody().traverse((child: any) => {
            if (child.isSkinnedMesh && child.skeleton) {
                child.skeleton.update();
            }
        });
    }

    translate({ x = 0, y = 0, z = 0 }: Vector3Like): void {
        if (this.hasBody()) {
            this.body.translateX(x);
            this.body.translateY(y);
            this.body.translateZ(z);

            // Update matrix world for all children including skinned meshes
            this.getBody().updateMatrixWorld(true);
        }
    }

    /**
     * Runs a tween as this entity's movement of the given kind. A newer movement of the same
     * kind stops the previous one: no more updates, no onComplete, and its promise resolves.
     */
    protected startMovement(
        kind: MovementKind,
        origin: any,
        target: any,
        options: TweenOptions,
    ): Promise<any> {
        this.stopMovement(kind);

        const { onComplete } = options;
        const handle: TweenHandle = startTween(origin, target, {
            ...options,
            onComplete: () => {
                if (this.movements[kind] === handle) {
                    delete this.movements[kind];
                }
                if (onComplete) onComplete();
            },
        });

        this.movements[kind] = handle;

        return handle.promise;
    }

    stopMovement(kind: MovementKind): void {
        const handle = this.movements[kind];
        if (handle) {
            delete this.movements[kind];
            handle.stop();
        }
    }

    stopMovements(): void {
        (Object.keys(this.movements) as MovementKind[]).forEach(kind => this.stopMovement(kind));
    }

    scaleTo(
        scale: Vector3Like = this.getScale(),
        time = 250,
        options: TweenOptions = {},
    ): Promise<any> {
        const { x, y, z } = this.getScale();
        const target = { x, y, z, ...scale };
        const onUpdate = (value: Vector3Like) => !this.isDisposed() && this.setScale(value);

        return this.startMovement("scale", { x, y, z }, target, { ...options, time, onUpdate });
    }

    rotateTo(
        rotation: Vector3Like = this.getRotation(),
        time = 250,
        options: TweenOptions = {},
    ): Promise<any> {
        const { x, y, z } = this.getRotation();
        const target = { x, y, z, ...rotation };
        const onUpdate = (value: Vector3Like) => !this.isDisposed() && this.setRotation(value);

        return this.startMovement("rotation", { x, y, z }, target, { ...options, time, onUpdate });
    }

    goTo(
        position: Vector3Like = this.getPosition(),
        time = 250,
        options: TweenOptions = {},
    ): Promise<any> {
        const { x, y, z } = this.getPosition();
        const target = { x, y, z, ...position };
        const onUpdate = (value: Vector3Like) => !this.isDisposed() && this.setPosition(value);

        return this.startMovement("position", { x, y, z }, target, { ...options, time, onUpdate });
    }

    setUuid = (uuid: string): void => {
        if (uuid) {
            const oldUuid = this.body.uuid;
            this.body.uuid = uuid;

            // Re-register in Universe under the new UUID so that
            // Universe.getByUUID(newUuid) works after the Importer
            // restores an entity's persisted UUID.
            if (oldUuid !== uuid) {
                const registered = Universe.getByUUID(oldUuid);
                if (registered) {
                    Universe.remove(oldUuid);
                    Universe.set(uuid, registered);
                }
            }
        }
    };

    uuid(): string {
        return this.body.uuid;
    }

    // TODO(ts): setId sets nothing; it returns the body id like id()
    setId(): number {
        return this.body.id;
    }

    id(): number {
        return this.body.id;
    }

    setVisible(flag = true): void {
        this.getBody().visible = flag;
    }

    equals(entity: any): boolean {
        try {
            return entity.uuid ? this.uuid() === entity.uuid() : false;
        } catch {
            return false;
        }
    }

    setName(name: string): void {
        this.name = name;
    }

    getName(): string {
        return this.name;
    }

    setData(key: string, value: any): void {
        if (this.getBody().userData) {
            if (key && value !== undefined) {
                this.getBody().userData[key] = value;
            } else {
                console.log(KEY_VALUE_IS_MISSING);
            }
        } else {
            console.log(USER_DATA_IS_MISSING);
        }
    }

    getData(key?: string): any {
        if (this.getBody().userData) {
            if (key) {
                return this.getBody().userData[key];
            } else {
                // if no key is provided, we return all userData
                return this.getBody().userData;
            }
        } else {
            console.log(USER_DATA_IS_MISSING);
            return {};
        }
    }

    mapScriptsToJSON(): ScriptJSON[] {
        return this.allScripts().map(({ name, options = {}, script }) => ({
            name,
            options,
            isStatic: script.__isStatic(),
        }));
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            const position = this.getPosition();
            const rotation = this.getRotation();
            const scale = this.getScale();
            const quaternion = this.getQuaternion();
            const {
                position: worldPosition,
                rotation: worldRotation,
                quaternion: worldQuaternion,
            } = this.getWorldTransform();

            return {
                options: this.options,
                position: parseJSON ? serializeVector(position) : position,
                rotation: parseJSON ? serializeVector(rotation) : rotation,
                quaternion: parseJSON ? serializeQuaternion(quaternion) : quaternion,
                scale: parseJSON ? serializeVector(scale) : scale,
                worldTransform: {
                    position: parseJSON ? serializeVector(worldPosition) : worldPosition,
                    rotation: parseJSON ? serializeVector(worldRotation) : worldRotation,
                    quaternion: parseJSON ? serializeQuaternion(worldQuaternion) : worldQuaternion,
                },
                children: this.children.map(child => child.uuid()),
                entityType: this.getEntityType(),
                entitySubType: this.getEntitySubtype(),
                scripts: this.mapScriptsToJSON(),
                tags: this.getTags(),
                name: this.getName(),
                uuid: this.uuid(),
                data: this.getData(),
                shadow: {
                    cast: this.getBody().castShadow,
                    receive: this.getBody().receiveShadow,
                },
                ...(this.hasLabel() ? { label: this.getLabel().toDefinition() } : {}),
            };
        }
    }
}
