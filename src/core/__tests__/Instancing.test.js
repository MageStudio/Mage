// Instancing draws repeated identical meshes as one InstancedMesh each. These tests use the REAL
// `three` and the real Scene/Element/Universe so the scene graph, matrixWorld math and the
// element bookkeeping are genuinely exercised.
jest.mock("three", () => jest.requireActual("three"));
jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({
        start: jest.fn(),
        stop: jest.fn(),
        send: jest.fn(),
        onTransition: jest.fn(),
    })),
}));

jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

import * as THREE from "three";
import Scene from "../Scene";
import Universe from "../universe";
import Element from "../../entities/Element";
import { ENTITY_TYPES } from "../../entities/constants";
import Instancing, { Instancing as InstancingClass } from "../Instancing";

const makeSource = () => {
    const geometryA = new THREE.BoxGeometry(1, 1, 1);
    const geometryB = new THREE.SphereGeometry(1, 8, 8);
    const materialA = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    const materialB = new THREE.MeshStandardMaterial({ color: 0x00ff00 });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geometryA, materialA));
    group.add(new THREE.Mesh(geometryB, materialB));
    return group;
};

let nameCounter = 0;
const makeModel = body => {
    const element = new Element({ body, name: `model-${nameCounter++}` });
    element.setEntityType(ENTITY_TYPES.MODEL.TYPE);
    element.setEntitySubtype(ENTITY_TYPES.MODEL.SUBTYPES.DEFAULT);
    return element;
};

const makeCopies = (source, count) =>
    Array.from({ length: count }, () => makeModel(source.clone()));

const instancedMeshes = () => Scene.getScene().children.filter(c => c.isInstancedMesh);
const leafMeshes = element => {
    const meshes = [];
    element.getBody().traverse(c => c.isMesh && meshes.push(c));
    return meshes;
};

// Copies that each have their own material, as the models of a loaded level do.
const makeSeparateCopies = (source, count) =>
    Array.from({ length: count }, () => {
        const body = source.clone();
        body.traverse(child => {
            if (child.isMesh) child.material = child.material.clone();
        });
        return makeModel(body);
    });

describe("Instancing", () => {
    let source;

    beforeEach(() => {
        Instancing.setEnabled(false);
        Universe.reset();
        Scene.createScene("instancing-test");
        source = makeSource();
        Instancing.setEnabled(true);
    });

    afterEach(() => {
        Instancing.setEnabled(false);
    });

    test("is a disabled singleton by default", () => {
        const fresh = new InstancingClass();
        expect(fresh.isEnabled()).toBe(false);
        expect(fresh.getStats()).toEqual({ groups: 0, meshes: 0 });
        expect(Instancing).toBeInstanceOf(InstancingClass);
    });

    test("update does nothing while disabled", () => {
        Instancing.setEnabled(false);
        makeCopies(source, 3);
        Instancing.update();
        expect(instancedMeshes()).toHaveLength(0);
        expect(Scene.getScene().autoUpdate).toBe(true);
    });

    test("batches repeated meshes into one InstancedMesh per geometry/material pair", () => {
        const elements = makeCopies(source, 5);
        Instancing.markDirty();
        Instancing.update();

        const instanced = instancedMeshes();
        expect(instanced).toHaveLength(2);
        instanced.forEach(im => {
            expect(im.count).toBe(5);
            expect(im.frustumCulled).toBe(false);
            expect(im.userData.mageInstancing).toBe(true);
        });
        elements.forEach(e => leafMeshes(e).forEach(m => expect(m.visible).toBe(false)));
        expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 10 });
    });

    test("a single copy is not instanced and stays visible", () => {
        const [only] = makeCopies(source, 1);
        Instancing.markDirty();
        Instancing.update();

        expect(instancedMeshes()).toHaveLength(0);
        leafMeshes(only).forEach(m => expect(m.visible).toBe(true));
        expect(Instancing.getStats()).toEqual({ groups: 0, meshes: 0 });
    });

    describe("eligibility", () => {
        const batchedCount = () => Instancing.getStats().meshes;

        test("skinned meshes are never instanced", () => {
            const geometry = new THREE.BoxGeometry(1, 1, 1);
            const material = new THREE.MeshStandardMaterial();
            [1, 2].forEach(() => {
                const group = new THREE.Group();
                const mesh = new THREE.Mesh(geometry, material);
                mesh.isSkinnedMesh = true;
                group.add(mesh);
                makeModel(group);
            });
            Instancing.markDirty();
            Instancing.update();
            expect(batchedCount()).toBe(0);
        });

        test("array materials are never instanced", () => {
            const geometry = new THREE.BoxGeometry(1, 1, 1);
            const materials = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
            [1, 2].forEach(() => {
                const group = new THREE.Group();
                group.add(new THREE.Mesh(geometry, materials));
                makeModel(group);
            });
            Instancing.markDirty();
            Instancing.update();
            expect(batchedCount()).toBe(0);
        });

        test.each([
            ["faded", { opacity: 0.5 }],
            ["not writing depth, as a see-through material from a file", { depthWrite: false }],
            ["additive", { blending: THREE.AdditiveBlending }],
            ["masked by an alpha map", { alphaMap: new THREE.Texture() }],
            ["using a texture that may have holes", { map: new THREE.Texture() }],
        ])("a transparent material that is %s is never instanced", (_, options) => {
            const geometry = new THREE.BoxGeometry(1, 1, 1);
            const material = new THREE.MeshStandardMaterial({ transparent: true, ...options });
            Array.from({ length: 3 }, () => {
                const group = new THREE.Group();
                group.add(new THREE.Mesh(geometry, material));
                makeModel(group);
            });
            Instancing.update();

            expect(Instancing.getStats()).toEqual({ groups: 0, meshes: 0 });
        });

        test("setOpacity(1), which every loaded model gets, does not prevent instancing", () => {
            makeCopies(source, 3).forEach(element => element.setOpacity(1));
            Instancing.markDirty();
            Instancing.update();

            expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });
        });

        test("meshes of an element with an animation handler are never instanced", () => {
            const elements = makeCopies(source, 3);
            elements[0].animationHandler = {};
            elements[1].animationHandler = {};
            elements[2].animationHandler = {};
            Instancing.markDirty();
            Instancing.update();
            expect(batchedCount()).toBe(0);
        });

        test("meshes on layer 1 or 2 are never instanced", () => {
            const geometry = new THREE.BoxGeometry(1, 1, 1);
            const material = new THREE.MeshStandardMaterial();
            [1, 2].forEach(layer => {
                [1, 2].forEach(() => {
                    const group = new THREE.Group();
                    const mesh = new THREE.Mesh(geometry, material);
                    mesh.layers.set(layer);
                    group.add(mesh);
                    makeModel(group);
                });
            });
            Instancing.markDirty();
            Instancing.update();
            expect(batchedCount()).toBe(0);
        });

        test("a body that is itself a Mesh is never instanced", () => {
            const geometry = new THREE.BoxGeometry(1, 1, 1);
            const material = new THREE.MeshStandardMaterial();
            const bodies = [1, 2].map(() => new THREE.Mesh(geometry, material));
            bodies.forEach(makeModel);
            Instancing.markDirty();
            Instancing.update();
            expect(batchedCount()).toBe(0);
            bodies.forEach(b => expect(b.visible).toBe(true));
        });

        test("non-model elements are never instanced", () => {
            const geometry = new THREE.BoxGeometry(1, 1, 1);
            const material = new THREE.MeshStandardMaterial();
            [1, 2].forEach(() => {
                const group = new THREE.Group();
                group.add(new THREE.Mesh(geometry, material));
                new Element({ body: group, name: `plain-${nameCounter++}` });
            });
            Instancing.markDirty();
            Instancing.update();
            expect(batchedCount()).toBe(0);
        });
    });

    describe("sync", () => {
        test("writes a moved member's matrixWorld and bumps the instance matrix version", () => {
            const elements = makeCopies(source, 3);
            Instancing.markDirty();
            Instancing.update();

            const [im] = instancedMeshes();
            const before = im.instanceMatrix.version;

            elements[1].setPosition({ x: 7, y: 2, z: -3 });
            Instancing.update();

            expect(im.instanceMatrix.version).toBeGreaterThan(before);
            const written = new THREE.Matrix4();
            const memberMesh = leafMeshes(elements[1])[0];
            const instanceIndex = [0, 1, 2].find(i => {
                im.getMatrixAt(i, written);
                return written.equals(memberMesh.matrixWorld);
            });
            expect(instanceIndex).toBeDefined();
            expect(memberMesh.matrixWorld.elements[12]).toBe(7);
        });

        test("a frame where nothing moved leaves the version unchanged", () => {
            makeCopies(source, 3);
            Instancing.markDirty();
            Instancing.update();
            const [im] = instancedMeshes();
            const before = im.instanceMatrix.version;

            Instancing.update();
            Instancing.update();

            expect(im.instanceMatrix.version).toBe(before);
        });

        test("a hidden element body gets a zero-scale matrix and gets its matrixWorld back", () => {
            const elements = makeCopies(source, 3);
            elements[0].setPosition({ x: 4, y: 0, z: 0 });
            Instancing.markDirty();
            Instancing.update();
            const [im] = instancedMeshes();
            const memberMesh = leafMeshes(elements[0])[0];
            const indexOf = () => {
                const m = new THREE.Matrix4();
                for (let i = 0; i < im.count; i++) {
                    im.getMatrixAt(i, m);
                    if (m.equals(memberMesh.matrixWorld)) return i;
                }
                return -1;
            };
            const hiddenIndex = indexOf();
            expect(hiddenIndex).toBeGreaterThanOrEqual(0);

            elements[0].getBody().visible = false;
            Instancing.update();
            const m = new THREE.Matrix4();
            im.getMatrixAt(hiddenIndex, m);
            const scale = new THREE.Vector3();
            m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
            expect(scale.toArray()).toEqual([0, 0, 0]);

            elements[0].getBody().visible = true;
            Instancing.update();
            im.getMatrixAt(hiddenIndex, m);
            expect(m.equals(memberMesh.matrixWorld)).toBe(true);
        });
    });

    describe("ejection", () => {
        const expectEjected = mesh => {
            expect(mesh.visible).toBe(true);
        };

        test("replacing a member's material ejects it, and it stays out of the next regroups", () => {
            const elements = makeCopies(source, 3);
            Instancing.markDirty();
            Instancing.update();

            const mesh = leafMeshes(elements[0])[0];
            mesh.material = new THREE.MeshStandardMaterial({ color: 0x0000ff });
            Instancing.update();

            expectEjected(mesh);
            expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 5 });
            const batched = instancedMeshes().find(im => im.geometry === mesh.geometry);
            expect(batched.count).toBe(2);

            Instancing.markDirty();
            Instancing.update();
            expectEjected(mesh);
            expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 5 });
        });

        test("flipping castShadow ejects the member", () => {
            const elements = makeCopies(source, 3);
            Instancing.markDirty();
            Instancing.update();

            const mesh = leafMeshes(elements[2])[1];
            mesh.castShadow = !mesh.castShadow;
            Instancing.update();
            expectEjected(mesh);

            Instancing.markDirty();
            Instancing.update();
            expectEjected(mesh);
            expect(Instancing.getStats().meshes).toBe(5);
        });

        test("removing an element drops its meshes, and a group below 2 is dissolved", () => {
            const [a, b] = makeCopies(source, 2);
            Instancing.markDirty();
            Instancing.update();
            expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 4 });

            Scene.remove(a.getBody());
            Instancing.update();

            expect(instancedMeshes()).toHaveLength(0);
            expect(Instancing.getStats()).toEqual({ groups: 0, meshes: 0 });
            leafMeshes(b).forEach(m => {
                expect(m.visible).toBe(true);
            });
        });
    });

    describe("copies with their own, equal materials", () => {
        const batchOf = mesh => instancedMeshes().find(im => im.geometry === mesh.geometry);
        const draw = () => {
            Instancing.markDirty();
            Instancing.update();
        };

        test("are batched, and drawn with a material no element uses", () => {
            const elements = makeSeparateCopies(source, 3);
            draw();

            expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });
            const used = elements.flatMap(leafMeshes).map(mesh => mesh.material);
            instancedMeshes().forEach(im => expect(used).not.toContain(im.material));
        });

        test("changing the first copy ejects only that copy", () => {
            const elements = makeSeparateCopies(source, 3);
            draw();

            const mesh = leafMeshes(elements[0])[0];
            mesh.material.color.set(0x0000ff);
            Instancing.update();

            expect(mesh.visible).toBe(true);
            expect(batchOf(mesh).count).toBe(2);
            expect(batchOf(mesh).material.color.getHex()).toBe(0xff0000);
        });

        test.each([
            ["side", THREE.DoubleSide],
            ["flatShading", true],
            ["onBeforeCompile", () => {}],
            ["normalMap", new THREE.Texture()],
        ])("a change of %s, rarely made, is noticed within 16 frames", (key, value) => {
            const elements = makeSeparateCopies(source, 3);
            draw();

            const mesh = leafMeshes(elements[1])[0];
            mesh.material[key] = value;
            for (let i = 0; i < 16; i++) Instancing.update();

            expect(mesh.visible).toBe(true);
            expect(batchOf(mesh).count).toBe(2);
        });

        test("our material copies are reused by a regroup and disposed when switched off", () => {
            makeSeparateCopies(source, 3);
            draw();
            const materials = instancedMeshes().map(im => im.material);
            const disposed = jest.fn();
            materials.forEach(material => material.addEventListener("dispose", disposed));

            draw();
            expect(instancedMeshes().map(im => im.material)).toEqual(materials);
            expect(disposed).not.toHaveBeenCalled();

            Instancing.setEnabled(false);
            expect(disposed).toHaveBeenCalledTimes(2);
        });

        test("a material with a custom shader is left alone: it may not work in a batch", () => {
            makeSeparateCopies(source, 3).forEach(element => {
                const [first, second] = leafMeshes(element);
                first.material.onBeforeCompile = () => {};
                second.material = new THREE.ShaderMaterial();
            });
            draw();

            expect(Instancing.getStats()).toEqual({ groups: 0, meshes: 0 });
        });

        test("a material that clone() cannot reproduce is left alone", () => {
            const elements = makeSeparateCopies(source, 3);
            elements.flatMap(leafMeshes).forEach(({ material }) => (material.custom = 1));
            draw();

            expect(Instancing.getStats()).toEqual({ groups: 0, meshes: 0 });
        });
    });

    // THREE prepares a material's program for single objects or for batches, not for both.
    test("a batch never draws with the material its meshes use on their own", () => {
        const materials = makeCopies(source, 3)
            .flatMap(leafMeshes)
            .map(mesh => mesh.material);
        Instancing.markDirty();
        Instancing.update();

        expect(instancedMeshes()).toHaveLength(2);
        instancedMeshes().forEach(im => expect(materials).not.toContain(im.material));
    });

    test("a batch is drawn with the solid objects, before anything see-through", () => {
        makeCopies(source, 3).forEach(element => element.setOpacity(1));
        Instancing.markDirty();
        Instancing.update();

        expect(instancedMeshes()).toHaveLength(2);
        instancedMeshes().forEach(im => expect(im.material.transparent).toBe(false));
    });

    test("changing a shared material changes the whole batch, without breaking it up", () => {
        const elements = makeCopies(source, 3);
        Instancing.markDirty();
        Instancing.update();

        const [mesh] = leafMeshes(elements[0]);
        mesh.material.color.set(0x0000ff);
        Instancing.update();
        const batched = instancedMeshes().find(im => im.geometry === mesh.geometry);
        expect(batched.material.color.getHex()).toBe(0x0000ff);

        mesh.material.side = THREE.DoubleSide;
        for (let i = 0; i < 16; i++) Instancing.update();
        expect(batched.material.side).toBe(THREE.DoubleSide);
        expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });
    });

    describe("a mesh that left its batch", () => {
        const frames = count => {
            for (let i = 0; i < count; i++) Instancing.update();
        };

        test("comes back once its script has settled, as when a level sets itself up", () => {
            const elements = makeSeparateCopies(source, 3);
            Instancing.markDirty();
            Instancing.update();
            elements.forEach(element => element.setColor(0x00ffff));
            Instancing.update();
            expect(Instancing.getStats()).toEqual({ groups: 0, meshes: 0 });

            frames(120);

            expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });
            instancedMeshes().forEach(im => expect(im.material.color.getHex()).toBe(0x00ffff));
        });

        test("is tried less and less often while it keeps changing", () => {
            const elements = makeSeparateCopies(source, 3);
            const regroup = jest.spyOn(Instancing, "regroup");
            Instancing.markDirty();

            for (let i = 0; i < 2000; i++) {
                elements[0].setColor(i);
                Instancing.update();
            }

            expect(regroup.mock.calls.length).toBeLessThan(16);
            expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 4 });
            regroup.mockRestore();
        });

        test("is judged afresh when instancing is switched off and on", () => {
            const elements = makeSeparateCopies(source, 3);
            Instancing.markDirty();
            Instancing.update();
            elements.forEach(element => element.setColor(0x00ffff));
            Instancing.update();

            Instancing.setEnabled(false);
            Instancing.setEnabled(true);
            Instancing.update();
            expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });
        });
    });

    test("a shared material that starts to fade stops being batched", () => {
        const elements = makeCopies(source, 3);
        Instancing.markDirty();
        Instancing.update();

        elements[0].setOpacity(0.4);
        Instancing.update();

        expect(Instancing.getStats()).toEqual({ groups: 0, meshes: 0 });
        elements.flatMap(leafMeshes).forEach(mesh => expect(mesh.visible).toBe(true));

        elements[0].setOpacity(1);
        Instancing.markDirty();
        Instancing.update();
        expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });
    });

    test("regroup disposes every old InstancedMesh and never the shared geometry or material", () => {
        const elements = makeCopies(source, 3);
        Instancing.markDirty();
        Instancing.update();

        const old = instancedMeshes();
        const disposeSpies = old.map(() => jest.fn());
        old.forEach((im, i) => im.addEventListener("dispose", disposeSpies[i]));
        const sharedDisposed = jest.fn();
        const mesh = leafMeshes(elements[0])[0];
        mesh.geometry.addEventListener("dispose", sharedDisposed);
        mesh.material.addEventListener("dispose", sharedDisposed);

        Instancing.markDirty();
        Instancing.update();

        disposeSpies.forEach(spy => expect(spy).toHaveBeenCalledTimes(1));
        expect(sharedDisposed).not.toHaveBeenCalled();
        const fresh = instancedMeshes();
        expect(fresh).toHaveLength(2);
        fresh.forEach(im => expect(old).not.toContain(im));
    });

    test("a clone of a batched body is shown again and batched on the next regroup", () => {
        const elements = makeCopies(source, 2);
        Instancing.markDirty();
        Instancing.update();
        expect(Instancing.getStats().meshes).toBe(4);

        // cloning while batched copies visible=false onto the new meshes
        const clone = makeModel(elements[0].getBody().clone());
        leafMeshes(clone).forEach(m => expect(m.visible).toBe(false));

        Instancing.markDirty();
        Instancing.update();

        expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });
        instancedMeshes().forEach(im => expect(im.count).toBe(3));

        Instancing.setEnabled(false);
        leafMeshes(clone).forEach(m => expect(m.visible).toBe(true));
    });

    test("serialisation is identical on or off when meshes carry their own userData", () => {
        const withData = makeSource();
        withData.traverse(c => c.isMesh && (c.userData = { foo: 1 }));
        makeCopies(withData, 3);
        Instancing.markDirty();
        Instancing.update();
        expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });

        const hierarchy = JSON.stringify(Scene.getHierarchy());
        const universe = JSON.stringify(Universe.toJSON());
        expect(hierarchy).not.toContain("mageInstancing");
        expect(universe).not.toContain("mageInstancing");

        Instancing.setEnabled(false);

        expect(JSON.stringify(Scene.getHierarchy())).toEqual(hierarchy);
        expect(JSON.stringify(Universe.toJSON())).toEqual(universe);
    });

    test("a clone of a batched mesh with userData is shown again and keeps its userData", () => {
        const withData = makeSource();
        withData.traverse(c => c.isMesh && (c.userData = { foo: 1 }));
        const elements = makeCopies(withData, 2);
        Instancing.markDirty();
        Instancing.update();

        const clone = makeModel(elements[0].getBody().clone());
        Instancing.markDirty();
        Instancing.update();

        expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });
        Instancing.setEnabled(false);
        leafMeshes(clone).forEach(m => {
            expect(m.visible).toBe(true);
            expect(m.userData).toEqual({ foo: 1 });
        });
    });

    test("setEnabled(false) restores everything; update keeps autoUpdate off while enabled", () => {
        const elements = makeCopies(source, 3);
        Instancing.markDirty();
        Instancing.update();
        expect(Scene.getScene().autoUpdate).toBe(false);

        const ejectedMesh = leafMeshes(elements[0])[0];
        ejectedMesh.material = new THREE.MeshStandardMaterial();
        Instancing.update();
        expect(Scene.getScene().autoUpdate).toBe(false);

        Instancing.setEnabled(false);

        expect(instancedMeshes()).toHaveLength(0);
        expect(Scene.getScene().autoUpdate).toBe(true);
        expect(Instancing.getStats()).toEqual({ groups: 0, meshes: 0 });
        elements.forEach(e =>
            leafMeshes(e).forEach(m => {
                expect(m.visible).toBe(true);
            }),
        );
    });

    test("picking hits the source mesh and never an InstancedMesh", () => {
        const [element] = makeCopies(source, 3);
        element.setPosition({ x: 0, y: 0, z: 0 });
        Instancing.markDirty();
        Instancing.update();

        const raycaster = new THREE.Raycaster(
            new THREE.Vector3(0, 0, 10),
            new THREE.Vector3(0, 0, -1),
        );
        const hits = raycaster.intersectObjects(Scene.getScene().children, true);

        expect(hits.length).toBeGreaterThan(0);
        hits.forEach(hit => expect(hit.object.isInstancedMesh).toBeFalsy());
        expect(leafMeshes(element)).toContain(hits[0].object);
    });

    test("hierarchy and serialisation are identical with instancing on or off", () => {
        makeCopies(source, 3);
        Instancing.markDirty();
        Instancing.update();
        expect(Instancing.getStats()).toEqual({ groups: 2, meshes: 6 });

        const withHierarchy = JSON.stringify(Scene.getHierarchy());
        const withUniverse = JSON.stringify(Universe.toJSON());

        Instancing.setEnabled(false);

        expect(JSON.stringify(Scene.getHierarchy())).toEqual(withHierarchy);
        expect(JSON.stringify(Universe.toJSON())).toEqual(withUniverse);
    });
});
