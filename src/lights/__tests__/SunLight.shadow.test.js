jest.mock("../../physics", () => ({
    __esModule: true,
    default: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
    PHYSICS_CONSTANTS: { COLLIDER_TYPES: {} },
}));
jest.mock("../../images/Images", () => ({ __esModule: true, default: {} }));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

import { Object3D, PCFShadowMap, Scene as THREEScene, Vector3 } from "three";
import Scene from "../../core/Scene";
import Universe from "../../core/universe";
import Config from "../../core/config";
import Controls from "../../controls/Controls";
import Camera from "../../entities/camera";
import Entity from "../../entities/Entity";
import SunLight from "../SunLight";
import Lights from "../Lights";

const update = sun => {
    const body = sun.getBody();
    body.updateMatrixWorld(true);
    body.target.updateMatrixWorld(true);
    body.shadow.updateMatrices(body);
};

const project = (sun, point) => {
    const { shadow } = sun.getBody();
    const p = new Vector3(point.x, point.y, point.z).applyMatrix4(shadow.matrix);
    return [p.x * shadow.mapSize.x, p.y * shadow.mapSize.y];
};

const makeEntity = (x = 0, y = 0, z = 0) => {
    const entity = new Entity({ name: "followed" });
    const body = new Object3D();
    body.position.set(x, y, z);
    entity.setBody({ body });
    Scene.add(body, entity);
    return entity;
};

describe("SunLight shadow square", () => {
    let camera;

    beforeEach(() => {
        jest.spyOn(Config, "lights").mockReturnValue({ shadows: true });
        Universe.reset();
        Lights.dispose();
        Scene.scene = new THREEScene();
        Scene.elements = [];
        Scene.renderer = undefined;
        Controls.controls = {};
        camera = new Camera({ fov: 60, ratio: 1, near: 0.1, far: 1000, serializable: false });
        Scene.createCamera(camera);
    });

    afterEach(() => jest.restoreAllMocks());

    const makeSun = (options = {}) =>
        new SunLight({ position: { x: 30, y: 50, z: 20 }, ...options });

    test("S7 a sun without the new fields keeps three's updateMatrices, frustum and shadow settings", () => {
        const sun = makeSun();
        const { shadow } = sun.getBody();

        expect(Object.prototype.hasOwnProperty.call(shadow, "updateMatrices")).toBe(false);
        expect(shadow.updateMatrices).toBe(Object.getPrototypeOf(shadow).updateMatrices);
        expect(shadow.camera.left).toBe(-50);
        expect(shadow.camera.right).toBe(50);
        expect(shadow.camera.top).toBe(50);
        expect(shadow.camera.bottom).toBe(-50);
        expect(shadow.mapSize.x).toBe(512);
        expect(shadow.bias).toBe(-0.0001);
        expect(shadow.radius).toBe(1);
        expect(shadow.normalBias).toBe(0);
    });

    test("S7 toJSON has none of the new keys without them", () => {
        const json = makeSun().toJSON(true);

        expect(json).not.toHaveProperty("shadowFollow");
        expect(json).not.toHaveProperty("shadowArea");
        expect(json).not.toHaveProperty("shadowSoftness");
    });

    test("invalid values are handled", () => {
        const sun = makeSun();
        sun.setShadowArea(40);

        [0, -3, NaN, Infinity, "big", null, undefined].forEach(bad => sun.setShadowArea(bad));
        expect(sun.getShadowArea()).toBe(40);

        sun.setShadowSoftness(5);
        expect(sun.getShadowSoftness()).toBe(1);
        sun.setShadowSoftness(-2);
        expect(sun.getShadowSoftness()).toBe(0);
        sun.setShadowSoftness(NaN);
        expect(sun.getShadowSoftness()).toBe(0);

        sun.setShadowFollow("sideways");
        expect(sun.getShadowFollow().mode).toBe("none");
    });

    test("constructor and create accept the new fields, and the saved square is used", () => {
        const sun = SunLight.create({
            shadowFollow: { mode: "camera", target: null },
            shadowArea: 36,
            shadowSoftness: 0.5,
            mapSize: 1024,
        });
        const { shadow } = sun.getBody();

        expect(sun.getShadowFollow()).toEqual({ mode: "camera", target: null });
        expect(sun.getShadowArea()).toBe(36);
        expect(shadow.camera.right).toBe(18);
        expect(shadow.radius).toBe(2);
        expect(sun.getShadowSoftness()).toBe(0.5);
    });

    test("normalBias is one shadow pixel times max(1, radius) only with a saved area", () => {
        const sun = makeSun({ mapSize: 1024 });
        sun.setShadowSoftness(1);
        expect(sun.getBody().shadow.normalBias).toBe(0);

        sun.setShadowArea(40);
        expect(sun.getBody().shadow.normalBias).toBeCloseTo((40 / 1024) * 4, 10);
    });

    test("S1 the square follows the camera over 120 units and keeps what is in front inside", () => {
        const sun = makeSun({ shadowFollow: { mode: "camera" }, shadowArea: 40, mapSize: 1024 });
        const pixel = 40 / 1024;
        const body = camera.getBody();
        body.lookAt(0, 0, -100);

        for (let z = 0; z <= 120; z += 6) {
            body.position.set(3, 2, -z);
            body.updateMatrixWorld(true);
            update(sun);

            const ahead = body
                .getWorldDirection(new Vector3())
                .multiplyScalar(11.5)
                .add(body.position);
            const [u, v] = project(sun, ahead);
            expect(u).toBeGreaterThan(0);
            expect(u).toBeLessThan(1024);
            expect(v).toBeGreaterThan(0);
            expect(v).toBeLessThan(1024);

            // centre: where the square's middle (uv 0.5) lands, compared with camera + forward * 20
            const expected = body
                .getWorldDirection(new Vector3())
                .multiplyScalar(20)
                .add(body.position);
            const [cu, cv] = project(sun, expected);
            expect(Math.abs(cu - 512)).toBeLessThanOrEqual(1);
            expect(Math.abs(cv - 512)).toBeLessThanOrEqual(1);
            expect(pixel).toBeGreaterThan(0);
        }
    });

    test("S1 Lights.setShadowFocus replaces the camera centre and Lights.dispose clears it", () => {
        const sun = makeSun({ shadowFollow: { mode: "camera" }, shadowArea: 40, mapSize: 1024 });
        camera.getBody().position.set(500, 0, 500);
        Lights.setShadowFocus(() => ({ x: 10, y: 0, z: 10 }));
        update(sun);

        const [u, v] = project(sun, { x: 10, y: 0, z: 10 });
        expect(Math.abs(u - 512)).toBeLessThanOrEqual(1);
        expect(Math.abs(v - 512)).toBeLessThanOrEqual(1);

        Lights.dispose();
        expect(Lights.getShadowFocus()).toBeNull();
        Lights.setShadowFocus(() => ({ x: 1, y: 1, z: 1 }));
        Lights.setShadowFocus(null);
        expect(Lights.getShadowFocus()).toBeNull();
    });

    test.each([
        ["slanted", { x: 30, y: 50, z: 20 }],
        ["overhead", { x: 0, y: 1, z: 0 }],
    ])("S3 a %s sun moves the square in whole shadow pixels", (_name, position) => {
        const sun = makeSun({
            position,
            shadowFollow: { mode: "camera" },
            shadowArea: 40,
            mapSize: 1024,
        });
        const world = { x: 7.3, y: 0.4, z: -3.9 };
        Lights.setShadowFocus(() => focus);
        let focus = { x: 0, y: 0, z: 0 };
        update(sun);
        const [u0, v0] = project(sun, world);

        for (let i = 1; i <= 80; i++) {
            focus = { x: i * 0.0137, y: i * 0.0051, z: -i * 0.0229 };
            update(sun);
            const [u, v] = project(sun, world);
            const du = u - u0;
            const dv = v - v0;
            expect(Math.abs(du - Math.round(du))).toBeLessThan(1e-3);
            expect(Math.abs(dv - Math.round(dv))).toBeLessThan(1e-3);
        }
    });

    test("S4 an entity centres the square, keeps the last centre after dispose, never throws", () => {
        const entity = makeEntity(12, 0, -8);
        const sun = makeSun({ shadowArea: 40, mapSize: 1024 });
        sun.setShadowFollow("entity", entity);

        update(sun);
        let [u, v] = project(sun, { x: 12, y: 0, z: -8 });
        expect(Math.abs(u - 512)).toBeLessThanOrEqual(1);
        expect(Math.abs(v - 512)).toBeLessThanOrEqual(1);

        Universe.reset();
        expect(() => update(sun)).not.toThrow();
        [u, v] = project(sun, { x: 12, y: 0, z: -8 });
        expect(Math.abs(u - 512)).toBeLessThanOrEqual(1);
        expect(Math.abs(v - 512)).toBeLessThanOrEqual(1);
    });

    test("S4 an entity never found, or a reset, behaves as none", () => {
        const sun = makeSun({ shadowArea: 40 });
        const reference = makeSun({ shadowArea: 40 });
        sun.setShadowFollow("entity", "missing");
        update(sun);
        update(reference);
        expect(sun.getBody().shadow.matrix.toArray()).toEqual(
            reference.getBody().shadow.matrix.toArray(),
        );

        const entity = makeEntity(50, 0, 50);
        sun.setShadowFollow("entity", entity);
        update(sun);
        sun.resetShadowFollow();
        update(sun);
        expect(sun.getBody().shadow.matrix.toArray()).toEqual(
            reference.getBody().shadow.matrix.toArray(),
        );
        expect(Object.prototype.hasOwnProperty.call(sun.getBody().shadow, "updateMatrices")).toBe(
            false,
        );
    });

    test("following never writes the light's position, target or intensity", () => {
        const sun = makeSun({ shadowFollow: { mode: "camera" }, shadowArea: 40 });
        const body = sun.getBody();
        const before = [body.position.toArray(), body.target.position.toArray(), body.intensity];

        camera.getBody().position.set(80, 3, -40);
        update(sun);
        update(sun);

        expect([body.position.toArray(), body.target.position.toArray(), body.intensity]).toEqual(
            before,
        );
    });

    test("the camera's unshaken position is used while it is shaken", () => {
        const sun = makeSun({ shadowFollow: { mode: "camera" }, shadowArea: 40, mapSize: 1024 });
        const body = camera.getBody();
        body.lookAt(0, 0, -1);
        body.position.set(0, 0, 0);
        camera.unshakenPosition = new Vector3(0, 0, 0);
        body.position.set(0.9, 0.9, 0);
        body.updateMatrixWorld(true);
        update(sun);

        const [u, v] = project(sun, { x: 0, y: 0, z: -20 });
        expect(Math.abs(u - 512)).toBeLessThanOrEqual(1);
        expect(Math.abs(v - 512)).toBeLessThanOrEqual(1);
    });

    test("setShadowRange changes near and far and leaves the visible area, saved or not", () => {
        const plain = makeSun();
        plain.setShadowRange(1, 300);
        expect(plain.getShadowCameraNearFar()).toEqual({ near: 1, far: 300 });
        expect(plain.getBody().shadow.camera.right).toBe(50);

        const saved = makeSun({ shadowArea: 36 });
        saved.setShadowRange(2, 500);
        expect(saved.getBody().shadow.camera.right).toBe(18);
        expect(saved.getBody().shadow.camera.far).toBe(500);
    });

    test("setShadowCameraNearFar keeps the saved area", () => {
        const sun = makeSun({ shadowArea: 36 });
        sun.setShadowCameraNearFar(1, 400);
        expect(sun.getBody().shadow.camera.right).toBe(18);
    });

    test("changing the map size on a live sun disposes the old shadow map", () => {
        const sun = makeSun();
        const { shadow } = sun.getBody();
        const dispose = jest.fn();
        shadow.map = { dispose };

        sun.setMapSize(1024);

        expect(dispose).toHaveBeenCalledTimes(1);
        expect(shadow.map).toBeNull();
        expect(shadow.mapSize.x).toBe(1024);
    });

    test("setting the same map size keeps the shadow map", () => {
        const sun = makeSun();
        const map = { dispose: jest.fn() };
        sun.getBody().shadow.map = map;
        sun.setMapSize(512);
        expect(sun.getBody().shadow.map).toBe(map);
    });

    test("softness switches a renderer on another shadow type to the hard type", () => {
        const setShadowType = jest.spyOn(Scene, "setShadowType").mockImplementation(() => {});
        const updateChildren = jest.spyOn(Scene, "updateChildren").mockImplementation(() => {});
        Scene.renderer = {};
        const sun = makeSun();

        updateChildren.mockClear();
        sun.setShadowSoftness(0.5);
        expect(setShadowType).toHaveBeenCalledWith("HARD");
        expect(updateChildren).toHaveBeenCalled();

        setShadowType.mockClear();
        Scene.shadowType = PCFShadowMap;
        sun.setShadowSoftness(0.7);
        expect(setShadowType).not.toHaveBeenCalled();
        Scene.renderer = undefined;
    });

    test("a sun without a saved softness, or without a renderer, never touches the shadow type", () => {
        const setShadowType = jest.spyOn(Scene, "setShadowType").mockImplementation(() => {});
        Scene.renderer = {};
        makeSun();
        expect(setShadowType).not.toHaveBeenCalled();

        Scene.renderer = undefined;
        makeSun().setShadowSoftness(0.5);
        expect(setShadowType).not.toHaveBeenCalled();
    });
});
