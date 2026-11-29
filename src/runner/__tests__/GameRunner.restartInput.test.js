import { GameRunner } from "../GameRunner";
import Input from "../../core/input/Input";
import { installWindowStub } from "../../core/input/__tests__/helpers";

jest.mock("hotkeys-js", () => {
    const fn = jest.fn();
    fn.unbind = jest.fn();
    return fn;
});
jest.mock("../../physics", () => ({
    __esModule: true,
    PHYSICS_STATES: { READY: "ready" },
    default: { waitForState: () => Promise.resolve(), pause: jest.fn(), resume: jest.fn() },
}));
jest.mock("../../core/Importer", () => ({
    Importer: { importLevelSnapshot: jest.fn(() => Promise.resolve()), parseLevelData: jest.fn() },
}));
jest.mock("../../core/Scene", () => ({
    getDOMElement: jest.fn(() => ({ addEventListener: jest.fn(), removeEventListener: jest.fn() })),
    getCameraBody: jest.fn(() => new (jest.requireActual("three").PerspectiveCamera)()),
    getChildren: jest.fn(() => []),
}));
jest.mock("../../core/config", () => ({
    __esModule: true,
    default: {
        getLevelData: jest.fn(() => ({})),
        container: jest.fn(() => ({ getBoundingClientRect: () => ({ left: 0, top: 0 }) })),
        screen: jest.fn(() => ({ w: 100, h: 100 })),
    },
}));
jest.mock("../../core/Assets", () => ({ __esModule: true, default: { load: jest.fn() } }));
jest.mock("../../audio/Audio", () => ({
    __esModule: true,
    default: { hasContext: jest.fn(() => false), context: null },
}));
jest.mock("../../core/universe", () => ({
    __esModule: true,
    default: { onPause: jest.fn(), onResume: jest.fn(), find: jest.fn() },
}));
jest.mock("../../lib/features", () => ({
    __esModule: true,
    default: { isFeatureSupported: jest.fn(() => true) },
    FEATURES: { GAMEPADAPI: "gamepadapi" },
}));
jest.mock("../../lib/easing", () => ({
    pauseAllTweens: jest.fn(),
    resumeAllTweens: jest.fn(),
    clearAllTweens: jest.fn(),
}));
jest.mock("../../ui", () => ({
    requestLoadingScreen: jest.fn(),
    removeLoadingScreen: jest.fn(),
}));
jest.mock("../../core/Level", () => ({ __esModule: true, default: class {} }));

let keyboardSeenInOnStart;

// Like the real Level: dispose() disables Input.
class TestLevel {
    constructor(cfg) {
        this.cfg = cfg;
        this.__setPaused = jest.fn();
    }
    onStart() {
        keyboardSeenInOnStart = Input.keyboard;
    }
    dispose() {
        Input.disable();
    }
    prepareScene() {}
    init() {
        return Promise.resolve();
    }
    getPath() {
        return this.cfg.path;
    }
}

describe("GameRunner.restart and Input", () => {
    let runner;

    beforeEach(async () => {
        installWindowStub();
        global.document = { addEventListener: jest.fn(), removeEventListener: jest.fn() };
        keyboardSeenInOnStart = undefined;
        Input.disable();
        Input.enable();
        runner = new GameRunner();
        runner.register("/a", TestLevel);
        await runner.start("/a");
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
        Input.disable();
    });

    const flush = async () => {
        jest.runOnlyPendingTimers();
        for (let i = 0; i < 10; i++) await Promise.resolve();
    };

    it("leaves Input.keyboard defined after a restart, before the new level starts", async () => {
        const p = runner.restart();
        await flush();
        await p;

        expect(Input.isEnabled()).toBe(true);
        expect(keyboardSeenInOnStart).toBeDefined();
        expect(Input.keyboard).toBe(keyboardSeenInOnStart);
        expect(Input.mouse).toBeDefined();
        expect(Input.gamepad).toBeDefined();
        expect(() => Input.keyboard.onKeyPress).not.toThrow();
    });

    it("does not enable Input on restart when it was not enabled", async () => {
        Input.disable();
        const p = runner.restart();
        await flush();
        await p;

        expect(Input.isEnabled()).toBe(false);
    });

    it("does not enable Input twice on a first start", async () => {
        Input.disable();
        const enable = jest.spyOn(Input, "enable");
        const other = new GameRunner();
        other.register("/b", TestLevel);
        await other.start("/b");

        expect(enable).not.toHaveBeenCalled();
        enable.mockRestore();
    });
});
