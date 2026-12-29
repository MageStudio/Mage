import { PerspectiveCamera, Scene as THREEScene } from "three";

jest.mock("../../physics", () => ({
    __esModule: true,
    default: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
    PHYSICS_CONSTANTS: { COLLIDER_TYPES: {} },
}));
jest.mock("../../images/Images", () => ({ __esModule: true, default: {} }));

import Scene from "../../core/Scene";
import Controls from "../Controls";
import { AVAILABLE_CONTROLS, CONTROLS } from "../constants";

// Counts the listeners that are still attached.
const makeEventTarget = (extra = {}) => {
    const entries = [];
    return {
        addEventListener: (type, fn) => entries.push([type, fn]),
        removeEventListener: (type, fn) => {
            const index = entries.findIndex(([t, f]) => t === type && f === fn);
            if (index !== -1) entries.splice(index, 1);
        },
        count: () => entries.length,
        ...extra,
    };
};

const SETUPS = [
    ["ORBIT", () => Controls.setOrbitControls()],
    ["TRANSFORM", () => Controls.setTransformControls()],
    ["FPS", () => Controls.setFirstPersonControls({ position: { x: 0, y: 0, z: 0 } })],
    ["FLY", () => Controls.setFlyControls()],
    ["TPS", () => Controls.setThirdPersonControls({ target: { getPosition: () => ({ y: 0 }) } })],
];

describe("Controls.dispose", () => {
    let dom;

    beforeEach(() => {
        global.window = makeEventTarget();
        global.document = makeEventTarget({ exitPointerLock: jest.fn() });
        dom = makeEventTarget({ setAttribute: jest.fn(), clientHeight: 100, clientWidth: 100 });
        Scene.scene = new THREEScene();
        Scene.gizmoScene = new THREEScene();
        const body = new PerspectiveCamera();
        jest.spyOn(Scene, "getCamera").mockReturnValue({ setPosition: jest.fn() });
        jest.spyOn(Scene, "getCameraBody").mockReturnValue(body);
        jest.spyOn(Scene, "getDOMElement").mockReturnValue(dom);
    });

    afterEach(() => {
        Controls.controls = {};
        jest.restoreAllMocks();
    });

    test("AVAILABLE_CONTROLS holds the keys of the controls map", () => {
        expect(AVAILABLE_CONTROLS).toEqual(Object.values(CONTROLS));
    });

    test.each(SETUPS)("disposes and removes %s, also after Scene.dispose", async (name, setup) => {
        await setup();
        const control = Controls.getControl(CONTROLS[name]);
        const dispose = jest.spyOn(control, "dispose");
        expect(dom.count() + window.count() + document.count()).toBeGreaterThan(0);

        // What Scene.dispose leaves behind.
        Scene.gizmoScene.clear();
        Controls.dispose();

        expect(dispose).toHaveBeenCalledTimes(1);
        expect(Controls.getControl(CONTROLS[name])).toBeUndefined();
        expect(dom.count() + window.count() + document.count()).toBe(0);
        expect(() => Controls.dispose()).not.toThrow();
    });

    test("a control that throws is still removed and does not stop the others", () => {
        const error = jest.spyOn(console, "error").mockImplementation(() => {});
        const other = { dispose: jest.fn() };
        Controls.controls = {
            [CONTROLS.FPS]: {
                dispose: () => {
                    throw new Error("document.exitPointerLock is not a function");
                },
            },
            [CONTROLS.TPS]: other,
        };

        expect(() => Controls.dispose()).not.toThrow();

        expect(other.dispose).toHaveBeenCalledTimes(1);
        expect(Controls.controls).toEqual({});
        expect(error).toHaveBeenCalledTimes(1);
    });
});
