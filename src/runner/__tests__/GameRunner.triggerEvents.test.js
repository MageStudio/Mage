// Trigger events that reach the main thread while the level is still starting are
// held, then delivered in order right after onStart(): that is where scripts add
// their listeners. Physics is the real facade; the worker is a fake.
import { GameRunner } from "../GameRunner";
import Physics from "../../physics";
import { PHYSICS_EVENTS } from "../../physics/messages";

jest.mock("worker:./worker/index", () => ({ __esModule: true, default: class {} }), {
    virtual: true,
});
jest.mock("../../core/Importer", () => ({
    Importer: { importLevelSnapshot: jest.fn(() => Promise.resolve()), parseLevelData: jest.fn() },
}));
jest.mock("../../core/config", () => ({
    __esModule: true,
    default: { getLevelData: jest.fn(() => ({})), physics: () => ({ enabled: true }) },
}));
jest.mock("../../core/Assets", () => ({ __esModule: true, default: { load: jest.fn() } }));
jest.mock("../../audio/Audio", () => ({
    __esModule: true,
    default: { hasContext: jest.fn(() => false), context: null },
}));
jest.mock("../../core/input/Input", () => ({
    __esModule: true,
    default: { setPaused: jest.fn(), dispatchMissedReleases: jest.fn() },
}));
jest.mock("../../core/universe", () => {
    const zone = { dispatchEvent: jest.fn() };
    const store = { zone, visitor: { uuid: "visitor" } };
    return { __esModule: true, default: { getByUUID: uuid => store[uuid] }, __zone: zone };
});
jest.mock("../../lib/easing", () => ({ clearAllTweens: jest.fn() }));
jest.mock("../../ui", () => ({ requestLoadingScreen: jest.fn(), removeLoadingScreen: jest.fn() }));
jest.mock("../../core/Level", () => ({ __esModule: true, default: class {} }));

import { Importer } from "../../core/Importer";
import { __zone as zone } from "../../core/universe";

const enter = uuid => ({
    event: PHYSICS_EVENTS.DISPATCH,
    uuid: "zone",
    eventName: PHYSICS_EVENTS.ELEMENT.TRIGGER.ENTER,
    eventData: { otherUuid: uuid },
});

describe("GameRunner.start with trigger events from the worker", () => {
    test("events that arrive during the import are delivered in order after onStart()", async () => {
        const order = [];
        class TestLevel {
            constructor() {
                this.dispose = jest.fn();
                this.onStart = jest.fn(() => order.push("onStart"));
            }
            getPath() {
                return "/a";
            }
            prepareScene() {}
            init() {
                return Promise.resolve();
            }
        }
        zone.dispatchEvent.mockImplementation(({ data }) => order.push(data.otherUuid));
        Importer.importLevelSnapshot.mockImplementation(() => {
            // the worker reports someone inside the trigger while the level is imported
            Physics.handleWorkerMessages({ data: enter("visitor") });
            Physics.handleWorkerMessages({ data: enter("other-one") });
            return Promise.resolve();
        });

        const runner = new GameRunner();
        runner.register("/a", TestLevel);
        await runner.start("/a");

        expect(order).toEqual(["onStart", "visitor", "other-one"]);
        expect(zone.dispatchEvent.mock.calls[0][0]).toMatchObject({
            type: PHYSICS_EVENTS.ELEMENT.TRIGGER.ENTER,
            data: { other: { uuid: "visitor" }, otherUuid: "visitor" },
        });

        // after the start, events are delivered at once
        Physics.handleWorkerMessages({ data: enter("later") });
        expect(order[order.length - 1]).toBe("later");
    });
});

describe("trigger events from the previous level's worker", () => {
    test("an event that arrives while the old worker is terminating is dropped, not held", () => {
        Physics.worker = { postMessage: jest.fn(), terminate: jest.fn() };
        zone.dispatchEvent.mockClear();

        Physics.dispose();
        Physics.holdTriggerEvents();
        // a late ENTER from the old worker, before it reports TERMINATE
        Physics.handleWorkerMessages({ data: enter("visitor") });
        Physics.handleWorkerMessages({ data: { event: PHYSICS_EVENTS.TERMINATE } });
        Physics.releaseTriggerEvents();

        expect(Physics.heldTriggerEvents).toEqual([]);
        expect(zone.dispatchEvent).not.toHaveBeenCalled();

        // the new worker's events are delivered again
        Physics.handleWorkerMessages({ data: enter("visitor") });
        expect(zone.dispatchEvent).toHaveBeenCalledTimes(1);
    });
});
