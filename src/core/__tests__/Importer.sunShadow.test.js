jest.mock("whatwg-fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

import { Scene as THREEScene } from "three";
import { Importer } from "../Importer";
import Scene from "../Scene";
import Universe from "../universe";
import Config from "../config";
import Lights from "../../lights/Lights";
import Camera from "../../entities/camera";
import { ENTITY_TYPES } from "../../entities/constants";

const sunData = {
    entitySubType: ENTITY_TYPES.LIGHT.SUBTYPES.SUN,
    uuid: "sun",
    name: "Sun",
    color: 0xffffff,
    intensity: 0.8,
    castShadow: true,
    position: { x: 0, y: 40, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
    data: {},
    tags: [],
    target: {
        uuid: "sun-target",
        name: "Target",
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        quaternion: { x: 0, y: 0, z: 0, w: 1 },
        scale: { x: 1, y: 1, z: 1 },
        data: {},
        tags: [],
    },
    bias: -0.0002,
    mapSize: 1024,
    shadowCamera: { near: 0.5, far: 200, fov: 75 },
    shadowFollow: { mode: "entity", target: "hero" },
    shadowArea: 36,
    shadowSoftness: 0.25,
};

describe("Importer sun shadow fields", () => {
    beforeEach(() => {
        jest.spyOn(Config, "lights").mockReturnValue({ shadows: true });
        jest.spyOn(Config, "camera").mockReturnValue({ fov: 60, near: 0.1, far: 1000 });
        jest.spyOn(Config, "screen").mockReturnValue({ ratio: 1 });
        Universe.reset();
        Lights.dispose();
        Scene.scene = new THREEScene();
        Scene.elements = [];
        Scene.renderer = undefined;
        Scene.createCamera(new Camera({ serializable: false }));
    });

    afterEach(() => jest.restoreAllMocks());

    const importSun = async data => {
        await Importer.parseLevelData({ lights: [data] });
        return Universe.getByUUID("sun") ?? Lights.getLights()[0];
    };

    test("S7 the new fields survive toJSON, Importer and toJSON, and shadowCamera keeps the area", async () => {
        const sun = await importSun(sunData);
        const first = sun.toJSON(true);

        expect(first.shadowFollow).toEqual({ mode: "entity", target: "hero" });
        expect(first.shadowArea).toBe(36);
        expect(first.shadowSoftness).toBe(0.25);
        expect(sun.getBody().shadow.camera.right).toBe(18);

        Universe.reset();
        Lights.dispose();
        const again = await importSun({ ...first, entitySubType: sunData.entitySubType });
        const second = again.toJSON(true);

        expect(second.shadowFollow).toEqual(first.shadowFollow);
        expect(second.shadowArea).toBe(first.shadowArea);
        expect(second.shadowSoftness).toBe(first.shadowSoftness);
        expect(again.getBody().shadow.camera.right).toBe(18);
    });

    test("S7 a saved sun without the fields imports as an existing sun", async () => {
        const old = { ...sunData };
        delete old.shadowFollow;
        delete old.shadowArea;
        delete old.shadowSoftness;
        const sun = await importSun(old);
        const json = sun.toJSON(true);

        expect(json).not.toHaveProperty("shadowFollow");
        expect(json).not.toHaveProperty("shadowArea");
        expect(json).not.toHaveProperty("shadowSoftness");
        expect(sun.getBody().shadow.camera.right).toBe(100);
    });
});
