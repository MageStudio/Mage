/** @jest-environment jsdom */
// Collada models created the way a game creates them: a real .dae text through the real loader,
// Models, Element and THREE. Only the download is faked.
jest.mock("three", () => jest.requireActual("three"));
jest.mock("whatwg-fetch", () => ({ fetch: jest.fn() }));
jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({
        start: jest.fn(),
        stop: jest.fn(),
        send: jest.fn(),
        onTransition: jest.fn(),
    })),
}));

import * as THREE from "three";
import ColladaLoader from "../../loaders/ColladaLoader";
import Scene from "../../core/Scene";
import Models from "../Models";

const source = (id, type, values, stride) => `
    <source id="${id}">
        <${type} id="${id}-array" count="${values.split(" ").length}">${values}</${type}>
        <technique_common><accessor source="#${id}-array" stride="${stride}"/></technique_common>
    </source>`;

const IDENTITY = "1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1";
const LIFTED = "1 0 0 0 0 1 0 0 0 0 1 1 0 0 0 1";

const geometry = `
    <library_geometries><geometry id="body"><mesh>
        ${source("body-positions", "float_array", "0 0 2 1 0 0 0 0 0", 3)}
        <vertices id="body-vertices"><input semantic="POSITION" source="#body-positions"/></vertices>
        <triangles count="1"><input semantic="VERTEX" source="#body-vertices" offset="0"/><p>0 1 2</p></triangles>
    </mesh></geometry></library_geometries>`;

const animate = target => `
    <library_animations><animation id="lift">
        ${source("lift-in", "float_array", "0 1", 1)}
        ${source("lift-out", "float_array", `${IDENTITY} ${LIFTED}`, 16)}
        <sampler id="lift-sampler">
            <input semantic="INPUT" source="#lift-in"/><input semantic="OUTPUT" source="#lift-out"/>
        </sampler>
        <channel source="#lift-sampler" target="${target}/transform"/>
    </animation></library_animations>`;

const file = ({ upAxis = "Z_UP", libraries, nodes }) => `<?xml version="1.0"?>
    <COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
        <asset><unit name="meter" meter="1"/><up_axis>${upAxis}</up_axis></asset>
        ${libraries}
        <library_visual_scenes><visual_scene id="Scene" name="Scene">${nodes}</visual_scene></library_visual_scenes>
        <scene><instance_visual_scene url="#Scene"/></scene>
    </COLLADA>`;

// One triangle, whose first vertex is 2 units above the ground, on one bone. The clip "default"
// lifts the bone by 1 unit in 1 second.
const skinnedFile = upAxis =>
    file({
        upAxis,
        libraries: `${geometry}
            <library_controllers><controller id="skin"><skin source="#body">
                <bind_shape_matrix>${IDENTITY}</bind_shape_matrix>
                ${source("skin-joints", "Name_array", "hips", 1)}
                ${source("skin-binds", "float_array", IDENTITY, 16)}
                ${source("skin-weights", "float_array", "1", 1)}
                <joints>
                    <input semantic="JOINT" source="#skin-joints"/>
                    <input semantic="INV_BIND_MATRIX" source="#skin-binds"/>
                </joints>
                <vertex_weights count="3">
                    <input semantic="JOINT" source="#skin-joints" offset="0"/>
                    <input semantic="WEIGHT" source="#skin-weights" offset="1"/>
                    <vcount>1 1 1</vcount><v>0 0 0 0 0 0</v>
                </vertex_weights>
            </skin></controller></library_controllers>
            ${animate("hips")}`,
        nodes: `<node id="Armature" name="Armature" type="NODE">
                <node id="hips" name="hips" sid="hips" type="JOINT"><matrix sid="transform">${IDENTITY}</matrix></node>
                <node id="Body" name="Body" type="NODE">
                    <instance_controller url="#skin"><skeleton>#hips</skeleton></instance_controller>
                </node>
            </node>`,
    });

// The same triangle and clip without a skin: the clip moves the node itself.
const animatedNodeFile = file({
    libraries: `${geometry}${animate("Lift")}`,
    nodes: `<node id="Lift" name="Lift" type="NODE"><matrix sid="transform">${IDENTITY}</matrix>
            <instance_geometry url="#body"/></node>
        <node id="Other" name="Other" type="NODE"/>`,
});

const load = async text => {
    jest.spyOn(ColladaLoader.prototype, "load").mockImplementation(function (_path, onLoad) {
        onLoad(this.parse(text, ""));
    });
    await Models.loadModels({ trooper: "trooper.dae" });
};

const createAt = position => {
    const element = Models.create("trooper");
    element.setPosition(position);
    return element;
};

const findMesh = element => {
    let found;
    element.getBody().traverse(child => {
        if (child.isMesh) found = child;
    });
    return found;
};

// Where the renderer draws the vertex that is 2 units above the ground.
const drawnTop = element => {
    element.getBody().updateMatrixWorld(true);
    const mesh = findMesh(element);
    const vertex = new THREE.Vector3();
    if (mesh.isSkinnedMesh) mesh.boneTransform(0, vertex);
    else vertex.fromBufferAttribute(mesh.geometry.attributes.position, 0);
    return vertex.applyMatrix4(mesh.matrixWorld).toArray();
};

const expectAt = (actual, expected) =>
    expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value));

beforeEach(() => {
    ["log", "warn"].forEach(level => jest.spyOn(console, level).mockImplementation(() => {}));
    Scene.createScene("collada-test");
});

afterEach(() => {
    Models.map = {};
    jest.restoreAllMocks();
});

describe("Models.create with a skinned Collada file", () => {
    test("draws every copy upright, where it was put", async () => {
        await load(skinnedFile("Z_UP"));

        const left = createAt({ x: -6 });
        const right = createAt({ x: 0 });

        expectAt(drawnTop(left), [-6, 2, 0]);
        expectAt(drawnTop(right), [0, 2, 0]);
    });

    test("animates every copy on its own, upright, where it was put", async () => {
        await load(skinnedFile("Z_UP"));
        const left = createAt({ x: -6 });
        const right = createAt({ x: 0 });

        left.playAnimation("default");
        right.playAnimation("default");
        left.animationHandler.update(0.25);
        right.animationHandler.update(0.75);

        expectAt(drawnTop(left), [-6, 2.25, 0]);
        expectAt(drawnTop(right), [0, 2.75, 0]);
    });

    test("can be moved and turned while its animation plays", async () => {
        await load(skinnedFile("Z_UP"));
        const trooper = createAt({ x: -6 });
        trooper.playAnimation("default");
        trooper.animationHandler.update(0.25);

        trooper.setPosition({ x: 3, y: 1 });
        trooper.setRotation({ z: Math.PI / 2 });
        trooper.animationHandler.update(0.25);

        expectAt(drawnTop(trooper), [0.5, 1, 0]);
    });

    test("starts with no rotation of its own", async () => {
        await load(skinnedFile("Z_UP"));

        const { x, y, z } = createAt({ x: 0 }).getRotation();

        expectAt([x, y, z], [0, 0, 0]);
    });

    test("leaves a Y_UP file the way it was authored", async () => {
        await load(skinnedFile("Y_UP"));

        expectAt(drawnTop(createAt({ x: -6 })), [-6, 0, 2]);
    });

    test("leaves the loaded file alone, so later copies are like the first", async () => {
        await load(skinnedFile("Z_UP"));
        const first = createAt({ x: -6 });
        first.playAnimation("default");
        first.animationHandler.update(0.5);

        expectAt(drawnTop(createAt({ x: 0 })), [0, 2, 0]);
    });
});

describe("Models.create with a Collada file that animates a node without a skin", () => {
    test("moves the node, not the whole model", async () => {
        await load(animatedNodeFile);
        const model = createAt({ x: -6 });

        model.playAnimation("default");
        model.animationHandler.update(0.5);

        expectAt(model.getPosition().toArray(), [-6, 0, 0]);
        expectAt(drawnTop(model), [-6, 0, 2.5]);
    });
});

describe("Models.create with other skinned files", () => {
    test.each(["glb", "gltf", "fbx"])("keeps the clips and hierarchy of a .%s", extension => {
        const scene = new THREE.Group();
        scene.rotation.x = -Math.PI / 2;
        const bone = new THREE.Bone();
        bone.name = "hips";
        const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
        mesh.add(bone);
        mesh.bind(new THREE.Skeleton([bone]));
        scene.add(mesh);
        const clip = new THREE.AnimationClip("walk", -1, [
            new THREE.VectorKeyframeTrack("hips.position", [0, 1], [0, 0, 0, 0, 0, 1]),
        ]);
        Models.storeModel("trooper", { scene, animations: [clip] }, extension);

        const model = Models.create("trooper");

        expect(model.animations[0]).toBe(clip);
        expect(model.getBody().children.map(child => child.type)).toEqual(["SkinnedMesh"]);
        expectAt(model.getBody().quaternion.toArray(), [0, 0, 0, 1]);
    });
});
