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
import Camera from "../camera";
import Entity from "../Entity";

const drawn = camera => camera.getBody().position.clone();

// What Level.render does around a draw; returns the drawn (shaken) position.
const frame = (dt, camera) => {
    Scene.updateCameraFollow(dt);
    const seen = drawn(camera);
    Scene.endCameraShake();
    return seen;
};

const run = (camera, seconds, fps) => {
    const out = [];
    const dt = 1 / fps;
    for (let t = 0; t < seconds + 0.2; t += dt) out.push({ t, p: frame(dt, camera) });
    return out;
};

describe("Camera shake", () => {
    let camera;
    const start = new Vector3(1, 2, 3);

    beforeEach(() => {
        Universe.reset();
        Scene.scene = new THREEScene();
        Scene.elements = [];
        Controls.controls = {};
        camera = new Camera({ fov: 60, ratio: 1, near: 0.1, far: 1000, serializable: true });
        camera.setPosition(start);
        Scene.createCamera(camera);
        global.window = {};
    });

    afterEach(() => {
        delete global.window;
        jest.restoreAllMocks();
    });

    test("S5 drawn position is displaced by at most the strength, shrinks to 0, then matches the unshaken run", () => {
        camera.shake(0.5, 0.5);
        const frames = run(camera, 0.5, 60);

        const dist = frames.map(({ p }) => p.distanceTo(start));
        expect(Math.max(...dist)).toBeGreaterThan(0.05);
        expect(Math.max(...dist)).toBeLessThanOrEqual(0.5 + 1e-9);
        const early = Math.max(...dist.slice(0, 10));
        const late = Math.max(...dist.slice(-15, -10));
        expect(late).toBeLessThan(early);
        frames.filter(({ t }) => t >= 0.5).forEach(({ p }) => expect(p.equals(start)).toBe(true));
        expect(camera.isShaking()).toBe(false);
    });

    test("S5 displacement is along the camera's own right and up axes", () => {
        camera.lookAt({ x: 100, y: 2, z: 3 });
        const forward = camera.getBody().getWorldDirection(new Vector3());
        camera.shake(1, 1);
        run(camera, 1, 60).forEach(({ p }) => {
            expect(Math.abs(p.clone().sub(start).dot(forward))).toBeLessThan(1e-9);
        });
    });

    test("S5 the camera is on its path after every drawn frame", () => {
        camera.shake(1, 1);
        for (let i = 0; i < 30; i++) {
            frame(1 / 60, camera);
            expect(camera.getBody().position.equals(start)).toBe(true);
        }
    });

    test("S5 a stronger shake replaces the current one, a weaker one is ignored", () => {
        camera.shake(1, 1);
        const state = camera.shakeState;
        camera.shake(0.5, 5);
        expect(camera.shakeState).toBe(state);

        camera.shake(2, 0.3);
        expect(camera.shakeState).not.toBe(state);
        expect(camera.shakeState.strength).toBe(2);
    });

    test("S5 a shake weaker than what remains is ignored when less than the remainder, and replaces once the remainder has faded", () => {
        camera.shake(1, 1);
        frame(0.1, camera);
        camera.shake(0.8, 1);
        expect(camera.shakeState.strength).toBe(1);
        frame(0.7, camera);
        camera.shake(0.5, 1);
        expect(camera.shakeState.strength).toBe(0.5);
    });

    test("S5 shakes with no follow target and while following", () => {
        const target = new Entity({ name: "t" });
        const body = new Object3D();
        body.position.set(0, 0, 0);
        target.setBody({ body });
        Scene.add(body, target);
        camera.setFollow({ offset: { x: 0, y: 3, z: 10 } });
        camera.setFollowTarget(target);

        frame(1 / 60, camera);
        const path = camera.getBody().position.clone();
        camera.shake(0.5, 0.5);
        const seen = [];
        for (let i = 0; i < 10; i++) seen.push(frame(1 / 60, camera));
        expect(seen.some(p => p.distanceTo(path) > 0.001)).toBe(true);
        expect(camera.getBody().position.distanceTo(path)).toBeLessThan(0.01);
    });

    test("S5 shakes when controls drive the camera", () => {
        jest.spyOn(Controls, "isDrivingCamera").mockReturnValue(true);
        camera.shake(0.5, 0.5);
        const seen = run(camera, 0.2, 60).map(f => f.p);
        expect(seen.some(p => p.distanceTo(start) > 0.001)).toBe(true);
        expect(camera.getBody().position.equals(start)).toBe(true);
    });

    test("S5 a paused level (dt 0) holds the shake and it finishes after resuming", () => {
        camera.shake(0.5, 0.5);
        frame(0.1, camera);
        const elapsed = camera.shakeState.elapsed;
        for (let i = 0; i < 20; i++) frame(0, camera);
        expect(camera.shakeState.elapsed).toBe(elapsed);

        run(camera, 0.5, 60);
        expect(camera.isShaking()).toBe(false);
    });

    test("S5 displacement depends on elapsed time, not frame count", () => {
        const sample = fps => {
            camera.shakeState = null;
            camera.shake(0.5, 1);
            const steps = fps / 4;
            let p;
            for (let i = 0; i < steps; i++) p = frame(1 / fps, camera);
            return p;
        };
        const a = sample(32);
        const b = sample(128);
        expect(a.distanceTo(b)).toBeLessThan(1e-9);
        expect(a.distanceTo(start)).toBeGreaterThan(0.001);
    });

    test("S5 prefers-reduced-motion: reduce makes shake do nothing", () => {
        global.window.matchMedia = jest.fn(() => ({ matches: true }));
        camera.shake(0.5, 0.5);
        expect(camera.isShaking()).toBe(false);
        expect(global.window.matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");

        global.window.matchMedia = jest.fn(() => ({ matches: false }));
        camera.shake(0.5, 0.5);
        expect(camera.isShaking()).toBe(true);
    });

    test("S5 a missing matchMedia does not throw", () => {
        expect(global.window.matchMedia).toBeUndefined();
        expect(() => camera.shake(0.5, 0.5)).not.toThrow();
        expect(camera.isShaking()).toBe(true);
    });

    test.each([
        [0, 1],
        [-1, 1],
        [1, 0],
        [1, -1],
        [NaN, 1],
        [1, NaN],
        [Infinity, 1],
        [1, Infinity],
        ["1", 1],
        [undefined, undefined],
    ])("S5 shake(%p, %p) is ignored", (strength, seconds) => {
        camera.shake(strength, seconds);
        expect(camera.isShaking()).toBe(false);
    });
});
