jest.mock("../../physics", () => ({
    __esModule: true,
    default: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
    PHYSICS_CONSTANTS: { COLLIDER_TYPES: {} },
}));
jest.mock("../../images/Images", () => ({ __esModule: true, default: {} }));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

import { Object3D, Scene as THREEScene, Vector3 } from "three";
import Scene from "../../core/Scene";
import Universe from "../../core/universe";
import Controls from "../../controls/Controls";
import { CONTROLS } from "../../controls/constants";
import Camera from "../camera";
import Entity from "../Entity";

const FRAME = 1 / 60;
const OFFSET = { x: 0, y: 3, z: 10 };

const makeTarget = (name, x = 0, y = 0, z = 0) => {
    const entity = new Entity({ name });
    const body = new Object3D();
    body.position.set(x, y, z);
    entity.setBody({ body });
    entity.setName(name);
    Scene.add(body, entity);
    return entity;
};

const pose = camera => {
    const { position, quaternion } = camera.getBody();
    return [...position.toArray(), ...quaternion.toArray()];
};

const frames = (count, dt = FRAME) => {
    for (let i = 0; i < count; i++) Scene.updateCameraFollow(dt);
};

describe("Camera follow", () => {
    let camera;
    let warn;

    beforeEach(() => {
        Universe.reset();
        Scene.scene = new THREEScene();
        Scene.elements = [];
        Controls.controls = {};
        camera = new Camera({ fov: 60, ratio: 1, near: 0.1, far: 1000, serializable: true });
        camera.setPosition({ x: 7, y: 8, z: 9 });
        Scene.createCamera(camera);
        warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => jest.restoreAllMocks());

    const follow = (entity, settings = {}) => {
        camera.setFollow({ offset: OFFSET, ...settings });
        camera.setFollowTarget(entity);
    };

    test("S7: without follow settings nothing is written and toJSON has no follow key", () => {
        const setPosition = jest.spyOn(camera, "setPosition");
        const lookAt = jest.spyOn(camera, "lookAt");
        const before = pose(camera);

        frames(3);
        camera.setFollowTarget(null);
        camera.stopFollowing();
        frames(3);

        expect(setPosition).not.toHaveBeenCalled();
        expect(lookAt).not.toHaveBeenCalled();
        expect(pose(camera)).toEqual(before);
        expect(camera.getFollow()).toBeNull();
        expect(camera.isFollowing()).toBe(false);
        expect(camera.toJSON(true)).not.toHaveProperty("follow");
    });

    test("settings without a target never move the camera", () => {
        camera.setFollow({ offset: OFFSET });
        const before = pose(camera);
        frames(3);
        expect(pose(camera)).toEqual(before);
    });

    test("toJSON holds the normalised settings, and they load back the same", () => {
        follow(makeTarget("Hero"), { speedSideways: 0, lookAhead: 4 });
        const saved = JSON.parse(JSON.stringify(camera.toJSON(true).follow));
        expect(saved).toMatchObject({ offset: OFFSET, speedSideways: 0.1, lookAhead: 4 });

        const loaded = new Camera({ fov: 60, ratio: 1, near: 0.1, far: 1000 });
        loaded.setFollow(saved);
        expect(loaded.getFollow()).toEqual(camera.getFollow());

        camera.setFollow(null);
        expect(camera.toJSON(true)).not.toHaveProperty("follow");
    });

    test("getFollow returns a copy", () => {
        follow(makeTarget("Hero"));
        camera.getFollow().offset.x = 99;
        camera.getFollow().target.uuid = "other";
        expect(camera.getFollow().offset.x).toBe(0);
        expect(camera.isFollowing()).toBe(true);
    });

    test("the first resolved frame starts at the follow view, looking at the target", () => {
        const hero = makeTarget("Hero", 4, 1, 0);
        follow(hero);
        const view = camera.getFollowView({ aspect: 1 });

        frames(1);

        const { x, y, z } = camera.getPosition();
        expect(x).toBeCloseTo(4);
        expect(y).toBeCloseTo(4);
        expect(z).toBeCloseTo(10);
        expect(view.position.y).toBeCloseTo(y);
        expect(view.lookAt).toEqual({ x: 4, y: 1, z: 0 });
        const expected = new Vector3(4, 1, 0).sub(camera.getPosition()).normalize();
        expect(expected.dot(new Vector3(...Object.values(camera.getDirection())))).toBeCloseTo(1);
    });

    test("getFollowView is null without a resolved target", () => {
        expect(camera.getFollowView()).toBeNull();
        camera.setFollow({ target: { uuid: "later", name: "Hero" } });
        expect(camera.getFollowView()).toBeNull();
    });

    test("getFollowView moves back for a narrow aspect", () => {
        follow(makeTarget("Hero"), { keepWidth: 10, farthest: 40 });
        const wide = camera.getFollowView({ aspect: 2 }).position.z;
        expect(camera.getFollowView({ aspect: 0.4 }).position.z).toBeGreaterThan(wide);
        expect(camera.getFollowView().position.z).toBeCloseTo(
            camera.getFollowView({ aspect: 1 }).position.z,
        );
    });

    test("an unresolved target is left alone without a warning, not looked up by name", () => {
        makeTarget("Hero", 50);
        camera.setFollow({ target: { uuid: "later", name: "Hero" }, offset: OFFSET });
        const before = pose(camera);
        frames(3);
        expect(pose(camera)).toEqual(before);
        expect(warn).not.toHaveBeenCalled();

        makeTarget("Late", 20).setUuid("later");
        frames(1);
        expect(camera.getPosition().x).toBeCloseTo(20);
    });

    test("follows the world position of a child", () => {
        const parent = makeTarget("Parent", 10);
        const child = makeTarget("Child", 5);
        parent.getBody().add(child.getBody());
        follow(child);
        frames(1);
        expect(camera.getPosition().x).toBeCloseTo(15);
    });

    test("setFollowTarget fills an unset offset and never overwrites a set one", () => {
        camera.setFollowTarget(makeTarget("Hero", 1, 2, 3));
        expect(camera.getFollow().offset).toEqual({ x: 6, y: 6, z: 6 });
        camera.setFollowTarget(makeTarget("Other", 5, 5, 5));
        expect(camera.getFollow().offset).toEqual({ x: 6, y: 6, z: 6 });
    });

    test("loaded settings without an offset keep the camera's distance", () => {
        const hero = makeTarget("Hero", 1, 2, 3);
        camera.setFollow({ target: { uuid: hero.uuid(), name: "Hero" } });
        expect(camera.getFollowView().position.x).toBeCloseTo(7);
        frames(2);
        expect(camera.getPosition().x).toBeCloseTo(7);
        expect(camera.getPosition().y).toBeCloseTo(8);
    });

    test("changing the target eases to the new one", () => {
        follow(makeTarget("A"));
        frames(1);
        camera.setFollowTarget(makeTarget("B", 10));
        frames(1);
        const { x } = camera.getPosition();
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(1.5);
        frames(300);
        // B never moved, so there is no look-ahead.
        expect(camera.getPosition().x).toBeCloseTo(10);
    });

    test("S6: a disposed target leaves the camera in place with one warning at most", () => {
        const hero = makeTarget("Hero");
        follow(hero);
        for (let i = 0; i < 30; i++) {
            hero.getBody().position.x += 5 * FRAME;
            frames(1);
        }
        const before = pose(camera);

        hero.dispose();
        expect(() => frames(60)).not.toThrow();

        pose(camera).forEach((value, i) => expect(value).toBeCloseTo(before[i]));
        expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
    });

    test("S6: a target that doesn't resolve holds the pose, even with new settings", () => {
        follow(makeTarget("Hero"));
        frames(1);
        const before = pose(camera);

        camera.setFollow({ target: { uuid: "gone", name: "Gone" }, offset: null });
        frames(3);

        pose(camera).forEach((value, i) => expect(value).toBeCloseTo(before[i]));
    });

    test.each([
        ["stopFollowing", () => camera.stopFollowing()],
        ["setFollowTarget(null)", () => camera.setFollowTarget(null)],
        ["setFollowTarget()", () => camera.setFollowTarget()],
    ])("%s holds the camera and keeps the other settings", (_name, stop) => {
        const hero = makeTarget("Hero");
        follow(hero, { lookAhead: 4 });
        frames(1);
        const before = pose(camera);

        stop();
        hero.getBody().position.x = 30;
        frames(5);

        expect(pose(camera)).toEqual(before);
        expect(camera.isFollowing()).toBe(false);
        expect(camera.getFollow()).toMatchObject({ target: null, offset: OFFSET, lookAhead: 4 });
    });

    test("scripts moving the camera while following have no effect on the next frame", () => {
        follow(makeTarget("Hero"));
        frames(1);
        const before = pose(camera);
        camera.setPosition({ x: 100, y: 100, z: 100 });
        camera.lookAt({ x: -5, y: 0, z: 0 });
        frames(1);
        pose(camera).forEach((value, i) => expect(value).toBeCloseTo(before[i]));
    });

    test("a dt of 0 re-applies the pose without advancing", () => {
        const hero = makeTarget("Hero");
        follow(hero);
        frames(1);
        const before = pose(camera);
        hero.getBody().position.x = 10;
        camera.setPosition({ x: 100 });
        frames(10, 0);
        pose(camera).forEach((value, i) => expect(value).toBeCloseTo(before[i]));
        frames(1);
        expect(camera.getPosition().x).toBeGreaterThan(0);
    });

    test.each(["FPS", "TPS", "ORBIT", "FLY"])("%s controls win until disposed", name => {
        follow(makeTarget("Hero"));
        frames(1);
        Controls.controls[CONTROLS[name]] = { dispose: jest.fn() };
        camera.setPosition({ x: 100, y: 100, z: 100 });
        const before = pose(camera);
        frames(3);
        expect(pose(camera)).toEqual(before);

        Controls.dispose();
        frames(1);
        expect(camera.getPosition().x).toBeCloseTo(0);
    });

    test("transform controls do not stop following", () => {
        follow(makeTarget("Hero", 3));
        Controls.controls[CONTROLS.TRANSFORM] = {};
        frames(1);
        expect(camera.getPosition().x).toBeCloseTo(3);
    });

    test("only the scene camera follows", () => {
        const hero = makeTarget("Hero", 3);
        const gameCamera = new Camera({ fov: 60, ratio: 1, near: 0.1, far: 1000 });
        Scene.add(gameCamera.getBody(), gameCamera);
        gameCamera.setFollow({ target: { uuid: hero.uuid(), name: "Hero" }, offset: OFFSET });
        frames(3);
        Universe.update(FRAME);
        expect(gameCamera.getPosition().toArray()).toEqual([0, 0, 0]);
    });

    test("a camera with a parent still ends at the world follow view", () => {
        const parent = new Object3D();
        parent.position.set(5, 5, 5);
        parent.rotation.y = 1;
        parent.add(camera.getBody());
        follow(makeTarget("Hero", 3));
        frames(1);
        const world = camera.getBody().getWorldPosition(new Vector3());
        expect(world.x).toBeCloseTo(3);
        expect(world.y).toBeCloseTo(3);
        expect(world.z).toBeCloseTo(10);
    });
});
