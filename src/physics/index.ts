import { EventDispatcher, Vector3, Quaternion, Box3, Matrix4 } from "three";
import Universe from "../core/universe";
import Config from "../core/config";
import PhysicsWorker from "worker:./worker/index";

import { PHYSICS_EVENTS } from "./messages";
import * as physicsUtils from "./utils";
import env from "../env";
import { PHYSICS_ELEMENT_ALREADY_STORED, PHYSICS_ELEMENT_CANT_BE_REMOVED } from "../lib/messages";

import * as PHYSICS_CONSTANTS from "./constants";

const { COLLIDER_TYPES } = PHYSICS_CONSTANTS;

const {
    getBoxDescriptionForElement,
    extractPositionAndQuaternion,
    mapColliderTypeToDescription,
    iterateGeometries,
    mapColliderTypeToAddEvent,
    extractHullPoints,
    DEFAULT_DESCRIPTION,
} = physicsUtils;

const WORKER_READY_TIMEOUT = 200;
const PHYSICS_STATE_TIMEOUT = 50;
export const PHYSICS_STATES = {
    READY: "READY",
    TERMINATING: "TERMINATING",
    TERMINATED: "TERMINATED",
};

export type PhysicsElement = any;

export interface Vec3Like {
    x: number;
    y: number;
    z: number;
}

export interface QuaternionLike extends Vec3Like {
    w: number;
}

export interface PhysicsMessage {
    event: string;
    [key: string]: any;
}

export interface PhysicsAddOptions {
    colliderType?: string;
    colliderWidth?: number;
    colliderHeight?: number;
    colliderLength?: number;
    colliderRadius?: number;
    [key: string]: any;
}

export interface PhysicsShape {
    childUuid: string;
    colliderType: string;
    localPosition: Vec3Like;
    localQuaternion: QuaternionLike;
    radius?: number;
    width?: number;
    height?: number;
    length?: number;
    points?: any;
    [key: string]: any;
}

export interface TriggerTransform {
    position: Vec3Like;
    quaternion: QuaternionLike;
    scale: Vec3Like;
}

export type DisposeReason = "destroy" | "disable" | "rebuild";

const TRIGGER_EVENTS = [PHYSICS_EVENTS.ELEMENT.TRIGGER.ENTER, PHYSICS_EVENTS.ELEMENT.TRIGGER.LEAVE];

// World scale read back from a rotated matrix differs by ~1e-16 between reads.
const sameScale = (a: Vec3Like, b: Vec3Like) =>
    ["x", "y", "z"].every(
        axis => Math.abs(a[axis] - b[axis]) <= 1e-6 * Math.max(1, Math.abs(b[axis])),
    );
const sameVec = (a: Vec3Like, b: Vec3Like) => a.x === b.x && a.y === b.y && a.z === b.z;
const sameQuat = (a: QuaternionLike, b: QuaternionLike) => sameVec(a, b) && a.w === b.w;

export class Physics extends EventDispatcher {
    declare elements: string[];
    declare isWorkerReady: boolean;
    declare state: string;
    declare pendingRefreshRoots: Map<any, any>;
    declare refreshTimer: ReturnType<typeof setTimeout> | null;
    declare worker: Worker;
    declare workerReady: boolean;
    // Trigger areas: the world transform last sent to the worker, by uuid.
    declare triggerSent: Map<string, TriggerTransform>;
    // Compound members moved by a script (SET.CHILD_TRANSFORM), with the uuid of their root.
    declare movedMembers: Map<string, string>;
    // Trigger events that arrived before the level's onStart() ran.
    declare triggerEventsHeld: boolean;
    declare heldTriggerEvents: PhysicsMessage[];

    constructor() {
        super();
        this.elements = [];
        this.triggerSent = new Map();
        this.movedMembers = new Map();
        this.triggerEventsHeld = false;
        this.heldTriggerEvents = [];
        this.isWorkerReady = false;
        this.state = PHYSICS_STATES.READY;
        // Debounce state for refreshOwningBody.
        this.pendingRefreshRoots = new Map();
        this.refreshTimer = null;
    }

    createWorker(): void {
        this.worker = new PhysicsWorker();
        this.workerReady = false;
        this.state = PHYSICS_STATES.READY;
        this.worker.onmessage = this.handleWorkerMessages;
    }

    isTerminating(): boolean {
        return this.state === PHYSICS_STATES.TERMINATING;
    }
    isTerminated(): boolean {
        return this.state === PHYSICS_STATES.TERMINATED;
    }
    isReady(): boolean {
        return this.state === PHYSICS_STATES.READY;
    }

    waitForState(state: string): Promise<void> {
        return new Promise<void>(resolve => {
            const isStateReached = () => this.state === state;
            const check = () => {
                setTimeout(() => {
                    if (isStateReached()) {
                        resolve();
                    } else {
                        check();
                    }
                }, PHYSICS_STATE_TIMEOUT);
            };

            check();
        });
    }

    pause(): void {
        if (Config.physics().enabled && this.worker) {
            this.worker.postMessage({ event: PHYSICS_EVENTS.PAUSE });
        }
    }

    resume(): void {
        if (Config.physics().enabled && this.worker) {
            this.worker.postMessage({ event: PHYSICS_EVENTS.RESUME });
        }
    }

    dispose(): void {
        if (this.refreshTimer !== null) {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
        }
        this.pendingRefreshRoots = new Map();
        this.workerReady = false;
        this.triggerSent = new Map();
        this.movedMembers = new Map();
        this.triggerEventsHeld = false;
        this.heldTriggerEvents = [];

        if (Config.physics().enabled) {
            this.state = PHYSICS_STATES.TERMINATING;
            this.worker.postMessage({
                event: PHYSICS_EVENTS.TERMINATE,
            });

            this.elements = [];
        }
    }

    hasElement(element: PhysicsElement): boolean {
        const uuid = element.uuid();

        return this.elements.includes(uuid);
    }

    storeElement(element: PhysicsElement, _options?: any): void {
        if (!this.hasElement(element)) {
            const uuid = element.uuid();
            this.elements.push(uuid);
        } else {
            console.log(PHYSICS_ELEMENT_ALREADY_STORED, element);
        }
    }

    removeElement(element: PhysicsElement): void {
        if (this.hasElement(element)) {
            const uuid = element.uuid();
            this.elements.splice(this.elements.indexOf(uuid), 1);
        } else {
            console.log(PHYSICS_ELEMENT_CANT_BE_REMOVED);
        }
    }

    init(): Promise<void> {
        if (Config.physics().enabled) {
            this.createWorker();

            // Resolve ammo.js using MAGE_ASSETS_BASE_URL (same as models,
            // images, and audio), resolved against the page URL so it also
            // works when the game is served from a sub-path.
            const host = new URL(env.MAGE_ASSETS_BASE_URL || ".", document.baseURI).href.replace(
                /\/$/,
                "",
            );

            this.worker.postMessage({
                event: PHYSICS_EVENTS.LOAD.AMMO,
                ...Config.physics(),
                host,
            });

            return new Promise<void>(resolve => {
                const isWorkerReady = () => this.workerReady;
                const check = () => {
                    setTimeout(() => {
                        if (isWorkerReady()) {
                            resolve();
                        } else {
                            check();
                        }
                    }, WORKER_READY_TIMEOUT);
                };

                check();
            });
        }

        return Promise.resolve();
    }

    handleWorkerMessages = ({ data }: { data: PhysicsMessage }) => {
        switch (data.event) {
            case PHYSICS_EVENTS.READY:
                this.workerReady = true;
                break;
            case PHYSICS_EVENTS.ELEMENT.UPDATE:
                this.handleBodyUpdate(data);
                break;
            case PHYSICS_EVENTS.TERMINATE:
                this.handleTerminateEvent();
                break;
            case PHYSICS_EVENTS.DISPATCH:
                this.handleDispatchEvent(data);
                break;
            case PHYSICS_EVENTS.UPDATE:
                this.handlePhysicsUpdate(data);
                break;
            default:
                break;
        }
    };

    handlePhysicsUpdate = ({ dt }: PhysicsMessage) => {
        this.dispatchEvent({
            type: PHYSICS_EVENTS.UPDATE,
            dt,
        });

        this.syncTriggers();
    };

    handleTerminateEvent = () => {
        this.worker.terminate();
        this.state = PHYSICS_STATES.READY;
    };

    handleBodyUpdate = ({ uuid, ...data }: PhysicsMessage) => {
        const element: any = Universe.getByUUID(uuid);

        if (element) {
            if (element.getPhysicsOptions("applyPhysicsUpdate")) {
                element.handlePhysicsUpdate(data);
            } else {
                // The element keeps its own transform, but still reports the real speed.
                if (data.linearVelocity) element.linearVelocity = data.linearVelocity;

                element.dispatchEvent({
                    type: PHYSICS_EVENTS.ELEMENT.UPDATE,
                    ...data,
                });
            }
        }
    };

    handleDispatchEvent = (message: PhysicsMessage) => {
        const { eventName } = message;

        if (TRIGGER_EVENTS.includes(eventName)) {
            // The worker is being torn down: this event belongs to the previous level.
            if (this.isTerminating()) return;
            // Until the level's onStart() has run, scripts have no listeners yet.
            if (this.triggerEventsHeld) {
                this.heldTriggerEvents.push(message);
            } else {
                this.dispatchTriggerEvent(message);
            }
            return;
        }

        const { uuid, eventData } = message;
        const element = Universe.getByUUID(uuid);
        if (element) {
            element.dispatchEvent({
                type: eventName,
                data: eventData,
            });
        }
    };

    // Enter and leave events carry the entity that came or went. `other` is null
    // when that entity no longer exists (it was destroyed); `otherUuid` is always set.
    dispatchTriggerEvent = ({ uuid, eventData, eventName }: PhysicsMessage) => {
        const element = Universe.getByUUID(uuid);
        if (!element) return;

        const otherUuid = eventData && eventData.otherUuid;
        const other = (otherUuid !== undefined && Universe.getByUUID(otherUuid)) || null;

        element.dispatchEvent({
            type: eventName,
            data: { other, otherUuid },
        });
    };

    // From now on trigger events wait (in order) until releaseTriggerEvents().
    holdTriggerEvents(): void {
        this.triggerEventsHeld = true;
        this.heldTriggerEvents = [];
    }

    // Deliver what was held, in order, then deliver new events right away.
    releaseTriggerEvents(): void {
        this.triggerEventsHeld = false;
        const held = this.heldTriggerEvents;
        this.heldTriggerEvents = [];
        held.forEach(message => {
            // One failing listener must not drop the events after it.
            try {
                this.dispatchTriggerEvent(message);
            } catch (error) {
                console.error("[Mage] A trigger event listener threw:", error);
            }
        });
    }

    disposeElement(element: PhysicsElement): void {
        if (!Config.physics().enabled) return;

        if (this.hasElement(element)) {
            const uuid = element.uuid();

            this.removeElement(element);
            this.triggerSent.delete(uuid);
            this.forgetMovedMembers(uuid);
            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.DISPOSE,
                uuid,
                reason: "destroy",
            });
        } else if (this.movedMembers.has(element.uuid())) {
            // A compound member a script moved has no body of its own, but a
            // trigger may count it as inside: tell the worker it is gone.
            const uuid = element.uuid();

            this.movedMembers.delete(uuid);
            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.DISPOSE,
                uuid,
                reason: "destroy",
            });
        }
    }

    // Drop the moved-member records of a root that is gone for good.
    forgetMovedMembers(rootUuid: string): void {
        this.movedMembers.forEach((root, member) => {
            if (root === rootUuid) this.movedMembers.delete(member);
        });
    }

    // A trigger area, as opposed to a solid collider.
    isTriggerElement(element: PhysicsElement): boolean {
        return !!(element && element.isTrigger && element.isTrigger());
    }

    // Physics enabled and not a trigger: takes part in a solid body.
    isSolidCollider(element: PhysicsElement): boolean {
        return (
            !!(element && element.isPhysicsEnabled && element.isPhysicsEnabled()) &&
            !this.isTriggerElement(element)
        );
    }

    // Trigger elements in `root`'s subtree, `root` itself included when asked.
    collectTriggers(root: PhysicsElement, includeRoot = false): PhysicsElement[] {
        const found: PhysicsElement[] = [];
        const visit = (el, isRoot) => {
            if ((includeRoot || !isRoot) && this.isTriggerElement(el)) found.push(el);
            (el.children || []).forEach(child => visit(child, false));
        };
        visit(root, true);
        return found;
    }

    // Descendants of `root` whose collider was switched off with disablePhysics(). They
    // have no shape, but their meshes must stay out of the measurement of every collider
    // around them: switching a collider off does not make its volume part of a neighbour.
    collectDisabled(root: PhysicsElement): PhysicsElement[] {
        const found: PhysicsElement[] = [];
        const visit = el =>
            (el.children || []).forEach(child => {
                if (
                    child._physicsDisabled &&
                    !(child.isPhysicsEnabled && child.isPhysicsEnabled())
                ) {
                    found.push(child);
                }
                visit(child);
            });
        visit(root);
        return found;
    }

    add(element: PhysicsElement, options: PhysicsAddOptions = {}): void {
        // A trigger is never a solid body, whoever asks.
        if (Config.physics().enabled && this.isTriggerElement(element)) {
            this.realizeTrigger(element);
            return;
        }

        if (Config.physics().enabled) {
            if (options.colliderType === COLLIDER_TYPES.NONE) {
                // NONE only makes sense as the shapeless frame of a compound —
                // a standalone NONE body would silently collide as a default
                // box, so fail loudly instead.
                throw new Error(
                    `Physics.add: colliderType NONE is only valid for an element with physics-enabled descendants (got standalone element ${element.uuid()})`,
                );
            }
            if (options.colliderType === COLLIDER_TYPES.MODEL_SHAPE) {
                // Hulls are built as compound leaves — this path has no way to
                // carry the hull's points and would silently fall back to a box
                // description. realizeSubtree is the only correct entry point.
                throw new Error(
                    `Physics.add: colliderType MODEL_SHAPE must be realized through realizeSubtree (got standalone element ${element.uuid()})`,
                );
            }
            const {
                colliderType = COLLIDER_TYPES.BOX,
                colliderWidth,
                colliderHeight,
                colliderLength,
                colliderRadius,
                ...rest
            } = options;

            const uuid = element.uuid();
            // A trigger, or a collider switched off, below this element is not part of its collider.
            const triggerBodies = new Set(
                [...this.collectTriggers(element), ...this.collectDisabled(element)].map(t =>
                    t.getBody(),
                ),
            );
            const description: Record<string, any> = {
                ...mapColliderTypeToDescription(colliderType)(
                    element,
                    triggerBodies.size ? triggerBodies : undefined,
                ),
                ...rest,
            };

            if (colliderWidth != null) description.width = colliderWidth;
            if (colliderHeight != null) description.height = colliderHeight;
            if (colliderLength != null) description.length = colliderLength;
            if (colliderRadius != null) description.radius = colliderRadius;

            this.storeElement(element, options);

            this.worker.postMessage({
                event: mapColliderTypeToAddEvent(description.collider),
                ...description,
                uuid,
            });
        }
    }

    // Collect every physics-enabled descendant of `root` (its rigidly-attached
    // children), descending through non-physics elements too. These become child
    // shapes of the root's compound body.
    collectPhysicsSubtree(root: PhysicsElement): PhysicsElement[] {
        const collected: PhysicsElement[] = [];
        const walk = element => {
            (element.children || []).forEach(child => {
                // A trigger is not part of the solid body, but its children still are.
                if (this.isSolidCollider(child)) {
                    collected.push(child);
                }
                walk(child);
            });
        };
        walk(root);
        return collected;
    }

    /**
     * Leaves contributed by one collider element, in the compound root's frame.
     *
     * Usually one, but an element using a generated collision variant yields one
     * per stored hull — that is what gives a concave model a collider with real
     * gaps rather than a single shape filling them in.
     */
    buildCompoundShapes(
        element: PhysicsElement,
        rootWorldPos: Vector3,
        invRootQuat: Quaternion,
        siblingBodies: any[],
    ): PhysicsShape[] {
        const hulls = element.getCollisionHulls && element.getCollisionHulls();

        if (hulls) {
            return this.buildStoredHullShapes(element, hulls, rootWorldPos, invRootQuat);
        }

        return [this.buildCompoundShape(element, rootWorldPos, invRootQuat, siblingBodies)];
    }

    /**
     * Turn a stored hull set into compound leaves.
     *
     * Stored points are in the model's own local space, unscaled and unrotated —
     * they encode each piece's offset from the model origin. So unlike the
     * measured path, which centres a shape on the geometry it found, these are
     * placed at the element's ORIGIN and carry their offsets internally. The
     * element's world scale is baked into the points, since a compound leaf has
     * no scale of its own.
     */
    buildStoredHullShapes(
        element: PhysicsElement,
        hulls: any[],
        rootWorldPos: Vector3,
        invRootQuat: Quaternion,
    ): PhysicsShape[] {
        const body = element.getBody();
        body.updateWorldMatrix(true, true);

        const worldPos = body.getWorldPosition(new Vector3());
        const worldQuat = body.getWorldQuaternion(new Quaternion());
        const worldScale = body.getWorldScale(new Vector3());

        const localPos = worldPos.clone().sub(rootWorldPos).applyQuaternion(invRootQuat);
        const localQuat = invRootQuat.clone().multiply(worldQuat);

        const uuid = element.uuid();

        return hulls
            .map(hull => {
                const source = hull.points || [];
                const points = new Array(source.length);
                let min = [Infinity, Infinity, Infinity];
                let max = [-Infinity, -Infinity, -Infinity];

                for (let i = 0; i < source.length; i += 3) {
                    const x = source[i] * worldScale.x;
                    const y = source[i + 1] * worldScale.y;
                    const z = source[i + 2] * worldScale.z;
                    points[i] = x;
                    points[i + 1] = y;
                    points[i + 2] = z;

                    min = [Math.min(min[0], x), Math.min(min[1], y), Math.min(min[2], z)];
                    max = [Math.max(max[0], x), Math.max(max[1], y), Math.max(max[2], z)];
                }

                // A hull needs at least a tetrahedron; anything less cannot be
                // built and would otherwise degrade silently into a unit box.
                if (points.length < 12) return null;

                return {
                    // Every leaf carries the ELEMENT's uuid, so contact
                    // attribution resolves to the model however it was split.
                    childUuid: uuid,
                    colliderType: COLLIDER_TYPES.MODEL_SHAPE,
                    points,
                    // The measured box still travels with each leaf: it sizes
                    // CCD and drives the childMap region test.
                    width: max[0] - min[0],
                    height: max[1] - min[1],
                    length: max[2] - min[2],
                    localPosition: { x: localPos.x, y: localPos.y, z: localPos.z },
                    localQuaternion: {
                        x: localQuat.x,
                        y: localQuat.y,
                        z: localQuat.z,
                        w: localQuat.w,
                    },
                };
            })
            .filter(Boolean);
    }

    // Describe one collider element in the compound root's local frame: its
    // collider type, size, and parent-relative position/rotation. `siblingBodies`
    // are the bodies of the OTHER colliders in the compound (each becomes its own
    // shape), so this element's geometry is measured without swallowing them.
    buildCompoundShape(
        element: PhysicsElement,
        rootWorldPos: Vector3,
        invRootQuat: Quaternion,
        siblingBodies: any[],
    ): PhysicsShape {
        const options = element.getPhysicsOptions() || {};
        const colliderType = options.colliderType || COLLIDER_TYPES.BOX;

        const body = element.getBody();
        const worldQuat = body.getWorldQuaternion(new Quaternion());
        const excluded = new Set(siblingBodies.filter(b => b !== body));

        // Orientation of this collider relative to the compound root. The root
        // body carries no scale, so children are placed with rotation +
        // translation only.
        const localQuat = invRootQuat.clone().multiply(worldQuat);

        const { worldCenter, size } = this.measureCollider(body, worldQuat, excluded);

        // Position the shape at the collider's true world CENTER (a mesh's
        // geometry can be offset from its element origin), in the root's frame.
        const localPos = worldCenter.clone().sub(rootWorldPos).applyQuaternion(invRootQuat);

        const shape: PhysicsShape = {
            childUuid: element.uuid(),
            colliderType,
            localPosition: { x: localPos.x, y: localPos.y, z: localPos.z },
            localQuaternion: { x: localQuat.x, y: localQuat.y, z: localQuat.z, w: localQuat.w },
        };

        if (colliderType === COLLIDER_TYPES.SPHERE) {
            const radius = Math.max(size.width, size.height, size.length) / 2;
            shape.radius = options.colliderRadius != null ? options.colliderRadius : radius;
        } else {
            shape.width = options.colliderWidth != null ? options.colliderWidth : size.width;
            shape.height = options.colliderHeight != null ? options.colliderHeight : size.height;
            shape.length = options.colliderLength != null ? options.colliderLength : size.length;
        }

        // A hull is defined by its geometry, so the measured box above is kept
        // only as the shape's AABB — it still sizes CCD and drives the childMap
        // region test — while `points` carries the actual shape to the worker.
        if (colliderType === COLLIDER_TYPES.MODEL_SHAPE) {
            const points = extractHullPoints(body, worldCenter, worldQuat, excluded);

            if (points) {
                shape.points = points;
            } else {
                // No geometry to wrap (an empty holder, or fully coplanar
                // vertices). Degrade to the measured box rather than shipping a
                // shapeless hull the worker can't build.
                shape.colliderType = COLLIDER_TYPES.BOX;
                console.warn(
                    `[Mage] Physics: element ${element.uuid()} has colliderType MODEL_SHAPE but no geometry to wrap — falling back to a BOX collider`,
                );
            }
        }

        return shape;
    }

    // Measure a collider's own geometry: its world-space center and its *un-rotated*
    // box size. Two things matter here:
    //  - We skip `excluded` bodies (the compound's other collider elements, which
    //    are THREE children of this body) so a parent shape doesn't swallow its
    //    children's geometry.
    //  - Size is measured after removing the element's world rotation, so a rotated
    //    element (e.g. an upright wall) reports its real extents instead of an
    //    inflated axis-aligned bound that localQuaternion would then rotate again.
    // Falls back to the body origin / a unit box when there is no own geometry.
    measureCollider(
        body: any,
        worldQuat: Quaternion,
        excluded: Set<any>,
    ): { worldCenter: Vector3; size: { width: number; height: number; length: number } } {
        body.updateWorldMatrix(true, true);
        const unrotate = new Matrix4().makeRotationFromQuaternion(worldQuat.clone().invert());
        const worldBox = new Box3(); // for the center (axis-aligned, world)
        const sizeBox = new Box3(); // for the size (rotation removed)
        let found = false;

        const visit = obj => {
            if (obj !== body && excluded.has(obj)) return; // skip a child element's subtree
            if (obj.geometry) {
                if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
                // World AABB (its center is the true world center of the box).
                worldBox.union(obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld));
                // Un-rotate and measure in ONE transform: applying matrixWorld
                // first would already collapse the rotated box to an inflated
                // axis-aligned bound. `unrotate * matrixWorld` has no net rotation,
                // so the resulting AABB is the box's true (scaled) extent.
                const combined = unrotate.clone().multiply(obj.matrixWorld);
                sizeBox.union(obj.geometry.boundingBox.clone().applyMatrix4(combined));
                found = true;
            }
            for (const child of obj.children) visit(child);
        };
        visit(body);

        if (!found) {
            // No own geometry (visit() above already skipped the `excluded`
            // child-element subtrees). Do NOT measure the world AABB of the
            // whole subtree here: the only geometry it could pick up is the
            // excluded children's, which would turn a geometry-less holder
            // root into one giant box filling the gaps between its children.
            // A unit box at the body origin is the honest fallback.
            return {
                worldCenter: body.getWorldPosition(new Vector3()),
                size: { width: 1, height: 1, length: 1 },
            };
        }

        const worldCenter = worldBox.getCenter(new Vector3());
        const s = sizeBox.getSize(new Vector3());
        return { worldCenter, size: { width: s.x, height: s.y, length: s.z } };
    }

    // Realize a physics subtree as a single rigid body. If `root` has no
    // physics-enabled descendants it takes the normal single-body path; otherwise
    // root + welded children become one btCompoundShape body so rotating the root
    // (e.g. a kinematic platform) carries every child collider with it.
    realizeSubtree(root: PhysicsElement): void {
        if (!Config.physics().enabled) return;
        if (this.hasElement(root)) return;

        // A trigger never joins a solid body: it is its own thing, whatever is above it.
        if (this.isTriggerElement(root)) {
            this.realizeTrigger(root);
            return;
        }

        const descendants = this.collectPhysicsSubtree(root);
        const rootType = (root.getPhysicsOptions() || {}).colliderType || COLLIDER_TYPES.BOX;

        // Box/Sphere colliders — with or without physics children — are built via
        // the compound path so EVERY collider is measured and placed the same
        // way: in world space, offset to its true geometry center, sized by its
        // un-rotated extents, and oriented by its world rotation. This keeps a
        // lone box/sphere aligned with its geometry regardless of scale, rotation,
        // offset, or being nested under a non-physics parent. Hulls join them for
        // the same reason — and because a hull is only useful if it can weld into
        // a compound. Player/Vehicle/Model keep their dedicated single-body path.
        const COMPOUND_CAPABLE = [
            COLLIDER_TYPES.BOX,
            COLLIDER_TYPES.SPHERE,
            COLLIDER_TYPES.MODEL_SHAPE,
            COLLIDER_TYPES.NONE,
        ];
        if (descendants.length === 0 && !COMPOUND_CAPABLE.includes(rootType)) {
            this.add(root, root.getPhysicsOptions());
            return;
        }

        const rootBody = root.getBody();
        rootBody.updateWorldMatrix(true, true);

        const rootWorldPos = rootBody.getWorldPosition(new Vector3());
        const rootWorldQuat = rootBody.getWorldQuaternion(new Quaternion());
        const invRootQuat = rootWorldQuat.clone().invert();

        // The root collider comes first, at local identity; the rest are
        // children. Elements with colliderType NONE stay part of the compound
        // frame (their descendants still weld to this body) but contribute no
        // shape — the worker's childMap carries no positional assumptions, so
        // skipping any of them (including the root) is safe.
        const colliders = [root, ...descendants];
        // Trigger areas below the root are measured out of every shape, like the
        // other colliders' bodies are.
        const colliderBodies = [
            ...colliders.map(c => c.getBody()),
            ...this.collectTriggers(root).map(t => t.getBody()),
            ...this.collectDisabled(root).map(t => t.getBody()),
        ];
        const shaped = colliders.filter(
            element => (element.getPhysicsOptions() || {}).colliderType !== COLLIDER_TYPES.NONE,
        );

        // Every collider in this subtree is NONE. That is a legitimate thing to
        // author — an element that exists in the scene graph, keeps its physics
        // options, and can gain colliding children later, but is itself
        // transparent to collisions. Build no body and leave the subtree
        // physics-free rather than failing: there is no invalid call here to
        // surface, only a configuration that needs no rigid body.
        //
        // A NONE root WITH shaped descendants is unaffected — it still frames
        // their compound below; only the all-NONE case returns here.
        if (shaped.length === 0) {
            return;
        }

        // flatMap, not map: an element using a generated collision variant
        // contributes one leaf PER HULL, which is how a concave model gets a
        // collider with real openings in it.
        const shapes = shaped.flatMap(element =>
            this.buildCompoundShapes(element, rootWorldPos, invRootQuat, colliderBodies),
        );

        const options = root.getPhysicsOptions() || {};

        // Continuous collision detection radius for a dynamic compound: sized from
        // the THINNEST leaf so a fast body can't tunnel through the smallest
        // shape. Matches the single-body box/sphere CCD (a lone box/sphere now
        // realizes as a one-shape compound, so it must keep its CCD here).
        const ccdRadius = shapes.reduce((min, s) => {
            const r =
                s.radius != null
                    ? s.radius
                    : Math.min(s.width || 1, s.height || 1, s.length || 1) / 2;
            return Math.min(min, r);
        }, Infinity);

        this.storeElement(root, options);

        this.worker.postMessage({
            event: PHYSICS_EVENTS.ADD.COMPOUND,
            uuid: root.uuid(),
            position: { x: rootWorldPos.x, y: rootWorldPos.y, z: rootWorldPos.z },
            quaternion: {
                x: rootWorldQuat.x,
                y: rootWorldQuat.y,
                z: rootWorldQuat.z,
                w: rootWorldQuat.w,
            },
            mass: options.mass != null ? options.mass : 0,
            friction: options.friction,
            kinematic: !!options.kinematic,
            collisionEvents: !!options.collisionEvents,
            ccdRadius: Number.isFinite(ccdRadius) ? ccdRadius : 0,
            shapes,
        });
    }

    // Walk from `element` up its parent chain (inclusive) and return the topmost
    // physics-enabled ancestor — the root whose compound body owns element's
    // collider — or null if element is under no physics umbrella.
    // A trigger is never part of another body: for it, the root is itself.
    topmostPhysicsRoot(element: PhysicsElement): PhysicsElement | null {
        if (this.isTriggerElement(element)) return element;

        return this.solidRootOf(element);
    }

    // Like topmostPhysicsRoot, but only solid colliders count, also for a trigger
    // `element`: the solid body its position in the hierarchy would belong to.
    solidRootOf(element: PhysicsElement): PhysicsElement | null {
        let root = null;
        let current = element;
        while (current) {
            if (this.isSolidCollider(current)) root = current;
            current = current.getParent ? current.getParent() : null;
        }
        return root;
    }

    // Physics roots (topmost-physics nodes) located within `element`'s subtree
    // (inclusive) — used when a moved subtree ends up under no physics parent and
    // each such node must become its own body again.
    collectRootsInSubtree(element: PhysicsElement): PhysicsElement[] {
        const roots: PhysicsElement[] = [];
        const visit = el => {
            if (this.isSolidCollider(el) && this.solidRootOf(el) === el) {
                roots.push(el);
            }
            (el.children || []).forEach(visit);
        };
        visit(element);
        return roots;
    }

    // Already-realized bodies whose element sits inside `element`'s subtree
    // (inclusive) — independent roots that travel with a moved subtree and whose
    // bodies are therefore stale after the move.
    // Triggers are not part of a solid body, so they are left out (their children
    // are not): see realizedTriggersInSubtree.
    realizedRootsInSubtree(element: PhysicsElement): PhysicsElement[] {
        const found: PhysicsElement[] = [];
        const visit = el => {
            if (el.uuid && this.elements.includes(el.uuid()) && !this.isTriggerElement(el)) {
                found.push(el);
            }
            (el.children || []).forEach(visit);
        };
        visit(element);
        return found;
    }

    // Already-realized trigger areas in `element`'s subtree (inclusive).
    realizedTriggersInSubtree(element: PhysicsElement): PhysicsElement[] {
        return this.collectTriggers(element, true).filter(trigger =>
            this.elements.includes(trigger.uuid()),
        );
    }

    // Tear down a realized body by uuid (its compound or single body) without
    // needing the element instance — used when reconciling reparents.
    // `reason` tells the worker what happens next: "rebuild" for a body that is built
    // again right away (triggers keep who is inside), "disable" or "destroy" otherwise.
    disposeByUuid(uuid: string, reason: DisposeReason = "destroy"): void {
        if (!this.worker || !this.elements.includes(uuid)) return;
        this.elements.splice(this.elements.indexOf(uuid), 1);
        this.triggerSent.delete(uuid);
        if (reason !== "rebuild") this.forgetMovedMembers(uuid);
        this.worker.postMessage({ event: PHYSICS_EVENTS.ELEMENT.DISPOSE, uuid, reason });
    }

    // Rebuild the realized body owning `element`'s collider after a change that
    // stales baked shape data: the scale of any collider (compound shapes bake
    // child sizes at build time — see buildCompoundShape). A compound member's
    // plain move/rotate does NOT come here: updateCompoundMember moves just its
    // leaves in place.
    // Debounced per root so a drag rebuilds each affected body once per flush,
    // not once per mouse event. Elements outside any realized physics body
    // (mid-import, editor with physics off, plain visuals) are not physics
    // callers to fail loudly on — this is a broadcast hook from the transform
    // setters, so those simply fall through. Note a dynamic (mass > 0) body
    // loses its velocities on rebuild, as with rebuildAfterReparent.
    refreshOwningBody(element: PhysicsElement): void {
        if (!Config.physics().enabled || !this.worker) return;

        const roots: PhysicsElement[] = [];
        // For a trigger element the solid root above it counts too: the solid colliders
        // below the trigger are part of that body, and their baked sizes go stale.
        [this.topmostPhysicsRoot(element), this.solidRootOf(element)].forEach(owner => {
            if (owner && this.elements.includes(owner.uuid()) && !roots.includes(owner)) {
                roots.push(owner);
            }
        });

        // A trigger is sized out of its own geometry and its ancestors' scale, so the
        // triggers below this element and the ones above it are stale too.
        const triggers = this.collectTriggers(element, true);
        let ancestor = element.getParent ? element.getParent() : null;
        while (ancestor) {
            if (this.isTriggerElement(ancestor)) triggers.push(ancestor);
            ancestor = ancestor.getParent ? ancestor.getParent() : null;
        }
        triggers.forEach(trigger => {
            if (this.elements.includes(trigger.uuid()) && !roots.includes(trigger)) {
                roots.push(trigger);
            }
        });

        roots.forEach(root => this.scheduleRefresh(root));
    }

    scheduleRefresh(root: PhysicsElement): void {
        this.pendingRefreshRoots.set(root.uuid(), root);

        if (this.refreshTimer !== null) return;
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = null;
            const roots = this.pendingRefreshRoots;
            this.pendingRefreshRoots = new Map();
            roots.forEach(pendingRoot => {
                // Gone or switched off since the change was noticed.
                if (pendingRoot.isDisposed && pendingRoot.isDisposed()) return;
                if (pendingRoot.isPhysicsEnabled && !pendingRoot.isPhysicsEnabled()) return;
                this.disposeByUuid(pendingRoot.uuid(), "rebuild");
                this.realizeSubtree(pendingRoot);
            });
        }, 0);
    }

    // A compound member moved or rotated (but did not change size). Only its
    // leaf transforms inside the already-built compound change, so instead of
    // rebuilding the owning body (which loses velocities and, for a member
    // animated every frame, churns the whole compound) send the new
    // root-relative placement of the member's leaves — and of every physics
    // descendant, which travels with it. Scale changes still go through
    // refreshOwningBody: leaf sizes are baked. A rebuild already pending for the
    // root picks the change up itself.
    updateCompoundMember(element: PhysicsElement): void {
        if (!Config.physics().enabled || !this.worker) return;

        // The solid body the member is welded to; for a trigger element that is the solid
        // root above it, whose solid descendants move with the trigger.
        const root = this.solidRootOf(element);
        if (!root || root === element || !this.elements.includes(root.uuid())) return;
        if (this.pendingRefreshRoots.has(root.uuid())) return;

        const rootBody = root.getBody();
        rootBody.updateWorldMatrix(true, true);
        const rootWorldPos = rootBody.getWorldPosition(new Vector3());
        const invRootQuat = rootBody.getWorldQuaternion(new Quaternion()).invert();

        // Siblings are measured out of each member's geometry exactly as at build
        // time, so the placement matches what a rebuild would have produced.
        const colliderBodies = [
            root,
            ...this.collectPhysicsSubtree(root),
            ...this.collectTriggers(root),
            ...this.collectDisabled(root),
        ].map(c => c.getBody());
        const moved = [
            ...(this.isSolidCollider(element) ? [element] : []),
            ...this.collectPhysicsSubtree(element),
        ].filter(member => (member.getPhysicsOptions() || {}).colliderType !== COLLIDER_TYPES.NONE);

        const children = moved
            .map(member => {
                const [shape] = this.buildCompoundShapes(
                    member,
                    rootWorldPos,
                    invRootQuat,
                    colliderBodies,
                );
                // A hull set with no usable hull has no leaves to move.
                if (!shape) return null;
                return {
                    uuid: member.uuid(),
                    localPosition: shape.localPosition,
                    localQuaternion: shape.localQuaternion,
                };
            })
            .filter(Boolean);

        if (children.length === 0) return;

        // The worker counts a moved member as a visitor: remember them, so one that
        // is destroyed can be reported even though it has no body of its own.
        children.forEach(child => this.movedMembers.set(child.uuid, root.uuid()));

        this.worker.postMessage({
            event: PHYSICS_EVENTS.ELEMENT.SET.CHILD_TRANSFORM,
            uuid: root.uuid(),
            children,
        });
    }

    // Realize physics for `element` after it is enabled at RUNTIME (not during
    // import, which batches everything through Importer.realizePhysics). The
    // element joins the world through its topmost physics root: nested under an
    // existing physics ancestor it becomes part of that compound; otherwise it
    // becomes its own root. Any bodies already realized inside that root's
    // subtree are torn down first so they are cleanly re-absorbed, then the whole
    // root is rebuilt through the same world-space path as import — so a
    // runtime-enabled collider aligns with its geometry regardless of scale,
    // rotation, offset, or nesting, exactly like an imported one.
    //
    // A trigger is the exception: it always is its own root. `previousRoot` is the
    // solid root the element belonged to before it became a trigger, if any.
    realizeElement(element: PhysicsElement, previousRoot: PhysicsElement | null = null): void {
        if (!Config.physics().enabled || !this.worker) return;

        if (this.isTriggerElement(element)) {
            // Solid bodies the element was part of, or now sits under, are stale: they
            // are built again without it. Dispose them before the trigger is added.
            const stale = new Map<string, PhysicsElement>();
            const owner = this.solidRootOf(element);
            [previousRoot, owner].forEach(root => {
                if (root && root !== element) stale.set(root.uuid(), root);
            });

            this.disposeByUuid(element.uuid(), "rebuild");
            stale.forEach(root => this.disposeByUuid(root.uuid(), "rebuild"));

            this.realizeSubtree(element);

            if (previousRoot === element) {
                this.collectRootsInSubtree(element).forEach(el => this.realizeSubtree(el));
            }
            stale.forEach(root => {
                if (this.isSolidCollider(root)) this.realizeSubtree(root);
            });
            return;
        }

        const root = this.topmostPhysicsRoot(element) || element;

        // Tear down every already-realized body in the root's subtree (the root's
        // own stale body, plus any independent bodies now folded into its
        // compound), then rebuild the root from the current hierarchy.
        this.realizedRootsInSubtree(root).forEach(el => this.disposeByUuid(el.uuid(), "rebuild"));
        this.disposeByUuid(root.uuid(), "rebuild");
        this.realizeSubtree(root);

        // Triggers below (their ignore list) and above (their measured size) changed.
        const triggers = this.collectTriggers(element);
        let ancestor = element.getParent ? element.getParent() : null;
        while (ancestor) {
            if (this.isTriggerElement(ancestor)) triggers.push(ancestor);
            ancestor = ancestor.getParent ? ancestor.getParent() : null;
        }
        triggers
            .filter(trigger => this.elements.includes(trigger.uuid()))
            .forEach(trigger => {
                this.disposeByUuid(trigger.uuid(), "rebuild");
                this.realizeSubtree(trigger);
            });
    }

    // Switch `element`'s collider off. `root` is the root of the body it belonged to
    // (its own uuid for a trigger), read before the element stopped being physics-enabled.
    // Things that were inside a trigger that is switched off leave; so does a switched-off
    // visitor. What stays is rebuilt without the element.
    disableElement(element: PhysicsElement, root: PhysicsElement | null, wasTrigger: boolean) {
        if (!Config.physics().enabled || !this.worker || !root) return;

        const uuid = element.uuid();
        this.pendingRefreshRoots.delete(uuid);

        if (wasTrigger) {
            this.disposeByUuid(uuid, "disable");
            return;
        }

        if (!this.elements.includes(root.uuid())) return;

        if (root === element) {
            // Its physics children lose the body they were welded to: each becomes
            // a body of its own.
            this.disposeByUuid(uuid, "disable");
            this.collectRootsInSubtree(element).forEach(el => this.realizeSubtree(el));
            return;
        }

        // A compound member: the rest of the compound is built again without it.
        if (this.movedMembers.has(uuid)) {
            this.movedMembers.delete(uuid);
            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.DISPOSE,
                uuid,
                reason: "disable",
            });
        }
        this.pendingRefreshRoots.delete(root.uuid());
        this.disposeByUuid(root.uuid(), "rebuild");
        this.realizeSubtree(root);
    }

    /**
     * Realize `element` as a trigger area: a collider things pass through. It gets
     * its own shapes (the same ones a solid collider would have), in its own world
     * frame, and is moved by `syncTriggers` when its world transform changes.
     */
    realizeTrigger(element: PhysicsElement): void {
        if (!Config.physics().enabled || !this.worker) return;
        if (this.hasElement(element)) return;

        const body = element.getBody();
        body.updateWorldMatrix(true, true);

        const position = body.getWorldPosition(new Vector3());
        const quaternion = body.getWorldQuaternion(new Quaternion());
        const scale = body.getWorldScale(new Vector3());
        const invQuaternion = quaternion.clone().invert();

        // Physics-enabled things below the trigger have their own colliders.
        const below = (root => {
            const found: PhysicsElement[] = [];
            const visit = el =>
                (el.children || []).forEach(child => {
                    if (child.isPhysicsEnabled && child.isPhysicsEnabled()) found.push(child);
                    visit(child);
                });
            visit(root);
            return found;
        })(element);
        const excluded = [element, ...below, ...this.collectDisabled(element)].map(el =>
            el.getBody(),
        );

        const shapes = this.buildCompoundShapes(element, position, invQuaternion, excluded);
        if (shapes.length === 0) return;

        // The bodies its ancestors belong to: a trigger doesn't report them as visitors.
        const ignore: string[] = [];
        let ancestor = element.getParent ? element.getParent() : null;
        while (ancestor) {
            if (this.isSolidCollider(ancestor)) ignore.push(ancestor.uuid());
            ancestor = ancestor.getParent ? ancestor.getParent() : null;
        }

        const transform = {
            position: { x: position.x, y: position.y, z: position.z },
            quaternion: { x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w },
            scale: { x: scale.x, y: scale.y, z: scale.z },
        };

        this.storeElement(element, element.getPhysicsOptions());
        this.triggerSent.set(element.uuid(), transform);

        this.worker.postMessage({
            event: PHYSICS_EVENTS.ADD.TRIGGER,
            uuid: element.uuid(),
            position: transform.position,
            quaternion: transform.quaternion,
            shapes,
            ignore,
        });
    }

    // Once per physics update: a trigger whose world position or rotation changed since
    // the last message moves in the worker too. This catches every way an element can
    // move (scripts, animations, a parent, a physics-driven parent). A changed world
    // scale needs new shapes, so that rebuilds the trigger instead.
    syncTriggers(): void {
        if (this.triggerSent.size === 0 || !this.worker) return;

        this.triggerSent.forEach((last, uuid) => {
            const element = Universe.getByUUID(uuid) as PhysicsElement;
            if (!element || this.pendingRefreshRoots.has(uuid)) return;

            const body = element.getBody();
            body.updateWorldMatrix(true, false);
            const position = body.getWorldPosition(new Vector3());
            const quaternion = body.getWorldQuaternion(new Quaternion());
            const scale = body.getWorldScale(new Vector3());

            if (!sameScale(scale, last.scale)) {
                this.scheduleRefresh(element);
                return;
            }

            if (sameVec(position, last.position) && sameQuat(quaternion, last.quaternion)) return;

            last.position = { x: position.x, y: position.y, z: position.z };
            last.quaternion = {
                x: quaternion.x,
                y: quaternion.y,
                z: quaternion.z,
                w: quaternion.w,
            };

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.SET.TRIGGER_TRANSFORM,
                uuid,
                position: last.position,
                quaternion: last.quaternion,
            });
        });
    }

    // Reconcile compound bodies after `element` was reparented away from
    // `oldParent`. A child leaving/joining a physics parent changes which
    // compound its collider belongs to, so we tear down the stale bodies on both
    // sides of the move and rebuild the affected roots from the current hierarchy.
    // No-op until physics is realized (e.g. during import), so import-time
    // parenting is unaffected.
    rebuildAfterReparent(element: PhysicsElement, oldParent: PhysicsElement): void {
        if (!Config.physics().enabled || !this.worker) return;
        // Nothing realized yet (e.g. mid-import, before realizePhysics runs) —
        // the final hierarchy will be realized in one pass, so stay out of it.
        if (this.elements.length === 0) return;

        const disposeUuids = new Set<string>();
        const realizeRoots = new Map();
        const wantRealize = el => {
            if (el && el.isPhysicsEnabled && el.isPhysicsEnabled()) {
                realizeRoots.set(el.uuid(), el);
            }
        };

        // Independent bodies that travelled inside the moved subtree are stale.
        this.realizedRootsInSubtree(element).forEach(el => disposeUuids.add(el.uuid()));

        // So are the triggers: their place, their ancestors' scale and the bodies
        // they ignore all changed.
        this.realizedTriggersInSubtree(element).forEach(el => disposeUuids.add(el.uuid()));
        this.collectTriggers(element, true).forEach(wantRealize);

        // The root of the position element left loses element's colliders.
        const oldRoot = oldParent ? this.solidRootOf(oldParent) : null;
        if (oldRoot) {
            disposeUuids.add(oldRoot.uuid());
            wantRealize(oldRoot);
        }

        // The root element landed under (inclusive of element) gains them; with no
        // physics umbrella, each physics root in the moved subtree stands alone.
        const newRoot = this.solidRootOf(element);
        if (newRoot) {
            disposeUuids.add(newRoot.uuid());
            wantRealize(newRoot);
        } else {
            this.collectRootsInSubtree(element).forEach(wantRealize);
        }

        // Dispose stale bodies first so realizeSubtree rebuilds from a clean slate.
        disposeUuids.forEach(uuid => this.disposeByUuid(uuid, "rebuild"));
        realizeRoots.forEach(el => this.realizeSubtree(el));
    }

    addVehicle(element: PhysicsElement, options?: Record<string, any>): void {
        if (Config.physics().enabled) {
            const uuid = element.uuid();
            const description = getBoxDescriptionForElement(element);

            this.storeElement(element, options);

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ADD.VEHICLE,
                uuid,
                ...description,
                ...options,
            });
        }
    }

    addModel(model: PhysicsElement, options?: Record<string, any>): void {
        if (Config.physics().enabled) {
            const uuid = model.uuid();
            const vertices: any[] = [];
            const matrices: any[] = [];
            const indexes: any[] = [];

            iterateGeometries(model.getBody(), {}, (vertexArray, matrixArray, indexArray) => {
                vertices.push(vertexArray);
                matrices.push(matrixArray);
                indexes.push(indexArray);
            });

            this.storeElement(model, options);

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ADD.MODEL,
                uuid,
                vertices,
                matrices,
                indexes,
                ...DEFAULT_DESCRIPTION,
                ...extractPositionAndQuaternion(model),
                ...options,
            });
        }
    }

    setLinearVelocity = (element: PhysicsElement, velocity: Vec3Like) => {
        // A trigger has no body to move: its element moves it (see syncTriggers).
        if (Config.physics().enabled && !this.isTriggerElement(element)) {
            const uuid = element.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.SET.LINEAR_VELOCITY,
                uuid,
                velocity,
            });
        }
    };

    setPosition = (element: PhysicsElement, position: Vec3Like) => {
        this.setElementPosition(element, position);
    };

    setElementPosition = (element: PhysicsElement, position: Vec3Like) => {
        // A trigger has no body to move: its element moves it (see syncTriggers).
        if (Config.physics().enabled && !this.isTriggerElement(element)) {
            const uuid = element.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.SET.POSITION,
                uuid,
                position,
            });
        }
    };

    setElementQuaternion = (element: PhysicsElement, quaternion: QuaternionLike) => {
        // A trigger has no body to move: its element moves it (see syncTriggers).
        if (Config.physics().enabled && !this.isTriggerElement(element)) {
            const uuid = element.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.SET.QUATERNION,
                uuid,
                quaternion,
            });
        }
    };

    resetElement = (element: PhysicsElement, position: Vec3Like, quaternion: QuaternionLike) => {
        // A trigger has no body to move: its element moves it (see syncTriggers).
        if (Config.physics().enabled && !this.isTriggerElement(element)) {
            const uuid = element.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.RESET,
                uuid,
                position,
                quaternion,
            });
        }
    };

    setVehiclePosition = (vehicle: PhysicsElement, { x, y, z }: Vec3Like) => {
        if (Config.physics().enabled) {
            const uuid = vehicle.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.VEHICLE.SET.POSITION,
                uuid,
                position: { x, y, z },
            });
        }
    };

    setVehicleQuaternion = (vehicle: PhysicsElement, { x, y, z, w }: QuaternionLike) => {
        if (Config.physics().enabled) {
            const uuid = vehicle.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.VEHICLE.SET.QUATERNION,
                uuid,
                quaternion: { x, y, z, w },
            });
        }
    };

    resetVehicle = (vehicle: PhysicsElement, position: Vec3Like, quaternion: QuaternionLike) => {
        if (Config.physics().enabled) {
            const uuid = vehicle.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.VEHICLE.RESET,
                uuid,
                quaternion: {
                    x: quaternion.x,
                    y: quaternion.y,
                    z: quaternion.z,
                    w: quaternion.w,
                },
                position: {
                    x: position.x,
                    y: position.y,
                    z: position.z,
                },
            });
        }
    };

    applyImpulse = (element: PhysicsElement, impulse: Vec3Like) => {
        // A trigger has no body to move: its element moves it (see syncTriggers).
        if (Config.physics().enabled && !this.isTriggerElement(element)) {
            const uuid = element.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.APPLY.IMPULSE,
                uuid,
                impulse,
            });
        }
    };

    updateBodyState(element: PhysicsElement, state: any): void {
        // A trigger has no body to move: its element moves it (see syncTriggers).
        if (Config.physics().enabled && !this.isTriggerElement(element)) {
            const uuid = element.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.ELEMENT.UPDATE,
                uuid,
                state,
            });
        }
    }

    explosion = (element: PhysicsElement, strength: number, radius: number) => {
        if (Config.physics().enabled) {
            const uuid = element.uuid();

            this.worker.postMessage({
                event: PHYSICS_EVENTS.EFFECTS.EXPLOSION,
                uuid,
                strength,
                radius,
            });
        }
    };
}

export { PHYSICS_EVENTS, PHYSICS_CONSTANTS, physicsUtils };

export default new Physics();
