jest.mock("../../physics", () => ({
    __esModule: true,
    default: { addEventListener: jest.fn(), removeEventListener: jest.fn(), dispose: jest.fn() },
    PHYSICS_CONSTANTS: { COLLIDER_TYPES: {} },
}));
jest.mock("../../images/Images", () => ({ __esModule: true, default: {} }));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));
jest.mock("../../audio/Audio", () => ({ __esModule: true, default: { dispose: jest.fn() } }));
jest.mock("../../fx/postprocessing/PostProcessing", () => ({
    __esModule: true,
    default: { dispose: jest.fn() },
}));
jest.mock("../../fx/particles/Particles", () => ({
    __esModule: true,
    default: { dispose: jest.fn() },
}));
jest.mock("../input/Input", () => ({ __esModule: true, default: { disable: jest.fn() } }));

import { Scene as THREEScene } from "three";
import Level from "../Level";
import Scene from "../Scene";
import Controls from "../../controls/Controls";
import { CONTROLS } from "../../controls/constants";
import Camera from "../../entities/camera";

const makeEventTarget = () => ({ addEventListener: jest.fn(), removeEventListener: jest.fn() });

// The other dispose tests mock Controls or Scene; this one runs both for real.
describe("Level.dispose with active controls", () => {
    beforeEach(() => {
        jest.spyOn(console, "error").mockImplementation(() => {});
        global.cancelAnimationFrame = jest.fn();
        global.window = makeEventTarget();
        global.document = { ...makeEventTarget(), exitPointerLock: jest.fn() };
        Scene.scene = new THREEScene();
        Scene.gizmoScene = new THREEScene();
        Scene.renderer = {
            dispose: jest.fn(),
            domElement: { ...makeEventTarget(), id: "canvas", clientHeight: 1, clientWidth: 1 },
        };
        Scene.createCamera(new Camera({ fov: 60, ratio: 1, near: 0.1, far: 1000 }));
    });

    afterEach(() => {
        Controls.controls = {};
        jest.restoreAllMocks();
    });

    test("completes, and leaves no control behind", () => {
        Controls.setOrbitControls();
        Controls.setTransformControls();
        const level = new Level();
        level.onDispose = jest.fn();

        level.dispose();

        expect(level.onDispose).toHaveBeenCalledTimes(1);
        expect(Controls.getControl(CONTROLS.ORBIT)).toBeUndefined();
        expect(Controls.getControl(CONTROLS.TRANSFORM)).toBeUndefined();
        expect(console.error).not.toHaveBeenCalled();
    });
});
