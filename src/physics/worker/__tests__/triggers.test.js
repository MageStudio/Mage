/* global __dirname */
import { COLLIDER_TYPES } from "../../constants";
import { PHYSICS_EVENTS } from "../../messages";
import { installFakeAmmo, makeDynamicsWorld } from "./fakeAmmo";

jest.mock("../lib/dispatcher", () => ({
    __esModule: true,
    default: {
        sendBodyUpdate: jest.fn(),
        sendElementDisposed: jest.fn(),
        sendDispatchEvent: jest.fn(),
    },
}));

let world;
let dispatcher;
let elements;
let triggers;
let vehicles;
let Ammo;
// What the fake contactTest reports: [{ uuid, index, distance, triggerFirst }]
let contacts;

const Q = { x: 0, y: 0, z: 0, w: 1 };
const P = { x: 1, y: 2, z: 3 };
const ENTER = PHYSICS_EVENTS.ELEMENT.TRIGGER.ENTER;
const LEAVE = PHYSICS_EVENTS.ELEMENT.TRIGGER.LEAVE;

beforeAll(() => {
    global.self = global;
    world = require("../world").default;
    dispatcher = require("../lib/dispatcher").default;
    elements = require("../elements");
    triggers = require("../triggers");
    vehicles = require("../vehicles");
});

beforeEach(() => {
    jest.clearAllMocks();
    triggers.terminateTriggers();
    Ammo = installFakeAmmo();
    contacts = [];
    world.elements = {};
    world.dynamicsWorld = makeDynamicsWorld(Ammo.log);
    world.dynamicsWorld.addRigidBody = jest.fn();
    world.dynamicsWorld.contactTest = jest.fn((object, callback) => {
        contacts.forEach(({ uuid, index = 0, distance = -0.1, triggerFirst = true }) => {
            const element = world.getElement(uuid);
            if (!element) return;
            const body = element.type === "VEHICLE" ? element.chassis : element.body;
            const wrapper = o => ({ getCollisionObject: () => o });
            const point = { getDistance: () => distance };
            const args = triggerFirst
                ? [point, wrapper(object), 0, 0, wrapper(body), 0, index]
                : [point, wrapper(body), 0, index, wrapper(object), 0, 0];
            callback.addSingleResult(...args);
        });
    });
});

const events = name =>
    dispatcher.sendDispatchEvent.mock.calls
        .filter(([, eventName]) => eventName === name)
        .map(([uuid, , data]) => `${uuid}:${data.otherUuid}`);

const box = (uuid, extra = {}) =>
    elements.addBox({ uuid, width: 1, height: 1, length: 1, position: P, quaternion: Q, ...extra });

const shape = (extra = {}) => ({
    childUuid: "t",
    colliderType: COLLIDER_TYPES.BOX,
    width: 4,
    height: 4,
    length: 4,
    ...extra,
});

const trigger = (extra = {}) =>
    triggers.addTrigger({
        uuid: "t",
        position: P,
        quaternion: Q,
        shapes: [shape()],
        ignore: [],
        ...extra,
    });

const tick = (n = 1) => {
    for (let i = 0; i < n; i++) world.calculateTriggers();
};

describe("messages", () => {
    test("handled in the worker index", () => {
        const src = require("fs").readFileSync(
            require("path").resolve(__dirname, "../index.ts"),
            "utf8",
        );
        expect(src).toContain("PHYSICS_EVENTS.ADD.TRIGGER");
        expect(src).toContain("PHYSICS_EVENTS.ELEMENT.SET.TRIGGER_TRANSFORM");
    });
});

describe("S8 no trigger, no contact test", () => {
    test("S8 calculateTriggers runs no contact test while there is no trigger", () => {
        box("a", { mass: 1 });
        tick(3);
        expect(world.dynamicsWorld.contactTest).not.toHaveBeenCalled();
    });

    test("S8 a trigger is not added to the dynamics world", () => {
        trigger();
        expect(world.dynamicsWorld.addRigidBody).not.toHaveBeenCalled();
        expect(world.getElement("t")).toBeUndefined();
    });
});

describe("enter and leave", () => {
    test("S2 staying inside gives one enter and no leave, leaving gives one leave", () => {
        box("a", { mass: 1 });
        trigger();
        contacts = [{ uuid: "a" }];
        tick(120);
        expect(events(ENTER)).toEqual(["t:a"]);
        expect(events(LEAVE)).toEqual([]);

        contacts = [];
        tick(5);
        expect(events(LEAVE)).toEqual(["t:a"]);
        expect(events(ENTER)).toEqual(["t:a"]);
    });

    test("a visitor already inside when the trigger is added gives an enter", () => {
        box("a", { mass: 1 });
        contacts = [{ uuid: "a" }];
        trigger();
        tick();
        expect(events(ENTER)).toEqual(["t:a"]);
    });

    test("S5 moving the trigger onto a standing player gives one enter", () => {
        elements.addBox({
            uuid: "p",
            width: 1,
            height: 1,
            length: 1,
            position: P,
            quaternion: Q,
            mass: 80,
        });
        world.getElement("p").type = "PLAYER";
        trigger();
        tick(3);
        expect(events(ENTER)).toEqual([]);

        triggers.setTriggerTransform({ uuid: "t", position: { x: 9, y: 9, z: 9 }, quaternion: Q });
        contacts = [{ uuid: "p" }];
        tick(5);
        expect(events(ENTER)).toEqual(["t:p"]);
    });

    test("the trigger can be on either side of the contact", () => {
        box("a", { mass: 1 });
        trigger();
        contacts = [{ uuid: "a", triggerFirst: false }];
        tick();
        expect(events(ENTER)).toEqual(["t:a"]);
    });

    test("only contacts with distance <= 0 count", () => {
        box("a", { mass: 1 });
        trigger();
        contacts = [{ uuid: "a", distance: 0.2 }];
        tick();
        expect(events(ENTER)).toEqual([]);
    });

    test("MODEL_SHAPE and SPHERE shapes can be triggers", () => {
        const points = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
        triggers.addTrigger({
            uuid: "m",
            position: P,
            quaternion: Q,
            shapes: [{ childUuid: "m", colliderType: COLLIDER_TYPES.MODEL_SHAPE, points }],
        });
        triggers.addTrigger({
            uuid: "s",
            position: P,
            quaternion: Q,
            shapes: [{ childUuid: "s", colliderType: COLLIDER_TYPES.SPHERE, radius: 3 }],
        });
        expect(Ammo.liveTypes().filter(t => t === "btConvexHullShape")).toHaveLength(1);
        expect(Ammo.liveTypes().filter(t => t === "btSphereShape")).toHaveLength(1);
    });
});

describe("who counts as a visitor", () => {
    test("dynamic, kinematic, player, vehicle count", () => {
        box("dyn", { mass: 1 });
        box("kin", { kinematic: true });
        box("player", { mass: 1 });
        world.getElement("player").type = "PLAYER";
        vehicles.addVehicle({ uuid: "car", position: P, quaternion: Q, wheels: [] });
        trigger();
        contacts = [{ uuid: "dyn" }, { uuid: "kin" }, { uuid: "player" }, { uuid: "car" }];
        tick();
        expect(events(ENTER).sort()).toEqual(["t:car", "t:dyn", "t:kin", "t:player"]);
    });

    test("a static body that never moved doesn't count", () => {
        box("wall");
        trigger();
        contacts = [{ uuid: "wall" }];
        tick();
        expect(events(ENTER)).toEqual([]);
    });

    test.each([
        ["SET.POSITION", () => elements.setPosition({ uuid: "wall", position: P })],
        ["SET.QUATERNION", () => elements.setQuaternion({ uuid: "wall", quaternion: Q })],
        ["RESET", () => elements.resetElement({ uuid: "wall", position: P, quaternion: Q })],
    ])("a mass-0 body moved by %s counts", (_name, move) => {
        box("wall");
        trigger();
        move();
        contacts = [{ uuid: "wall" }];
        tick();
        expect(events(ENTER)).toEqual(["t:wall"]);
    });

    test("another trigger doesn't count (it isn't in the world)", () => {
        trigger();
        triggers.addTrigger({ uuid: "t2", position: P, quaternion: Q, shapes: [shape()] });
        tick();
        expect(events(ENTER)).toEqual([]);
    });

    test("uuids in the ignore list never count", () => {
        box("a", { mass: 1 });
        box("b", { mass: 1 });
        trigger({ ignore: ["a"] });
        contacts = [{ uuid: "a" }, { uuid: "b" }];
        tick();
        expect(events(ENTER)).toEqual(["t:b"]);
    });
});

describe("compound visitors", () => {
    const compoundShapes = [
        { childUuid: "c", colliderType: COLLIDER_TYPES.BOX },
        { childUuid: "c1", colliderType: COLLIDER_TYPES.BOX },
        { childUuid: "c2", colliderType: COLLIDER_TYPES.BOX },
    ];
    const addCompound = extra =>
        elements.addCompound({
            uuid: "c",
            position: P,
            quaternion: Q,
            shapes: compoundShapes,
            ...extra,
        });

    test("a static compound whose child was moved reports that child, only when it overlaps", () => {
        addCompound();
        trigger();
        elements.setChildTransform({
            uuid: "c",
            children: [{ uuid: "c1", localPosition: P, localQuaternion: Q }],
        });

        contacts = [{ uuid: "c", index: 2 }];
        tick();
        expect(events(ENTER)).toEqual([]);

        contacts = [{ uuid: "c", index: 1 }];
        tick();
        expect(events(ENTER)).toEqual(["t:c1"]);
    });

    test("unmoved children of a static compound never count", () => {
        addCompound();
        trigger();
        contacts = [
            { uuid: "c", index: 0 },
            { uuid: "c", index: 1 },
        ];
        tick();
        expect(events(ENTER)).toEqual([]);
    });

    test("a compound whose root moves reports the root once, whatever overlaps", () => {
        addCompound();
        trigger();
        elements.setPosition({ uuid: "c", position: P });
        contacts = [
            { uuid: "c", index: 0 },
            { uuid: "c", index: 1 },
            { uuid: "c", index: 2 },
        ];
        tick(2);
        expect(events(ENTER)).toEqual(["t:c"]);
    });
});

describe("dispose reasons", () => {
    const inside = () => {
        box("a", { mass: 1 });
        trigger();
        contacts = [{ uuid: "a" }];
        tick();
        dispatcher.sendDispatchEvent.mockClear();
    };

    test("trigger destroy sends no leave", () => {
        inside();
        world.disposeBody({ uuid: "t" });
        tick(15);
        expect(events(LEAVE)).toEqual([]);
    });

    test("trigger disable sends one leave per visitor inside", () => {
        inside();
        box("b", { mass: 1 });
        contacts = [{ uuid: "a" }, { uuid: "b" }];
        tick();
        world.disposeBody({ uuid: "t", reason: "disable" });
        tick(3);
        expect(events(LEAVE).sort()).toEqual(["t:a", "t:b"]);
    });

    test.each(["destroy", "disable"])(
        "S6 visitor %s sends one leave and later steps are safe",
        reason => {
            inside();
            world.disposeBody({ uuid: "a", reason });
            contacts = [];
            expect(() => tick(5)).not.toThrow();
            expect(events(LEAVE)).toEqual(["t:a"]);
        },
    );

    test("trigger rebuild then re-add: nothing if the overlap holds", () => {
        inside();
        world.disposeBody({ uuid: "t", reason: "rebuild" });
        tick(2);
        trigger();
        tick(3);
        expect(events(LEAVE)).toEqual([]);
        expect(events(ENTER)).toEqual([]);
    });

    test("trigger rebuild then re-add: one leave if it doesn't", () => {
        inside();
        world.disposeBody({ uuid: "t", reason: "rebuild" });
        trigger();
        contacts = [];
        tick(3);
        expect(events(LEAVE)).toEqual(["t:a"]);
    });

    test("trigger rebuild never re-added: leave after the hold runs out", () => {
        inside();
        world.disposeBody({ uuid: "t", reason: "rebuild" });
        tick(triggers.REBUILD_HOLD_TICKS - 1);
        expect(events(LEAVE)).toEqual([]);
        tick(2);
        expect(events(LEAVE)).toEqual(["t:a"]);
    });

    test("trigger rebuild, uuid comes back as a solid body: leaves for old visitors", () => {
        inside();
        world.disposeBody({ uuid: "t", reason: "rebuild" });
        box("t");
        expect(events(LEAVE)).toEqual(["t:a"]);
    });

    test("visitor rebuild then re-add: nothing if the overlap holds", () => {
        inside();
        world.disposeBody({ uuid: "a", reason: "rebuild" });
        tick(2);
        box("a", { mass: 1 });
        tick(3);
        expect(events(LEAVE)).toEqual([]);
        expect(events(ENTER)).toEqual([]);
    });

    test("visitor rebuild then re-add: one leave if it doesn't", () => {
        inside();
        world.disposeBody({ uuid: "a", reason: "rebuild" });
        box("a", { mass: 1 });
        contacts = [];
        tick(3);
        expect(events(LEAVE)).toEqual(["t:a"]);
    });

    test("a moved mass-0 body stays a visitor across a rebuild, not across destroy", () => {
        box("wall");
        trigger();
        elements.setPosition({ uuid: "wall", position: P });
        world.disposeBody({ uuid: "wall", reason: "rebuild" });
        box("wall");
        contacts = [{ uuid: "wall" }];
        tick();
        expect(events(ENTER)).toEqual(["t:wall"]);

        world.disposeBody({ uuid: "wall" });
        box("wall");
        tick();
        expect(events(ENTER)).toEqual(["t:wall"]);
    });

    test("disposing a tracked compound child uuid sends its leave without a warning", () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        elements.addCompound({
            uuid: "c",
            position: P,
            quaternion: Q,
            shapes: [
                { childUuid: "c", colliderType: COLLIDER_TYPES.BOX },
                { childUuid: "c1", colliderType: COLLIDER_TYPES.BOX },
            ],
        });
        trigger();
        elements.setChildTransform({
            uuid: "c",
            children: [{ uuid: "c1", localPosition: P, localQuaternion: Q }],
        });
        contacts = [{ uuid: "c", index: 1 }];
        tick();
        world.disposeBody({ uuid: "c1" });
        expect(events(LEAVE)).toEqual(["t:c1"]);
        expect(warn).not.toHaveBeenCalled();

        world.disposeBody({ uuid: "nobody" });
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});

describe("no collision or update messages for a trigger", () => {
    test("nothing but enter and leave is dispatched for the trigger uuid", () => {
        box("a", { mass: 1 });
        trigger();
        contacts = [{ uuid: "a" }];
        tick();
        expect(dispatcher.sendBodyUpdate.mock.calls.filter(([uuid]) => uuid === "t")).toEqual([]);
        const names = dispatcher.sendDispatchEvent.mock.calls.map(([, name]) => name);
        expect(names).not.toContain(PHYSICS_EVENTS.ELEMENT.COLLISION);
    });
});

describe("Ammo objects", () => {
    test("disposing a trigger frees every Ammo object it created", () => {
        trigger({
            shapes: [
                shape(),
                shape({ childUuid: "t2", colliderType: COLLIDER_TYPES.SPHERE, radius: 1 }),
            ],
        });
        box("a", { mass: 1 });
        contacts = [{ uuid: "a" }];
        tick(2);
        expect(Ammo.liveTypes()).toContain("btGhostObject");

        world.disposeBody({ uuid: "a" });
        world.disposeBody({ uuid: "t" });

        expect(Ammo.liveTypes()).toEqual([]);
        expect(Ammo.doubleDestroyed).toEqual([]);
    });

    test("terminate frees triggers and the callback and sends no leaves", () => {
        box("a", { mass: 1 });
        trigger();
        contacts = [{ uuid: "a" }];
        tick();
        dispatcher.sendDispatchEvent.mockClear();

        triggers.terminateTriggers();

        expect(events(LEAVE)).toEqual([]);
        expect(Ammo.liveTypes()).not.toContain("btGhostObject");
        expect(Ammo.liveTypes()).not.toContain("ConcreteContactResultCallback");
    });
});
