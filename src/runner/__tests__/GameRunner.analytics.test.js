import { requestLoadingScreen } from "../../ui";

jest.mock("../../physics", () => ({
    __esModule: true,
    PHYSICS_STATES: { READY: "ready" },
    default: { waitForState: () => Promise.resolve(), pause: jest.fn(), resume: jest.fn() },
}));
jest.mock("../../core/Importer", () => ({
    Importer: {
        importLevelSnapshot: jest.fn(() => Promise.resolve()),
        parseLevelData: jest.fn(),
    },
}));
jest.mock("../../core/config", () => ({
    __esModule: true,
    default: { getLevelData: jest.fn(() => ({ data: 1 })) },
}));
jest.mock("../../core/Assets", () => ({ __esModule: true, default: { load: jest.fn() } }));
jest.mock("../../audio/Audio", () => ({
    __esModule: true,
    default: { hasContext: jest.fn(() => false), context: null },
}));
jest.mock("../../core/input/Input", () => ({
    __esModule: true,
    default: {
        setPaused: jest.fn(),
        dispatchMissedReleases: jest.fn(),
        isEnabled: jest.fn(() => false),
    },
}));
jest.mock("../../core/universe", () => ({
    __esModule: true,
    default: { onPause: jest.fn(), onResume: jest.fn() },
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

const instances = [];
let failInit = false;

class TestLevel {
    constructor(cfg) {
        this.cfg = cfg;
        this.dispose = jest.fn();
        this.__setPaused = jest.fn();
        this.onStart = jest.fn();
        instances.push(this);
        TestLevel.onCreate(cfg.path);
    }
    prepareScene() {}
    init() {
        return failInit ? Promise.reject(new Error("load failed")) : Promise.resolve();
    }
    getPath() {
        return this.cfg.path;
    }
}
TestLevel.onCreate = () => {};

describe("GameRunner analytics events", () => {
    let runner;
    let analytics;
    let events;
    let now;

    beforeEach(() => {
        jest.clearAllMocks();
        jest.resetModules();
        instances.length = 0;
        failInit = false;
        now = 0;
        jest.spyOn(Date, "now").mockImplementation(() => now);
        ({ GameRunner: GameRunnerClass } = require("../GameRunner"));
        analytics = require("../../analytics").default;
        events = [];
        analytics.setReceiver(e => events.push(e));
        runner = new GameRunnerClass();
        runner.register("/", TestLevel);
        runner.register("/Two", TestLevel);
        runner.register("/Three", TestLevel);
        TestLevel.onCreate = () => {};
    });

    afterEach(() => {
        Date.now.mockRestore();
        jest.useRealTimers();
    });

    let GameRunnerClass;

    const restart = async () => {
        jest.useFakeTimers({ doNotFake: ["Date"] });
        const p = runner.restart();
        jest.runOnlyPendingTimers();
        await p;
        jest.useRealTimers();
    };

    const summary = () => events.map(e => [e.name, e.path, e.properties]);

    it("reports level 1 left once and level 2 restarted twice, in order", async () => {
        await runner.start("/");
        now = 10000;
        await runner.start("/Two");
        now = 15000;
        await restart();
        now = 18000;
        await restart();

        expect(summary()).toEqual([
            ["mage.level_started", "/", {}],
            ["mage.level_left", "/", { next_level: "/Two", seconds: 10 }],
            ["mage.level_started", "/Two", { previous_level: "/" }],
            ["mage.level_restarted", "/Two", { seconds: 5 }],
            ["mage.level_started", "/Two", { previous_level: "/Two" }],
            ["mage.level_restarted", "/Two", { seconds: 3 }],
            ["mage.level_started", "/Two", { previous_level: "/Two" }],
        ]);
    });

    it("does not send level_started for a level that fails to load", async () => {
        failInit = true;
        await expect(runner.start("/")).rejects.toThrow("load failed");
        expect(events).toEqual([]);
    });

    it("does not send level_left for a level that never became ready", async () => {
        failInit = true;
        await runner.start("/").catch(() => {});
        failInit = false;
        await runner.start("/Two");
        expect(summary()).toEqual([["mage.level_started", "/Two", {}]]);
    });

    it("sends nothing for an unknown path", async () => {
        await runner.start("/");
        await expect(runner.start("/nope")).rejects.toBeDefined();
        expect(events.map(e => e.name)).toEqual(["mage.level_started"]);
    });

    it("sends level_left before the new level is created, so its onCreate tracks carry the new path", async () => {
        await runner.start("/");
        TestLevel.onCreate = () => analytics.track("created");
        await runner.start("/Two");
        expect(events.map(e => [e.name, e.path])).toEqual([
            ["mage.level_started", "/"],
            ["mage.level_left", "/"],
            ["created", "/Two"],
            ["mage.level_started", "/Two"],
        ]);
    });

    it("leaves paused time out of the seconds", async () => {
        await runner.start("/");
        now = 2000;
        runner.pause();
        now = 90000;
        runner.resume();
        now = 91000;
        await runner.start("/Two");
        expect(events[1].properties).toEqual({ next_level: "/Two", seconds: 3 });
    });

    it("counts time after a restart that happened while paused", async () => {
        await runner.start("/");
        now = 1000;
        runner.pause();
        now = 50000;
        await restart();
        now = 53000;
        await runner.start("/Two");
        expect(events.at(-2).properties).toEqual({ next_level: "/Two", seconds: 3 });
    });

    it("sends nothing and throws nothing with no receiver", async () => {
        analytics.setReceiver(null);
        await runner.start("/");
        await runner.start("/Two");
        expect(requestLoadingScreen).not.toHaveBeenCalled();
    });
});
