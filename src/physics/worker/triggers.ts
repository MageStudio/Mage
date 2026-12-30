import { TYPES } from "../constants";
import { PHYSICS_EVENTS } from "../messages";

import dispatcher from "./lib/dispatcher";
import { buildCompoundShape } from "./elements";

// Trigger areas live OUTSIDE the dynamics world. Each trigger is a plain
// btCollisionObject that is never added to the world, so it creates no manifold
// (nothing reaches calculateCollisions), has no response, and can't block a
// vehicle's wheel raycasts. Once per tick `dynamicsWorld.contactTest` asks which
// bodies overlap it, and the difference from the previous tick becomes one
// enter or leave message per visitor.

export type DisposeReason = "destroy" | "disable" | "rebuild";

// How many ticks a rebuilding trigger or visitor may be absent before it counts as gone.
export const REBUILD_HOLD_TICKS = 10;

type Trigger = {
    uuid: string;
    object: any;
    shape: any;
    ignore: Set<string>;
    // uuids reported as inside, as of the last tick
    inside: Set<string>;
};

const triggers = new Map<string, Trigger>();
// Triggers disposed with reason "rebuild", waiting to be added again.
const pendingTriggers = new Map<string, { inside: Set<string>; ticks: number }>();
// Visitors disposed with reason "rebuild": still counted as inside for a few ticks.
const heldVisitors = new Map<string, number>();
// uuids moved by a script (SET.POSITION, SET.QUATERNION, RESET, SET.CHILD_TRANSFORM).
// Kept here, not on the element record, so it survives a rebuild dispose.
const movedUuids = new Set<string>();

let callback: any = null;
// What the callback is currently collecting: the trigger's pointer and the
// contacting body pointers with the child indexes hit on their side.
let context: { pointer: any; hits: Map<any, Set<number>> } | null = null;

export const markMoved = (uuid: string) => {
    if (uuid !== undefined) movedUuids.add(uuid);
};

export const hasTrigger = (uuid: string) => triggers.has(uuid) || pendingTriggers.has(uuid);

const send = (triggerUuid: string, eventName: string, otherUuid: string) =>
    dispatcher.sendDispatchEvent(triggerUuid, eventName, { otherUuid });

const sendEnter = (triggerUuid: string, otherUuid: string) =>
    send(triggerUuid, PHYSICS_EVENTS.ELEMENT.TRIGGER.ENTER, otherUuid);

const sendLeave = (triggerUuid: string, otherUuid: string) =>
    send(triggerUuid, PHYSICS_EVENTS.ELEMENT.TRIGGER.LEAVE, otherUuid);

// addSingleResult receives raw pointers. A trigger can be on either side of a
// contact, so compare the collision object pointers with the trigger's own.
const onResult = (cp, objWrap0, _partId0, index0, objWrap1, _partId1, index1) => {
    if (!context) return 0;

    const point = Ammo.wrapPointer(cp, Ammo.btManifoldPoint);
    if (point.getDistance() > 0) return 0;

    const pointer0 = Ammo.getPointer(
        Ammo.wrapPointer(objWrap0, Ammo.btCollisionObjectWrapper).getCollisionObject(),
    );
    const pointer1 = Ammo.getPointer(
        Ammo.wrapPointer(objWrap1, Ammo.btCollisionObjectWrapper).getCollisionObject(),
    );

    let other;
    let index;
    if (pointer0 === context.pointer) {
        other = pointer1;
        index = index1;
    } else if (pointer1 === context.pointer) {
        other = pointer0;
        index = index0;
    } else {
        return 0;
    }

    if (!context.hits.has(other)) context.hits.set(other, new Set());
    context.hits.get(other).add(index);

    return 0;
};

const getCallback = () => {
    if (!callback) {
        callback = new Ammo.ConcreteContactResultCallback();
        callback.addSingleResult = onResult;
    }
    return callback;
};

const releaseCallback = () => {
    if (callback && triggers.size === 0) {
        Ammo.destroy(callback);
        callback = null;
    }
};

const freeTrigger = (trigger: Trigger) => {
    const { object, shape } = trigger;

    Ammo.destroy(object);
    Ammo.destroy(shape);
    (shape.childShapes || []).forEach(child => Ammo.destroy(child));
    (shape.resources || []).forEach(resource => Ammo.destroy(resource));
};

const applyTransform = (object, position, quaternion) => {
    const transform = new Ammo.btTransform();
    const origin = new Ammo.btVector3(position.x, position.y, position.z);
    const rotation = new Ammo.btQuaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w);

    transform.setIdentity();
    transform.setOrigin(origin);
    transform.setRotation(rotation);
    object.setWorldTransform(transform);

    Ammo.destroy(transform);
    Ammo.destroy(origin);
    Ammo.destroy(rotation);
};

// The vendored Ammo has no btCollisionObject constructor; a btGhostObject that is
// never added to the world is the same thing for contactTest.
export const addTrigger = data => {
    const { uuid, position, quaternion, shapes = [], ignore = [] } = data;

    // Adding a uuid that is already a trigger (or is waiting for a rebuild) keeps
    // who was inside, so an unchanged overlap sends nothing.
    let inside = new Set<string>();
    const existing = triggers.get(uuid);
    if (existing) {
        inside = existing.inside;
        triggers.delete(uuid);
        freeTrigger(existing);
    }
    const pending = pendingTriggers.get(uuid);
    if (pending) {
        inside = pending.inside;
        pendingTriggers.delete(uuid);
    }

    const { compound } = buildCompoundShape(shapes);
    const object = new Ammo.btGhostObject();
    object.setCollisionShape(compound);
    applyTransform(object, position, quaternion);

    triggers.set(uuid, { uuid, object, shape: compound, ignore: new Set(ignore), inside });
};

export const setTriggerTransform = data => {
    const { uuid, position, quaternion } = data;
    const trigger = triggers.get(uuid);

    if (!trigger) return;

    applyTransform(trigger.object, position, quaternion);
};

// A body counts as a visitor when it can move: dynamic, kinematic, the player, a
// vehicle chassis, or a mass-0 body a script has moved.
const isVisitor = (element, movedByScript: boolean) => {
    if (element.type === TYPES.PLAYER || element.type === TYPES.VEHICLE) return true;
    if (movedByScript) return true;

    return element.body ? !element.body.isStaticObject() : false;
};

const getBodyPointer = element =>
    Ammo.getPointer(element.type === TYPES.VEHICLE ? element.chassis : element.body);

// The uuids a contacted body is reported as: its own uuid once if the body is a
// visitor, otherwise (a static compound) the moved children that overlap.
const resolveVisitors = (element, indexes: Set<number>, ignore: Set<string>) => {
    const found = new Set<string>();

    if (ignore.has(element.uuid)) return found;

    if (isVisitor(element, movedUuids.has(element.uuid))) {
        found.add(element.uuid);
    } else if (element.childMap) {
        indexes.forEach(index => {
            const child = element.childMap[index];
            if (child && movedUuids.has(child.uuid) && !ignore.has(child.uuid)) {
                found.add(child.uuid);
            }
        });
    }

    return found;
};

const collectInside = (trigger: Trigger, world, lookup: Map<any, any>) => {
    const hits = new Map<any, Set<number>>();
    context = { pointer: Ammo.getPointer(trigger.object), hits };

    try {
        world.getDynamicsWorld().contactTest(trigger.object, getCallback());
    } finally {
        context = null;
    }

    const current = new Set<string>();
    hits.forEach((indexes, pointer) => {
        const element = lookup.get(pointer);
        if (!element) return;

        resolveVisitors(element, indexes, trigger.ignore).forEach(uuid => current.add(uuid));
    });

    return current;
};

const ageHolds = () => {
    heldVisitors.forEach((ticks, uuid) => {
        if (ticks <= 1) heldVisitors.delete(uuid);
        else heldVisitors.set(uuid, ticks - 1);
    });

    pendingTriggers.forEach((pending, uuid) => {
        if (pending.ticks <= 1) {
            pending.inside.forEach(other => sendLeave(uuid, other));
            pendingTriggers.delete(uuid);
        } else {
            pending.ticks -= 1;
        }
    });
};

// Run once per tick, after the step and the element updates. With no trigger in
// the world this runs no contact test at all.
export const calculateTriggers = world => {
    if (triggers.size > 0) {
        const lookup = new Map<any, any>();
        Object.keys(world.elements).forEach(uuid => {
            const element = world.elements[uuid];
            if (element && (element.body || element.chassis)) {
                lookup.set(getBodyPointer(element), element);
            }
        });

        triggers.forEach(trigger => {
            const current = collectInside(trigger, world, lookup);

            current.forEach(uuid => {
                if (trigger.inside.has(uuid)) return;
                trigger.inside.add(uuid);
                sendEnter(trigger.uuid, uuid);
            });

            [...trigger.inside].forEach(uuid => {
                if (current.has(uuid) || heldVisitors.has(uuid)) return;
                trigger.inside.delete(uuid);
                sendLeave(trigger.uuid, uuid);
            });
        });
    }

    ageHolds();
};

// Dispose a trigger. Returns false when the uuid isn't a trigger.
//  - destroy: gone for good, no leaves
//  - disable: one leave per visitor inside
//  - rebuild: free the Ammo objects but remember who was inside, for a short while,
//    so adding the same uuid again continues where it left off
export const disposeTrigger = (uuid: string, reason: DisposeReason = "destroy") => {
    const trigger = triggers.get(uuid);
    const pending = pendingTriggers.get(uuid);

    if (!trigger && !pending) return false;

    const inside = trigger ? trigger.inside : pending.inside;

    if (trigger) {
        triggers.delete(uuid);
        freeTrigger(trigger);
    }

    if (reason === "rebuild") {
        pendingTriggers.set(uuid, { inside, ticks: REBUILD_HOLD_TICKS });
    } else {
        pendingTriggers.delete(uuid);
        if (reason === "disable") inside.forEach(other => sendLeave(uuid, other));
    }

    releaseCallback();

    return true;
};

// Something that may be a visitor goes away: a body, or one child uuid of a
// compound. Returns true when any trigger had one of `uuids` inside.
//  - destroy / disable: one leave each, and the "moved by a script" mark is cleared
//  - rebuild: stays inside for a short while, in case the same uuid is added again
export const visitorDisposed = (uuids: string[], reason: DisposeReason = "destroy") => {
    let tracked = false;

    triggers.forEach(trigger => {
        uuids.forEach(uuid => {
            if (!trigger.inside.has(uuid)) return;
            tracked = true;

            if (reason === "rebuild") {
                heldVisitors.set(uuid, REBUILD_HOLD_TICKS);
            } else {
                trigger.inside.delete(uuid);
                sendLeave(trigger.uuid, uuid);
            }
        });
    });

    if (reason !== "rebuild") {
        uuids.forEach(uuid => {
            movedUuids.delete(uuid);
            pendingTriggers.forEach(pending => pending.inside.delete(uuid));
        });
    }

    return tracked;
};

// A solid element was added. Visitors coming back from a rebuild stop being held,
// and a trigger that comes back as a solid body is gone: its visitors leave.
export const elementAdded = (uuid: string, childUuids: string[] = []) => {
    heldVisitors.delete(uuid);
    childUuids.forEach(child => heldVisitors.delete(child));

    const pending = pendingTriggers.get(uuid);
    if (pending) {
        pendingTriggers.delete(uuid);
        pending.inside.forEach(other => sendLeave(uuid, other));
    }
};

// Frees everything without sending any leave.
export const terminateTriggers = () => {
    triggers.forEach(freeTrigger);
    triggers.clear();
    pendingTriggers.clear();
    heldVisitors.clear();
    movedUuids.clear();
    releaseCallback();
};
