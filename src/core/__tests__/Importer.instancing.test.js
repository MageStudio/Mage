// A saved level is loaded the way a game loads it (Importer.parseLevelData with real Models,
// Elements and Scene), then drawn with instancing on. Only reading the file is faked: like a real
// loader, every read returns a brand new scene with its own geometry and material.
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
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

const mockReads = [];
const mockFiles = {};
jest.mock("../../loaders/GLTFLoader", () => {
    const actual = jest.requireActual("../../loaders/GLTFLoader");
    return {
        ...actual,
        buildGLTFLoader: () => ({
            tracer: { addEventListener: () => {} },
            loader: {
                setOptions: () => {},
                load: (path, onLoad, _progress, onError) => {
                    mockReads.push(path);
                    const make = mockFiles[path];
                    if (make) onLoad(make());
                    else onError(new Error("404"));
                },
            },
        }),
    };
});

import * as THREE from "three";
import { Importer } from "../Importer";
import Instancing from "../Instancing";
import Models from "../../models/Models";
import Scene from "../Scene";
import Universe from "../universe";
import { ENTITY_TYPES } from "../../entities/constants";

const makeFile = (color, options) => () => {
    const scene = new THREE.Group();
    scene.add(
        new THREE.Mesh(
            new THREE.BoxGeometry(1, 1, 1),
            new THREE.MeshStandardMaterial({ color, ...options }),
        ),
    );
    return { scene, animations: [] };
};

let count = 0;
const savedModel = (name, assetPath = `models/${name}`, extra = {}) => ({
    entityType: ENTITY_TYPES.MODEL.TYPE,
    entitySubType: ENTITY_TYPES.MODEL.SUBTYPES.DEFAULT,
    name: `${name} ${count}`,
    uuid: `uuid-${count++}`,
    position: { x: count, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
    opacity: 1,
    data: {},
    scripts: [],
    tags: [],
    options: { name, assetPath, dependencies: {} },
    ...extra,
});

const load = elements => Importer.parseLevelData({ elements }, { skipWorldTransform: true });
const meshOf = element => {
    let found;
    element.getBody().traverse(child => (found = found || (child.isMesh ? child : undefined)));
    return found;
};
const batches = () => Scene.getScene().children.filter(child => child.isInstancedMesh);
const houses = () => Scene.elements.filter(e => e.isModel && e.isModel());

beforeEach(() => {
    Instancing.setEnabled(false);
    Universe.reset();
    Scene.createScene("importer-instancing-test");
    Models.map = {};
    mockReads.length = 0;
    Object.keys(mockFiles).forEach(key => delete mockFiles[key]);
    mockFiles["models/house.glb"] = makeFile(0xff0000);
    mockFiles["models/tree.glb"] = makeFile(0x00ff00);
    ["log", "warn", "error"].forEach(m => jest.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => {
    Instancing.setEnabled(false);
    jest.restoreAllMocks();
});

describe("a saved level with copies of a model", () => {
    test("draws the copies as one batch when instancing is on", async () => {
        await load(Array.from({ length: 30 }, () => savedModel("house.glb")));
        Instancing.setEnabled(true);
        Instancing.update();

        expect(Instancing.getStats()).toEqual({ groups: 1, meshes: 30 });
        expect(batches()).toHaveLength(1);
        expect(batches()[0].count).toBe(30);
    });

    test("reads each model file once", async () => {
        await load([
            ...Array.from({ length: 5 }, () => savedModel("house.glb")),
            ...Array.from({ length: 5 }, () => savedModel("tree.glb")),
            savedModel("house.glb"),
        ]);

        expect(houses()).toHaveLength(11);
        expect(mockReads.sort()).toEqual(["models/house.glb", "models/tree.glb"]);
    });

    test("two files saved under one name are both read, and each copy gets its own", async () => {
        mockFiles["old/house.glb"] = makeFile(0x0000ff);
        await load([
            savedModel("house.glb"),
            savedModel("house.glb", "old/house.glb"),
            savedModel("house.glb"),
        ]);

        expect(houses().map(h => meshOf(h).material.color.getHex())).toEqual([
            0xff0000, 0x0000ff, 0xff0000,
        ]);
    });

    test("a read that failed is tried again for the next copy", async () => {
        const file = mockFiles["models/house.glb"];
        let reads = 0;
        mockFiles["models/house.glb"] = () => (reads++ ? file() : {});
        await load([savedModel("house.glb"), savedModel("house.glb")]);

        expect(houses()).toHaveLength(1);
    });

    test("changing the colour or opacity of one copy leaves the others alone", async () => {
        await load(Array.from({ length: 4 }, () => savedModel("house.glb")));
        Instancing.setEnabled(true);
        Instancing.update();

        const [first, second, ...rest] = houses();
        first.setColor(0x123456);
        second.setOpacity(0.5);
        Instancing.update();

        expect(meshOf(first).visible).toBe(true);
        expect(meshOf(second).visible).toBe(true);
        rest.forEach(house => {
            expect(meshOf(house).material.color.getHex()).toBe(0xff0000);
            expect(meshOf(house).material.opacity).toBe(1);
        });
        expect(Instancing.getStats()).toEqual({ groups: 1, meshes: 2 });
        expect(batches()[0].material.color.getHex()).toBe(0xff0000);
    });

    test("copies saved with different colours stay different", async () => {
        const red = { materials: [{ type: "MeshStandardMaterial", color: { r: 1, g: 0, b: 0 } }] };
        const blue = { materials: [{ type: "MeshStandardMaterial", color: { r: 0, g: 0, b: 1 } }] };
        const chosen = { materialType: "BASIC", materialTypeChosen: false };
        await load(
            [red, red, blue, blue, blue].map(m =>
                savedModel("house.glb", undefined, { ...m, ...chosen }),
            ),
        );
        Instancing.setEnabled(true);
        Instancing.update();

        expect(
            batches()
                .map(b => [b.material.color.getHexString(), b.count])
                .sort(),
        ).toEqual([
            ["0000ff", 3],
            ["ff0000", 2],
        ]);
    });

    test("disposing one copy keeps the shape and textures the others still use", async () => {
        const map = new THREE.Texture();
        mockFiles["models/house.glb"] = makeFile(0xffffff, { map });
        await load(Array.from({ length: 3 }, () => savedModel("house.glb")));
        const { geometry } = meshOf(houses()[0]);
        const disposed = jest.fn();
        geometry.addEventListener("dispose", () => disposed("geometry"));
        map.addEventListener("dispose", () => disposed("texture"));

        const [first, second, third] = houses();
        first.dispose();
        second.dispose();
        expect(disposed).not.toHaveBeenCalled();

        third.dispose();
        expect(disposed.mock.calls.flat().sort()).toEqual(["geometry", "texture"]);
    });
});
