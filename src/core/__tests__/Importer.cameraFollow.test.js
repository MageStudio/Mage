jest.mock("whatwg-fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

import { Scene as THREEScene } from "three";
import { Importer } from "../Importer";
import Scene from "../Scene";
import Universe from "../universe";
import Config from "../config";
import Camera from "../../entities/camera";
import Models from "../../models/Models";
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

    const cube = (uuid, x, extra = {}) => ({
        entityType: ENTITY_TYPES.MESH.TYPE,
        entitySubType: ENTITY_TYPES.MESH.SUBTYPES.CUBE,
        uuid,
        name: uuid,
        options: { name: uuid },
        data: {},
        position: { x, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        quaternion: { x: 0, y: 0, z: 0, w: 1 },
        scale: { x: 1, y: 1, z: 1 },
        ...extra,
    });

    test.each([
        ["parentUUID", { parentUUID: "parent" }, {}],
        ["the legacy children array", {}, { children: ["hero"] }],
    ])(
        "a child target linked by %s is followed once it is parented",
        async (_name, child, parent) => {
            let finishLoading;
            const loading = new Promise(resolve => (finishLoading = resolve));
            jest.spyOn(Models, "loadAssetByPath").mockReturnValue(loading);
            jest.spyOn(Models, "create").mockReturnValue(null);
            jest.spyOn(console, "warn").mockImplementation(() => {});

            const done = Importer.parseLevelData({
                cameras: [{ ...cameraData, follow }],
                elements: [
                    cube("parent", 10, parent),
                    cube("hero", 5, child),
                    {
                        entityType: ENTITY_TYPES.MODEL.TYPE,
                        options: { name: "slow", assetPath: "slow.glb" },
                    },
                ],
            }).then(() => {
                // The first frame after the import, before anything else can run.
                Scene.updateCameraFollow(1 / 60);
                return Scene.getCamera().getPosition().x;
            });
            await new Promise(resolve => setTimeout(resolve, 20));
            expect(Models.loadAssetByPath).toHaveBeenCalled();
            expect(Universe.getByUUID("hero")).toBeDefined();
            Scene.updateCameraFollow(1 / 60);

            finishLoading(null);

            expect(await done).toBeCloseTo(15);
            expect(Scene.getCamera().followState.side).toBe(0);
        },
    );

    test("a second import without follow clears the imported settings straight away", async () => {
        await Importer.parseLevelData({ cameras: [{ ...cameraData, follow }] });
        await Importer.parseLevelData({ cameras: [cameraData] });

        expect(Scene.getCamera().getFollow()).toBeNull();
    });

    test("an import without follow keeps what a script set before it, e.g. in onCreate", async () => {
        Scene.getCamera().setFollow(follow);
        await Importer.parseLevelData({ cameras: [cameraData] });

        expect(Scene.getCamera().getFollow()).toEqual(follow);
    });
});
