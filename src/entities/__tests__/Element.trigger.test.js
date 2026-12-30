// Trigger areas on elements: the `trigger` physics option, how a trigger is built and
// sent to the worker, how it follows its element, and the events it dispatches.
// Real Elements and the real Physics facade are used; only the worker is a recorder.
jest.mock("three", () => jest.requireActual("three"));
jest.mock("worker:./worker/index", () => ({ __esModule: true, default: class {} }), {
    virtual: true,
});
jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({
        start: jest.fn(),
        stop: jest.fn(),
        send: jest.fn(),
        onTransition: jest.fn(),
    })),
}));
jest.mock("../../lib/easing", () => ({
    tweenTo: jest.fn(() => Promise.resolve()),
    startTween: jest.fn(() => ({ promise: Promise.resolve(), stop: jest.fn() })),
}));
import * as THREE from "three";
import Element from "../Element";
import Physics from "../../physics";
import Scene from "../../core/Scene";
import Config from "../../core/config";
import Universe from "../../core/universe";
import { PHYSICS_EVENTS } from "../../physics/messages";

const { ADD, ELEMENT } = PHYSICS_EVENTS;

const makeElement = (name, { size = 2, position } = {}) => {
    const body = new THREE.Mesh(new THREE.BoxGeometry(size, size, size));
    const element = new Element({ body, name });
    Scene.add(body, element);
    if (position) body.position.set(position.x, position.y, position.z);
    return element;
};

const sent = () => Physics.worker.postMessage.mock.calls.map(([message]) => message);
const sentOf = event => sent().filter(message => message.event === event);

const attach = (parent, child) => {
    parent.getBody().add(child.getBody());
    child.parent = parent;
    parent.children.push(child);
};

// Run the debounced rebuilds.
const flush = () => jest.runAllTimers();

beforeEach(() => {
    jest.useFakeTimers();
    Config.setConfig({ physics: { enabled: true } });
    Scene.createScene("trigger-test");
    Physics.elements = [];
    Physics.pendingRefreshRoots = new Map();
    Physics.refreshTimer = null;
    Physics.triggerSent = new Map();
    Physics.movedMembers = new Map();
    Physics.triggerEventsHeld = false;
    Physics.heldTriggerEvents = [];
    Physics.state = "READY";
    Physics.worker = { postMessage: jest.fn() };
});

afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
});

describe("Element.isTrigger", () => {
    it.each([["BOX"], ["SPHERE"], ["MODEL_SHAPE"], [undefined]])(
        "is true with physics enabled, trigger on and collider type %s",
        colliderType => {
            const element = makeElement("zone");
            element.enablePhysics({ trigger: true, colliderType, deferPhysics: true });

            expect(element.isTrigger()).toBe(true);
        },
    );

    it.each([["PLAYER"], ["VEHICLE"], ["NONE"]])(
        "is false with collider type %s, and the element is built as without the option",
        colliderType => {
            const element = makeElement("zone");
            element.enablePhysics({ trigger: true, colliderType, deferPhysics: true });

            expect(element.isTrigger()).toBe(false);
        },
    );

    it("is false when physics is not enabled, or trigger is off or missing", () => {
        const element = makeElement("zone");
        element.setPhysicsOptions({ trigger: true });
        expect(element.isTrigger()).toBe(false);

        element.enablePhysics({ trigger: false, deferPhysics: true });
        expect(element.isTrigger()).toBe(false);

        element.enablePhysics({ deferPhysics: true });
        expect(element.isTrigger()).toBe(false);
    });

    it("PLAYER with trigger still goes to the worker as a player body", () => {
        const element = makeElement("hero");
        element.enablePhysics({ trigger: true, colliderType: "PLAYER" });

        expect(sentOf(ADD.TRIGGER)).toHaveLength(0);
        expect(sentOf(ADD.PLAYER)).toHaveLength(1);
    });
});

describe("a trigger element", () => {
    it("is sent as ADD.TRIGGER and never as a solid body, ignoring mass, kinematic and collisionEvents", () => {
        const zone = makeElement("zone", { position: { x: 1, y: 2, z: 3 } });
        zone.enablePhysics({ trigger: true, mass: 5, kinematic: true, collisionEvents: true });

        const events = sent().map(message => message.event);
        expect(events).toEqual([ADD.TRIGGER]);

        const [message] = sent();
        expect(message.uuid).toBe(zone.uuid());
        expect(message.position).toEqual({ x: 1, y: 2, z: 3 });
        expect(message.shapes).toHaveLength(1);
        expect(message.shapes[0].colliderType).toBe("BOX");
        expect(message).not.toHaveProperty("mass");
        expect(message).not.toHaveProperty("kinematic");
        expect(message.ignore).toEqual([]);

        expect(zone.getPhysicsOptions()).toMatchObject({
            trigger: true,
            mass: 5,
            kinematic: true,
            collisionEvents: true,
        });
    });

    it("round-trips trigger through toJSON", () => {
        const zone = makeElement("zone");
        zone.enablePhysics({ trigger: true, mass: 5, deferPhysics: true });

        const { options } = zone.toJSON().physics;
        expect(options).toMatchObject({ trigger: true, mass: 5 });
    });

    it("sends nothing for position, rotation, velocity, impulse, reset and state calls", () => {
        const zone = makeElement("zone");
        zone.enablePhysics({ trigger: true });
        Physics.worker.postMessage.mockClear();

        zone.setPosition({ x: 5, y: 0, z: 0 });
        zone.setRotation({ x: 0, y: 1, z: 0 });
        zone.setQuaternion({ x: 0, y: 0, z: 0, w: 1 });
        zone.setLinearVelocity({ x: 1, y: 0, z: 0 });
        Physics.applyImpulse(zone, { x: 1, y: 0, z: 0 });
        Physics.resetElement(zone, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
        Physics.updateBodyState(zone, { jump: true });

        expect(sent()).toEqual([]);
    });

    it("a solid element still sends its position changes", () => {
        const wall = makeElement("wall");
        wall.enablePhysics({});
        Physics.worker.postMessage.mockClear();

        wall.setPosition({ x: 5, y: 0, z: 0 });

        expect(sentOf(ELEMENT.SET.POSITION)).toHaveLength(1);
    });
});

describe("a trigger under a physics-enabled parent", () => {
    const build = () => {
        const parent = makeElement("parent", { size: 2 });
        const zone = makeElement("zone", { size: 10 });
        attach(parent, zone);
        parent.enablePhysics({ deferPhysics: true });
        zone.enablePhysics({ trigger: true, deferPhysics: true });
        return { parent, zone };
    };

    it("gets its own trigger shape; the parent's solid shape has no leaf for it or its size", () => {
        const { parent, zone } = build();

        Physics.realizeSubtree(parent);
        Physics.realizeSubtree(zone);

        const [compound] = sentOf(ADD.COMPOUND);
        expect(compound.uuid).toBe(parent.uuid());
        expect(compound.shapes.map(shape => shape.childUuid)).toEqual([parent.uuid()]);
        expect(compound.shapes[0].width).toBeCloseTo(2);

        const [trigger] = sentOf(ADD.TRIGGER);
        expect(trigger.uuid).toBe(zone.uuid());
        expect(trigger.shapes[0].width).toBeCloseTo(10);
        expect(trigger.ignore).toEqual([parent.uuid()]);
    });

    it("does not inflate a PLAYER parent", () => {
        const { parent, zone } = build();
        parent.setPhysicsOptions({ colliderType: "PLAYER" });

        Physics.realizeSubtree(parent);
        Physics.realizeSubtree(zone);

        const [player] = sentOf(ADD.PLAYER);
        expect(player.width).toBeCloseTo(2);
        expect(player.height).toBeCloseTo(2);
    });

    it("does not inflate a SPHERE parent", () => {
        const { parent, zone } = build();
        parent.setPhysicsOptions({ colliderType: "SPHERE" });

        Physics.realizeSubtree(parent);
        Physics.realizeSubtree(zone);

        const [compound] = sentOf(ADD.COMPOUND);
        expect(compound.shapes).toHaveLength(1);
        expect(compound.shapes[0].radius).toBeCloseTo(1);
    });

    it("does not inflate a lone sphere sent through Physics.add", () => {
        const { parent } = build();
        parent.setPhysicsOptions({ colliderType: "SPHERE" });

        Physics.add(parent, { colliderType: "SPHERE" });

        const [sphere] = sentOf(ADD.SPHERE);
        expect(sphere.radius).toBeCloseTo(1);
    });

    it("a solid element under the trigger becomes its own body when no solid ancestor exists", () => {
        const zone = makeElement("zone", { size: 10 });
        const inner = makeElement("inner", { size: 1 });
        attach(zone, inner);
        zone.enablePhysics({ trigger: true, deferPhysics: true });
        inner.enablePhysics({ deferPhysics: true });

        Physics.realizeSubtree(zone);
        Physics.realizeSubtree(inner);

        const [compound] = sentOf(ADD.COMPOUND);
        expect(compound.uuid).toBe(inner.uuid());
        expect(Physics.collectPhysicsSubtree(zone).map(el => el.uuid())).toEqual([inner.uuid()]);
        expect(Physics.topmostPhysicsRoot(inner)).toBe(inner);
        // the trigger measures without the solid child's geometry
        const [trigger] = sentOf(ADD.TRIGGER);
        expect(trigger.shapes[0].width).toBeCloseTo(10);
    });

    it("a solid element under a trigger joins the nearest solid ancestor's body", () => {
        const root = makeElement("root", { size: 2 });
        const zone = makeElement("zone", { size: 4 });
        const inner = makeElement("inner", { size: 1 });
        attach(root, zone);
        attach(zone, inner);
        root.enablePhysics({ deferPhysics: true });
        zone.enablePhysics({ trigger: true, deferPhysics: true });
        inner.enablePhysics({ deferPhysics: true });

        Physics.realizeSubtree(root);

        const [compound] = sentOf(ADD.COMPOUND);
        expect(compound.shapes.map(shape => shape.childUuid).sort()).toEqual(
            [root.uuid(), inner.uuid()].sort(),
        );
        expect(Physics.topmostPhysicsRoot(inner)).toBe(root);
        expect(Physics.topmostPhysicsRoot(zone)).toBe(zone);
    });
});

describe("a trigger follows its element (S5)", () => {
    const realized = (position = { x: 0, y: 0, z: 0 }) => {
        const zone = makeElement("zone", { position });
        zone.enablePhysics({ trigger: true });
        Physics.worker.postMessage.mockClear();
        return zone;
    };

    it("S5: sends TRIGGER_TRANSFORM with world values when it moved, nothing when it did not", () => {
        const zone = realized();

        Physics.handlePhysicsUpdate({ dt: 0.016 });
        expect(sentOf(ELEMENT.SET.TRIGGER_TRANSFORM)).toHaveLength(0);

        zone.setPosition({ x: 4, y: 0, z: 0 });
        Physics.handlePhysicsUpdate({ dt: 0.016 });
        expect(sentOf(ELEMENT.SET.TRIGGER_TRANSFORM)).toEqual([
            {
                event: ELEMENT.SET.TRIGGER_TRANSFORM,
                uuid: zone.uuid(),
                position: { x: 4, y: 0, z: 0 },
                quaternion: { x: 0, y: 0, z: 0, w: 1 },
            },
        ]);

        Physics.handlePhysicsUpdate({ dt: 0.016 });
        expect(sentOf(ELEMENT.SET.TRIGGER_TRANSFORM)).toHaveLength(1);
    });

    it("S5: follows a moved parent with world values", () => {
        const parent = makeElement("parent", { position: { x: 10, y: 0, z: 0 } });
        const zone = makeElement("zone");
        attach(parent, zone);
        zone.getBody().position.set(1, 0, 0);
        zone.enablePhysics({ trigger: true });
        expect(sentOf(ADD.TRIGGER)[0].position).toEqual({ x: 11, y: 0, z: 0 });
        Physics.worker.postMessage.mockClear();

        parent.getBody().position.set(20, 0, 0);
        Physics.handlePhysicsUpdate({ dt: 0.016 });

        expect(sentOf(ELEMENT.SET.TRIGGER_TRANSFORM)[0].position).toEqual({ x: 21, y: 0, z: 0 });
    });

    it("S5: follows a rotation", () => {
        const zone = realized();

        zone.setRotation({ x: 0, y: Math.PI / 2, z: 0 });
        Physics.handlePhysicsUpdate({ dt: 0.016 });

        const [message] = sentOf(ELEMENT.SET.TRIGGER_TRANSFORM);
        expect(message.quaternion.y).toBeCloseTo(Math.SQRT1_2);
    });

    it("rebuilds with the new size, without dispose reasons other than rebuild, when its scale changes", () => {
        const zone = realized();

        zone.setScale({ x: 3, y: 3, z: 3 });
        flush();

        expect(sent().map(m => [m.event, m.reason])).toEqual([
            [ELEMENT.DISPOSE, "rebuild"],
            [ADD.TRIGGER, undefined],
        ]);
        expect(sentOf(ADD.TRIGGER)[0].shapes[0].width).toBeCloseTo(6);
    });

    it("rebuilds when the scale of an ancestor changes", () => {
        const parent = makeElement("parent");
        const zone = makeElement("zone");
        attach(parent, zone);
        zone.enablePhysics({ trigger: true });
        Physics.worker.postMessage.mockClear();

        parent.setScale({ x: 2, y: 2, z: 2 });
        flush();

        expect(sentOf(ADD.TRIGGER)).toHaveLength(1);
        expect(sentOf(ADD.TRIGGER)[0].shapes[0].width).toBeCloseTo(4);
    });

    it("rebuilds when only the world scale changed behind the element's back", () => {
        const zone = realized();

        zone.getBody().scale.set(2, 2, 2);
        Physics.handlePhysicsUpdate({ dt: 0.016 });
        flush();

        expect(sentOf(ADD.TRIGGER)).toHaveLength(1);
        expect(sentOf(ELEMENT.SET.TRIGGER_TRANSFORM)).toHaveLength(0);
    });
});

describe("trigger events", () => {
    const listen = (zone, type) => {
        const handler = jest.fn();
        zone.addEventListener(type, handler);
        return handler;
    };

    it("S4: dispatches enter with the entity that entered, and leave likewise", () => {
        const zone = makeElement("zone");
        const visitor = makeElement("visitor");
        const enter = listen(zone, ELEMENT.TRIGGER.ENTER);
        const leave = listen(zone, ELEMENT.TRIGGER.LEAVE);

        Physics.handleWorkerMessages({
            data: {
                event: PHYSICS_EVENTS.DISPATCH,
                uuid: zone.uuid(),
                eventName: ELEMENT.TRIGGER.ENTER,
                eventData: { otherUuid: visitor.uuid() },
            },
        });
        Physics.handleWorkerMessages({
            data: {
                event: PHYSICS_EVENTS.DISPATCH,
                uuid: zone.uuid(),
                eventName: ELEMENT.TRIGGER.LEAVE,
                eventData: { otherUuid: visitor.uuid() },
            },
        });

        expect(enter).toHaveBeenCalledTimes(1);
        expect(enter.mock.calls[0][0]).toMatchObject({
            type: ELEMENT.TRIGGER.ENTER,
            data: { other: visitor, otherUuid: visitor.uuid() },
        });
        expect(leave.mock.calls[0][0].data.other).toBe(visitor);
    });

    it("S6: leave has other null and otherUuid set when the visitor was destroyed", () => {
        const zone = makeElement("zone");
        const visitor = makeElement("visitor");
        const uuid = visitor.uuid();
        const leave = listen(zone, ELEMENT.TRIGGER.LEAVE);

        visitor.dispose();
        Physics.dispatchTriggerEvent({
            uuid: zone.uuid(),
            eventName: ELEMENT.TRIGGER.LEAVE,
            eventData: { otherUuid: uuid },
        });

        expect(leave.mock.calls[0][0].data).toEqual({ other: null, otherUuid: uuid });
    });

    it("S6: when the visitor's physics was only disabled, other is the entity", () => {
        const zone = makeElement("zone");
        const visitor = makeElement("visitor");
        visitor.enablePhysics({});
        const leave = listen(zone, ELEMENT.TRIGGER.LEAVE);

        visitor.disablePhysics();
        Physics.dispatchTriggerEvent({
            uuid: zone.uuid(),
            eventName: ELEMENT.TRIGGER.LEAVE,
            eventData: { otherUuid: visitor.uuid() },
        });

        expect(leave.mock.calls[0][0].data.other).toBe(visitor);
    });

    it("holds events until released, then delivers them in order", () => {
        const zone = makeElement("zone");
        const first = makeElement("first");
        const second = makeElement("second");
        const seen = [];
        zone.addEventListener(ELEMENT.TRIGGER.ENTER, ({ data }) => seen.push(data.otherUuid));

        Physics.holdTriggerEvents();
        [first, second].forEach(visitor =>
            Physics.handleWorkerMessages({
                data: {
                    event: PHYSICS_EVENTS.DISPATCH,
                    uuid: zone.uuid(),
                    eventName: ELEMENT.TRIGGER.ENTER,
                    eventData: { otherUuid: visitor.uuid() },
                },
            }),
        );
        expect(seen).toEqual([]);

        // a script adds its listener in onStart() ...
        const late = jest.fn();
        zone.addEventListener(ELEMENT.TRIGGER.ENTER, late);
        Physics.releaseTriggerEvents();

        expect(seen).toEqual([first.uuid(), second.uuid()]);
        expect(late).toHaveBeenCalledTimes(2);

        // ... and later events are delivered at once
        Physics.handleWorkerMessages({
            data: {
                event: PHYSICS_EVENTS.DISPATCH,
                uuid: zone.uuid(),
                eventName: ELEMENT.TRIGGER.ENTER,
                eventData: { otherUuid: first.uuid() },
            },
        });
        expect(late).toHaveBeenCalledTimes(3);
    });

    it("Physics.dispose clears held events", () => {
        const zone = makeElement("zone");
        const handler = listen(zone, ELEMENT.TRIGGER.ENTER);
        Physics.holdTriggerEvents();
        Physics.handleDispatchEvent({
            uuid: zone.uuid(),
            eventName: ELEMENT.TRIGGER.ENTER,
            eventData: { otherUuid: "x" },
        });

        Physics.dispose();
        Physics.releaseTriggerEvents();

        expect(handler).not.toHaveBeenCalled();
    });

    it("other events keep their old shape", () => {
        const zone = makeElement("zone");
        const handler = jest.fn();
        zone.addEventListener("custom", handler);

        Physics.holdTriggerEvents();
        Physics.handleDispatchEvent({
            uuid: zone.uuid(),
            eventName: "custom",
            eventData: { a: 1 },
        });

        expect(handler.mock.calls[0][0]).toMatchObject({ type: "custom", data: { a: 1 } });
    });
});

describe("disposing and disabling", () => {
    it("disposing a trigger element sends a destroy dispose, which the worker answers with no leave", () => {
        const zone = makeElement("zone");
        zone.enablePhysics({ trigger: true });
        const uuid = zone.uuid();
        Physics.worker.postMessage.mockClear();

        zone.dispose();

        expect(sent()).toEqual([{ event: ELEMENT.DISPOSE, uuid, reason: "destroy" }]);
        expect(Physics.triggerSent.size).toBe(0);
    });

    it("destroying a compound member that a script moved sends a dispose for it", () => {
        const root = makeElement("root");
        const member = makeElement("member");
        attach(root, member);
        root.enablePhysics({ deferPhysics: true });
        member.enablePhysics({ deferPhysics: true });
        Physics.realizeSubtree(root);
        member.setPosition({ x: 1, y: 0, z: 0 });
        expect(sentOf(ELEMENT.SET.CHILD_TRANSFORM)).toHaveLength(1);
        Physics.worker.postMessage.mockClear();

        member.dispose();

        expect(sent()).toEqual([
            { event: ELEMENT.DISPOSE, uuid: member.uuid(), reason: "destroy" },
        ]);
    });

    it("destroying a compound member that was never moved sends nothing", () => {
        const root = makeElement("root");
        const member = makeElement("member");
        attach(root, member);
        root.enablePhysics({ deferPhysics: true });
        member.enablePhysics({ deferPhysics: true });
        Physics.realizeSubtree(root);
        Physics.worker.postMessage.mockClear();

        member.dispose();

        expect(sent()).toEqual([]);
    });

    it("disablePhysics on a trigger sends a disable dispose and leaves the options alone", () => {
        const zone = makeElement("zone");
        zone.enablePhysics({ trigger: true, mass: 3 });
        Physics.worker.postMessage.mockClear();

        zone.disablePhysics();

        expect(sent()).toEqual([{ event: ELEMENT.DISPOSE, uuid: zone.uuid(), reason: "disable" }]);
        expect(zone.isPhysicsEnabled()).toBe(false);
        expect(zone.isTrigger()).toBe(false);
        expect(zone.getPhysicsOptions()).toMatchObject({ trigger: true, mass: 3 });
        expect(zone.getBody().visible).toBe(true);
        expect(Physics.hasElement(zone)).toBe(false);
    });

    it("enablePhysics works again after disablePhysics", () => {
        const zone = makeElement("zone");
        zone.enablePhysics({ trigger: true });
        zone.disablePhysics();
        Physics.worker.postMessage.mockClear();

        zone.enablePhysics({ trigger: true });

        expect(sentOf(ADD.TRIGGER)).toHaveLength(1);
        expect(zone.isTrigger()).toBe(true);
    });

    it("disablePhysics on an element without physics does nothing", () => {
        const plain = makeElement("plain");

        plain.disablePhysics();

        expect(sent()).toEqual([]);
    });

    it("disabling a solid element sends a disable dispose", () => {
        const wall = makeElement("wall");
        wall.enablePhysics({});
        Physics.worker.postMessage.mockClear();

        wall.disablePhysics();

        expect(sent()).toEqual([{ event: ELEMENT.DISPOSE, uuid: wall.uuid(), reason: "disable" }]);
    });

    it("disabling a compound member rebuilds the rest of the compound", () => {
        const root = makeElement("root");
        const member = makeElement("member");
        const other = makeElement("other");
        attach(root, member);
        attach(root, other);
        [root, member, other].forEach(el => el.enablePhysics({ deferPhysics: true }));
        Physics.realizeSubtree(root);
        Physics.worker.postMessage.mockClear();

        member.disablePhysics();

        expect(sent().map(m => [m.event, m.uuid, m.reason])).toEqual([
            [ELEMENT.DISPOSE, root.uuid(), "rebuild"],
            [ADD.COMPOUND, root.uuid(), undefined],
        ]);
        const [compound] = sentOf(ADD.COMPOUND);
        expect(compound.shapes.map(s => s.childUuid).sort()).toEqual(
            [root.uuid(), other.uuid()].sort(),
        );
    });

    it("disabling a moved compound member also tells the worker it left", () => {
        const root = makeElement("root");
        const member = makeElement("member");
        attach(root, member);
        [root, member].forEach(el => el.enablePhysics({ deferPhysics: true }));
        Physics.realizeSubtree(root);
        member.setPosition({ x: 1, y: 0, z: 0 });
        Physics.worker.postMessage.mockClear();

        member.disablePhysics();

        expect(sent().map(m => [m.event, m.uuid, m.reason])).toEqual([
            [ELEMENT.DISPOSE, member.uuid(), "disable"],
            [ELEMENT.DISPOSE, root.uuid(), "rebuild"],
            [ADD.COMPOUND, root.uuid(), undefined],
        ]);
    });

    it("disabling a compound root gives its physics children their own bodies", () => {
        const root = makeElement("root");
        const childA = makeElement("a");
        const childB = makeElement("b");
        attach(root, childA);
        attach(root, childB);
        [root, childA, childB].forEach(el => el.enablePhysics({ deferPhysics: true }));
        Physics.realizeSubtree(root);
        Physics.worker.postMessage.mockClear();

        root.disablePhysics();

        expect(sentOf(ELEMENT.DISPOSE)).toEqual([
            { event: ELEMENT.DISPOSE, uuid: root.uuid(), reason: "disable" },
        ]);
        expect(
            sentOf(ADD.COMPOUND)
                .map(m => m.uuid)
                .sort(),
        ).toEqual([childA.uuid(), childB.uuid()].sort());
        expect(root.getBody().children).toHaveLength(2);
    });
});

describe("rebuilds use the rebuild reason", () => {
    it("realizeElement on an already realized solid sends rebuild", () => {
        const wall = makeElement("wall");
        wall.enablePhysics({});
        Physics.worker.postMessage.mockClear();

        wall.enablePhysics({ mass: 2 });

        expect(sentOf(ELEMENT.DISPOSE)[0].reason).toBe("rebuild");
    });

    it("reparenting a trigger rebuilds it with a rebuild dispose and a fresh ignore list", () => {
        const solid = makeElement("solid");
        const zone = makeElement("zone");
        solid.enablePhysics({ deferPhysics: true });
        zone.enablePhysics({ trigger: true, deferPhysics: true });
        Physics.realizeSubtree(solid);
        Physics.realizeSubtree(zone);
        Physics.worker.postMessage.mockClear();

        zone.reparent(solid);

        const disposes = sentOf(ELEMENT.DISPOSE);
        expect(disposes.map(m => [m.uuid, m.reason])).toEqual(
            expect.arrayContaining([[zone.uuid(), "rebuild"]]),
        );
        const [trigger] = sentOf(ADD.TRIGGER);
        expect(trigger.uuid).toBe(zone.uuid());
        expect(trigger.ignore).toEqual([solid.uuid()]);
        expect(sentOf(ADD.COMPOUND).every(m => m.shapes.length === 1)).toBe(true);
    });

    it("the Universe lookup finds the element for sync", () => {
        const zone = makeElement("zone");
        expect(Universe.getByUUID(zone.uuid())).toBe(zone);
    });
});

describe("enabling and switching triggers at runtime", () => {
    const lastFor = uuid =>
        sent()
            .filter(m => m.uuid === uuid)
            .pop();

    it("a standalone solid turned into a trigger ends with ADD.TRIGGER and is realized", () => {
        const el = makeElement("el");
        el.enablePhysics({});
        el.enablePhysics({ trigger: true });

        expect(lastFor(el.uuid()).event).toBe(ADD.TRIGGER);
        expect(Physics.hasElement(el)).toBe(true);
    });

    it("enabling a trigger under a realized solid parent rebuilds the parent without it", () => {
        const parent = makeElement("parent", { size: 2 });
        const zone = makeElement("zone", { size: 10 });
        attach(parent, zone);
        parent.enablePhysics({});
        expect(sentOf(ADD.COMPOUND)[0].shapes[0].width).toBeCloseTo(10);
        Physics.worker.postMessage.mockClear();

        zone.enablePhysics({ trigger: true });

        const compound = sentOf(ADD.COMPOUND).pop();
        expect(compound.shapes).toHaveLength(1);
        expect(compound.shapes[0].width).toBeCloseTo(2);
        const trigger = sentOf(ADD.TRIGGER).pop();
        expect(trigger.ignore).toEqual([parent.uuid()]);
        expect(Physics.hasElement(parent)).toBe(true);
    });

    it("enabling the parent after its trigger child rebuilds the trigger with the parent in ignore", () => {
        const parent = makeElement("parent", { size: 2 });
        const zone = makeElement("zone", { size: 10 });
        attach(parent, zone);
        zone.enablePhysics({ trigger: true });
        expect(sentOf(ADD.TRIGGER)[0].ignore).toEqual([]);

        parent.enablePhysics({});

        expect(sentOf(ADD.TRIGGER).pop().ignore).toEqual([parent.uuid()]);
        expect(Physics.hasElement(zone)).toBe(true);
    });

    it("a trigger above a child that becomes solid is rebuilt without the child's geometry", () => {
        const zone = makeElement("zone", { size: 2 });
        const child = makeElement("child", { size: 1 });
        attach(zone, child);
        child.getBody().position.set(10, 0, 0);
        zone.enablePhysics({ trigger: true });
        const before = sentOf(ADD.TRIGGER)[0].shapes[0].width;

        child.enablePhysics({});

        const after = sentOf(ADD.TRIGGER).pop().shapes[0].width;
        expect(before).toBeGreaterThan(10);
        expect(after).toBeCloseTo(2);
    });

    it("Physics.add never sends a trigger as a solid body", () => {
        const zone = makeElement("zone");
        zone.enablePhysics({ trigger: true, deferPhysics: true });

        Physics.add(zone, zone.getPhysicsOptions());

        expect(sent().map(m => m.event)).toEqual([ADD.TRIGGER]);
    });

    it("enablePhysics() with no arguments after a disable gives back the stored options", () => {
        const zone = makeElement("zone");
        zone.enablePhysics({ trigger: true, mass: 4 });
        zone.disablePhysics();
        Physics.worker.postMessage.mockClear();

        zone.enablePhysics();

        expect(zone.isTrigger()).toBe(true);
        expect(zone.getPhysicsOptions()).toMatchObject({ trigger: true, mass: 4 });
        expect(sentOf(ADD.TRIGGER)).toHaveLength(1);
    });

    it("a first enablePhysics() with no arguments still uses the defaults", () => {
        const el = makeElement("el");
        el.setPhysicsOptions({ trigger: true, mass: 4 });

        el.enablePhysics();

        expect(el.isTrigger()).toBe(false);
        expect(el.getPhysicsOptions("mass")).toBeUndefined();
    });

    it("a rotating trigger sends one TRIGGER_TRANSFORM per step and never rebuilds, also under a rotated parent", () => {
        const parent = makeElement("parent");
        parent.getBody().rotation.set(0.4, 1.1, 0.2);
        parent.getBody().scale.set(2, 2, 2);
        const zone = makeElement("zone");
        attach(parent, zone);
        zone.enablePhysics({ trigger: true });
        Physics.worker.postMessage.mockClear();

        for (let i = 1; i <= 50; i++) {
            zone.setRotation({ x: 0.3 * i, y: 0.7 * i, z: 0.2 * i });
            Physics.handlePhysicsUpdate({ dt: 0.016 });
        }
        flush();

        expect(sentOf(ELEMENT.SET.TRIGGER_TRANSFORM)).toHaveLength(50);
        expect(sentOf(ELEMENT.DISPOSE)).toHaveLength(0);
    });
});

describe("held trigger events with a failing listener", () => {
    it("a throwing listener does not drop the events after it", () => {
        const zone = makeElement("zone");
        const seen = [];
        let first = true;
        zone.addEventListener(ELEMENT.TRIGGER.ENTER, ({ data }) => {
            if (first) {
                first = false;
                throw new Error("boom");
            }
            seen.push(data.otherUuid);
        });
        jest.spyOn(console, "error").mockImplementation(() => {});

        Physics.holdTriggerEvents();
        ["a", "b"].forEach(otherUuid =>
            Physics.handleDispatchEvent({
                uuid: zone.uuid(),
                eventName: ELEMENT.TRIGGER.ENTER,
                eventData: { otherUuid },
            }),
        );
        Physics.releaseTriggerEvents();

        expect(seen).toEqual(["b"]);
    });
});

describe("a collider switched off with disablePhysics() stays out of the bodies around it", () => {
    // A 2x2x2 platform with a 2x2x2 door 4 units to its side: the platform alone is 2 wide.
    const platformWithDoor = () => {
        const platform = makeElement("platform");
        const door = makeElement("door", { position: { x: 4, y: 0, z: 0 } });
        attach(platform, door);
        platform.getBody().updateMatrixWorld(true);
        return { platform, door };
    };

    it("a disabled solid child does not grow the root's size", () => {
        const { platform, door } = platformWithDoor();
        [platform, door].forEach(el => el.enablePhysics({ deferPhysics: true }));
        Physics.realizeSubtree(platform);
        Physics.worker.postMessage.mockClear();

        door.disablePhysics();

        const [compound] = sentOf(ADD.COMPOUND);
        expect(compound.shapes).toHaveLength(1);
        expect(compound.shapes[0].width).toBeCloseTo(2);
        expect(compound.shapes[0].localPosition.x).toBeCloseTo(0);
    });

    it("a disabled trigger below a solid root does not grow it at the next rebuild", () => {
        const { platform, door: zone } = platformWithDoor();
        const other = makeElement("other", { position: { x: 0, y: 5, z: 0 } });
        attach(platform, other);
        platform.enablePhysics({ deferPhysics: true });
        zone.enablePhysics({ trigger: true, deferPhysics: true });
        Physics.realizeSubtree(platform);
        Physics.realizeSubtree(zone);
        zone.disablePhysics();
        Physics.worker.postMessage.mockClear();

        // a new collider under the platform rebuilds it
        other.enablePhysics();

        const compound = sentOf(ADD.COMPOUND).pop();
        const rootShape = compound.shapes.find(shape => shape.childUuid === platform.uuid());
        expect(rootShape.width).toBeCloseTo(2);
        expect(rootShape.localPosition.x).toBeCloseTo(0);
    });

    it("a disabled child does not move its parent's leaf when the parent is moved", () => {
        const root = makeElement("root");
        const member = makeElement("member", { position: { x: 0, y: 5, z: 0 } });
        const door = makeElement("door", { position: { x: 4, y: 0, z: 0 } });
        attach(root, member);
        attach(member, door);
        [root, member, door].forEach(el => el.enablePhysics({ deferPhysics: true }));
        Physics.realizeSubtree(root);
        door.disablePhysics();
        Physics.worker.postMessage.mockClear();

        member.setPosition({ x: 1, y: 5, z: 0 });

        const [message] = sentOf(ELEMENT.SET.CHILD_TRANSFORM);
        const leaf = message.children.find(child => child.uuid === member.uuid());
        expect(leaf.localPosition.x).toBeCloseTo(1);
    });

    it("a disabled child does not grow a standalone parent's body", () => {
        const { platform, door } = platformWithDoor();
        door.enablePhysics({ deferPhysics: true });
        door.disablePhysics();
        Physics.worker.postMessage.mockClear();

        Physics.add(platform, { colliderType: "BOX" });

        const [message] = sentOf(ADD.BOX);
        expect(message.width).toBeCloseTo(2);
    });
});

describe("moving or scaling a trigger that has solid colliders below it", () => {
    // solid root > trigger > solid inner, all realized: the inner collider is a leaf of the
    // root's compound, so it follows whatever its parent trigger does.
    const build = () => {
        const root = makeElement("root");
        const zone = makeElement("zone", { position: { x: 0, y: 5, z: 0 } });
        const inner = makeElement("inner", { position: { x: 0, y: 2, z: 0 } });
        attach(root, zone);
        attach(zone, inner);
        root.enablePhysics({ deferPhysics: true });
        zone.enablePhysics({ trigger: true, deferPhysics: true });
        inner.enablePhysics({ deferPhysics: true });
        Physics.realizeSubtree(root);
        Physics.realizeSubtree(zone);
        root.getBody().updateMatrixWorld(true);
        Physics.worker.postMessage.mockClear();
        return { root, zone, inner };
    };

    it("moving the trigger sends the new placement of the solid collider below it", () => {
        const { root, zone, inner } = build();

        zone.setPosition({ x: 3, y: 5, z: 0 });

        const [message] = sentOf(ELEMENT.SET.CHILD_TRANSFORM);
        expect(message.uuid).toBe(root.uuid());
        const leaf = message.children.find(child => child.uuid === inner.uuid());
        expect(leaf.localPosition.x).toBeCloseTo(3);
        expect(leaf.localPosition.y).toBeCloseTo(7);
        expect(sentOf(ELEMENT.SET.POSITION)).toHaveLength(0);
    });

    it("scaling the trigger rebuilds the solid root it sits under", () => {
        const { root, zone } = build();

        zone.setScale({ x: 2, y: 2, z: 2 });
        flush();

        const rebuilt = sent().filter(
            m => m.event === ELEMENT.DISPOSE && m.uuid === root.uuid() && m.reason === "rebuild",
        );
        expect(rebuilt).toHaveLength(1);
        const compound = sentOf(ADD.COMPOUND).find(m => m.uuid === root.uuid());
        expect(compound).toBeDefined();
        const innerShape = compound.shapes.find(shape => shape.childUuid !== root.uuid());
        expect(innerShape.localPosition.y).toBeCloseTo(9);
    });
});
