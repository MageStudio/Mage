jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({
        start: jest.fn(),
        stop: jest.fn(),
        send: jest.fn(),
        onTransition: jest.fn(),
    })),
}));
jest.mock("../../scripts/Scripts", () => ({
    get: jest.fn(),
}));
jest.mock("../../core/Scene", () => ({}));
jest.mock("../../core/universe", () => ({
    getByTag: jest.fn(() => []),
}));
jest.mock("../../lib/easing", () => ({
    tweenTo: jest.fn(() => Promise.resolve()),
}));
jest.mock("../../lib/meshUtils", () => ({
    isScene: jest.fn(() => false),
    serializeQuaternion: jest.fn(),
    serializeVector: jest.fn(),
}));

// Uses the real THREE: the bug is in the skinning maths, which the mock does not implement.
import * as THREE from "three";
import Entity from "../Entity";
import SkeletonUtils from "../../models/SkeletonUtils";

const createSkinnedBody = () => {
    const root = new THREE.Group();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([1, 2, 3], 3));
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));

    const bone = new THREE.Bone();
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    mesh.add(bone);
    mesh.bind(new THREE.Skeleton([bone]));
    root.add(mesh);
    root.updateMatrixWorld(true);

    return { root, mesh };
};

const worldVertex = mesh => {
    const target = new THREE.Vector3();
    mesh.boneTransform(0, target);
    return target.applyMatrix4(mesh.matrixWorld);
};

const createEntity = () => {
    const entity = new Entity();
    const { root, mesh } = createSkinnedBody();
    entity.setBody({ body: root });
    return { entity, root, mesh };
};

describe("Entity setPosition with a skinned model", () => {
    test("draws a skinned vertex where it was put, not twice as far", () => {
        const { entity, mesh } = createEntity();
        const before = worldVertex(mesh);

        entity.setPosition({ x: 5 });

        const after = worldVertex(mesh);
        expect(after.x - before.x).toBeCloseTo(5);
        expect(after.y - before.y).toBeCloseTo(0);
        expect(after.z - before.z).toBeCloseTo(0);
    });

    test("repeated calls give the same result as one call with the last value", () => {
        const { entity, mesh } = createEntity();
        const before = worldVertex(mesh);

        entity.setPosition({ x: 1 });
        entity.setPosition({ x: 3, y: 2 });
        entity.setPosition({ x: 5 });

        const after = worldVertex(mesh);
        expect(after.x - before.x).toBeCloseTo(5);
        expect(after.y - before.y).toBeCloseTo(2);
    });

    test("a skinned model in a moved, rotated and scaled parent is drawn in the right place", () => {
        const { entity, root, mesh } = createEntity();
        const parent = new THREE.Group();
        parent.position.set(10, 0, 0);
        parent.rotation.y = Math.PI / 2;
        parent.scale.set(2, 2, 2);
        parent.add(root);
        parent.updateMatrixWorld(true);
        const before = worldVertex(mesh);

        entity.setPosition({ x: 5 });

        // local +5 on x, in a parent rotated 90deg about y and scaled by 2: world delta is (0, 0, -10)
        const after = worldVertex(mesh);
        expect(after.x - before.x).toBeCloseTo(0);
        expect(after.y - before.y).toBeCloseTo(0);
        expect(after.z - before.z).toBeCloseTo(-10);
    });

    test("a model without a skeleton moves as before", () => {
        const entity = new Entity();
        const mesh = new THREE.Mesh();
        entity.setBody({ body: mesh });

        entity.setPosition({ x: 5 });

        expect(mesh.position.x).toBe(5);
        expect(mesh.matrixWorld.elements[12]).toBe(5);
    });

    test("leaves the bind matrix unchanged", () => {
        const { entity, mesh } = createEntity();
        const bindMatrix = mesh.bindMatrix.clone();

        entity.setPosition({ x: -6 });

        expect(mesh.bindMatrix.elements).toEqual(bindMatrix.elements);
    });

    test("keeps a model's own bind matrix, as FBX and Collada files have", () => {
        const { entity, root, mesh } = createEntity();
        const own = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 70, 0);
        mesh.bind(mesh.skeleton, own);
        root.updateMatrixWorld(true);
        const before = worldVertex(mesh);

        entity.setPosition({ x: -6 });

        const after = worldVertex(mesh);
        expect(mesh.bindMatrix.elements).toEqual(own.elements);
        expect(after.x - before.x).toBeCloseTo(-6);
        expect(after.y - before.y).toBeCloseTo(0);
        expect(after.z - before.z).toBeCloseTo(0);
    });

    test("a cloned model moves on its own and leaves the source in place", () => {
        const { root, mesh: source } = createSkinnedBody();
        const body = SkeletonUtils.clone(root);
        const mesh = body.children[0];
        const entity = new Entity();
        entity.setBody({ body });
        const before = worldVertex(source);

        entity.setPosition({ x: -6 });

        expect(mesh.bindMatrix.elements).toEqual(source.bindMatrix.elements);
        expect(worldVertex(mesh).x - before.x).toBeCloseTo(-6);
        expect(worldVertex(source).x - before.x).toBeCloseTo(0);
    });
});
