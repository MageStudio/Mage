jest.mock("whatwg-fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

import { Scene as THREEScene } from "three";
import { Importer } from "../Importer";
import Scene from "../Scene";
import Universe from "../universe";
import Config from "../config";
import Camera from "../../entities/camera";
import { ENTITY_TYPES } from "../../entities/constants";

const follow = {
    target: { uuid: "hero", name: "Hero" },
    offset: { x: 0, y: 3, z: 10 },
    lookAtHeight: 1,
    speedSideways: 4,
    speedUpDown: 2,
    lookAhead: 3,
    keepWidth: 10,
    nearest: 9,
    farthest: 30,
};
const cameraData = {
    entitySubType: ENTITY_TYPES.CAMERA.SUBTYPES.GAME,
    uuid: "game-camera",
    name: "Game Camera",
};

describe("Importer.parseLevelData camera follow", () => {
    beforeEach(() => {
        jest.spyOn(Config, "camera").mockReturnValue({ fov: 60, near: 0.1, far: 1000 });
        jest.spyOn(Config, "screen").mockReturnValue({ ratio: 1 });
        Universe.reset();
        Scene.scene = new THREEScene();
        Scene.elements = [];
        Scene.createCamera(new Camera({ serializable: false }));
    });

    afterEach(() => jest.restoreAllMocks());

    test("follow round-trips through toJSON and parseLevelData", async () => {
        await Importer.parseLevelData({ cameras: [{ ...cameraData, follow }] });

        const gameCamera = Universe.getByUUID("game-camera");
        expect(gameCamera.toJSON(true).follow).toEqual(follow);
        expect(Scene.getCamera().getFollow()).toEqual(follow);
    });

    test("applyToSceneCamera: false leaves the scene camera without follow", async () => {
        await Importer.parseLevelData(
            { cameras: [{ ...cameraData, follow }] },
            { applyToSceneCamera: false },
        );

        expect(Universe.getByUUID("game-camera").getFollow()).toEqual(follow);
        expect(Scene.getCamera().getFollow()).toBeNull();
    });

    test("S7: level data without follow sets none", async () => {
        await Importer.parseLevelData({ cameras: [cameraData] });

        expect(Universe.getByUUID("game-camera").toJSON(true)).not.toHaveProperty("follow");
        expect(Scene.getCamera().getFollow()).toBeNull();
    });
});
