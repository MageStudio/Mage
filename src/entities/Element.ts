import { Mesh, RepeatWrapping, Raycaster, Color, Vector3, sRGBEncoding } from "three";
import type { AnimationAction, Box3, Material, Object3D, Side, Sphere, Vector2 } from "three";

import Entity from "../entities/Entity";
import type {
    EntityOptions,
    EntityJSON,
    SetBodyOptions,
    Vector3Like,
    QuaternionLike,
} from "../entities/Entity";
import type { TweenOptions } from "../lib/easing";
import { ENTITY_TYPES, ENTITY_EVENTS } from "../entities/constants";

import {
    ELEMENT_NOT_SET,
    ANIMATION_HANDLER_NOT_FOUND,
    ELEMENT_SET_COLOR_MISSING_COLOR,
    ELEMENT_MATERIAL_NO_SUPPORT_FOR_TEXTURE,
    DEPRECATIONS,
    ELEMENT_SET_REFLECTIVITY_MISSING_VALUE,
    ELEMENT_SET_REFRACTION_RATIO_MISSING_VALUE,
} from "../lib/messages";
import Images from "../images/Images";
import AnimationHandler from "./animations/AnimationHandler";
import type { AnimationId, PlayAnimationOptions } from "./animations/AnimationHandler";
import Config from "../core/config";
import Scene from "../core/Scene";
import {
    COLLISION_EVENT,
    MATERIALS,
    MATERIAL_PROPERTIES_DEFAULT_VALUES,
    MATERIAL_PROPERTIES_MAP,
    PROPERTIES,
    TEXTURES,
} from "../lib/constants";
import Universe from "../core/universe";
import Physics from "../physics";
import {
    COLLIDER_TYPES,
    DEFAULT_ANGULAR_VELOCITY,
    DEFAULT_LINEAR_VELOCITY,
    TRIGGER_COLLIDER_TYPES,
} from "../physics/constants";

import {
    extractBoundingBox,
    extractBiggestBoundingBox,
    extractBoundingSphere,
    extractBiggestBoundingSphere,
    parseBoundingBoxSize,
    getWorldBoundingBoxSize,
    getWorldBoundingSphereRadius,
} from "../physics/utils";

import { clamp } from "../lib/math";
import {
    replaceMaterialByName,
    hasMaterial,
    hasGeometry,
    disposeTextures,
    disposeMaterial,
    disposeGeometry,
    setUpLightsAndShadows,
    applyMaterialChange,
    extractMaterialProperty,
} from "../lib/meshUtils";
import { releaseSharedResources } from "../lib/sharedResources";
import { isTextureMapAllowedForMaterial } from "../materials/helpers";
import { generateRandomName } from "../lib/uuid";
import { populateMap, serializeMap } from "../lib/map";

const COLLIDER_TAG = "collider";
const DEFAULT_COLLIDER_OFFSET = { x: 0, y: 0, z: 0 };
// Options accepted by every Element. Mesh primitives (Box, Sphere...) pass their geometry
// arguments through here too; material options are forwarded to the THREE material.
export interface ElementOptions extends EntityOptions {
    geometry?: any;
    material?: any;
    body?: Object3D;
    // false skips the light/shadow setup done when the body is created
    shadowsEnabled?: boolean;
    // false keeps the body out of the Universe lookup
    addUniverse?: boolean;
}

export interface PhysicsOptions {
    applyPhysicsUpdate?: boolean;
    mass?: number;
    colliderType?: string;
    collisionVariant?: string;
    // A trigger area: things pass through, scripts hear enter and leave events.
    trigger?: boolean;
    [key: string]: any;
}

export interface EnablePhysicsOptions extends PhysicsOptions {
    // record the intent only; Physics.realizeSubtree builds the body later (used on import)
    deferPhysics?: boolean;
}

export interface ColliderSize {
    width?: number;
    height?: number;
    length?: number;
    radius?: number;
}

export interface CollisionHull {
    points: number[];
}

export interface RayColliderVector {
    type: string;
    vector: Vector3;
}

export interface RayColliderOptions {
    near?: number;
    far?: number;
    debug?: boolean;
    offset?: Vector3Like;
}

export interface RayCollider {
    type: string;
    ray: Raycaster;
    helper: any;
    offset: { x: number; y: number; z: number };
}

export interface RayCollision {
    collisions: { distance: number; body: any }[];
    type: string;
}

export interface TextureOptions {
    repeat?: { x: number; y: number };
    offset?: { x: number; y: number };
    wrap?: number;
    wrapS?: number;
    wrapT?: number;
    assetPath?: string;
    [key: string]: any;
}

export interface TextureRecord {
    id: string;
    options: TextureOptions;
    assetPath?: string;
}

// A THREE.Color, anything THREE.Color accepts, or a plain { r, g, b } object.
export type ColorInput = Color | string | number | { r: number; g: number; b: number };

export interface SetNameOptions {
    // dispose and re-add the body so lookups use the new name
    replace?: boolean;
}

const DEFAULT_PHYSICS_OPTIONS: PhysicsOptions = {
    applyPhysicsUpdate: true,
    mass: 0,
    colliderType: "BOX",
};

export default class Element extends Entity {
    declare options: ElementOptions;
    declare textures: Map<string, TextureRecord>;
    declare opacity: number;
    declare physicsOptions: PhysicsOptions;
    declare physicsState: Map<string, any>;
    declare colliders: RayCollider[];
    declare collisionsEnabled: boolean;
    declare animationHandler: AnimationHandler | undefined;
    declare animations: any[];
    declare geometry: any;
    declare material: any;
    declare boundingBox: Box3;
    declare boundingSphere: Sphere;
    declare armature: Object3D;
    declare collisionVariants: Record<string, CollisionHull[]>;
    declare _physicsEnabled: boolean;
    // true after disablePhysics(), until physics is enabled again
    declare _physicsDisabled: boolean;
    declare angularVelocity: { x: number; y: number; z: number };
    declare linearVelocity: { x: number; y: number; z: number };
    declare materialType: string;
    // True once the author picks a material type with setMaterialFromName. Until then
    // materialType is only a default label and the real materials come from the model file.
    declare materialTypeChosen: boolean;

    constructor(options: ElementOptions = {}) {
        super(options);

        const {
            name = generateRandomName(this.constructor.name),
            geometry,
            material,
            body,
        } = options;

        this.textures = new Map();
        this.opacity = 1;
        this.extendOptions({ name });

        this.physicsOptions = DEFAULT_PHYSICS_OPTIONS;
        this.physicsState = new Map();

        this.setBody({ geometry, material, body });

        this.colliders = [];
        this.collisionsEnabled = true;

        this.animationHandler = undefined;
        this.animations = [];

        this.materialTypeChosen = false;
        this.setMaterialType();
        this.setEntityType(ENTITY_TYPES.MESH.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.MESH.SUBTYPES.DEFAULT);
    }

    setBody({ body, geometry, material }: SetBodyOptions): void {
        if (body) {
            this.body = body;
        } else if (geometry && material) {
            this.geometry = geometry;
            this.material = material;
            this.body = new Mesh(this.geometry, this.material);
        }

        if (this.hasBody()) {
            this.postBodyCreation();
            this.addToScene();
        }
    }

    evaluateBoundingBox(): void {
        if (hasGeometry(this.getBody())) {
            this.boundingBox = extractBoundingBox(this.getBody());
        } else {
            this.boundingBox = extractBiggestBoundingBox(this.getBody());
        }
    }

    evaluateBoundingSphere(): void {
        if (hasGeometry(this.getBody())) {
            this.boundingSphere = extractBoundingSphere(this.getBody());
        } else {
            this.boundingSphere = extractBiggestBoundingSphere(this.getBody());
        }
    }

    postBodyCreation(): void {
        const { name, shadowsEnabled = true } = this.options;

        this.evaluateBoundingBox();
        this.evaluateBoundingSphere();

        this.setName(name);

        if (shadowsEnabled) {
            setUpLightsAndShadows(this.getBody());
        }
    }

    getComputedColliderSize(): ColliderSize {
        const result: ColliderSize = {};

        try {
            const body = this.getBody();
            const worldSize = body ? getWorldBoundingBoxSize(body) : null;

            if (worldSize) {
                result.width = parseFloat(worldSize.width.toFixed(3));
                result.height = parseFloat(worldSize.height.toFixed(3));
                result.length = parseFloat(worldSize.length.toFixed(3));
                result.radius = parseFloat(getWorldBoundingSphereRadius(body).toFixed(3));
            } else if (this.boundingBox) {
                const size = parseBoundingBoxSize(this.boundingBox);
                const scale = this.getScale();
                result.width = parseFloat((size.x * scale.x).toFixed(3));
                result.height = parseFloat((size.y * scale.y).toFixed(3));
                result.length = parseFloat((size.z * scale.z).toFixed(3));
            }

            if (result.radius == null && this.boundingSphere) {
                result.radius = parseFloat(this.boundingSphere.radius.toFixed(3));
            }
        } catch {
            // bounding box/sphere not yet available
        }

        return result;
    }

    addToScene(): void {
        const { addUniverse = true } = this.options;

        if (this.hasBody()) {
            Scene.add(this.getBody(), this, addUniverse);
        } else {
            console.warn(ELEMENT_NOT_SET);
        }
    }

    setName(name: string, { replace = false }: SetNameOptions = {}): void {
        const oldName = this.name;
        super.setName(name);

        if (this.hasBody()) {
            if (replace) this.dispose();

            this.body.name = name;
            Universe.updateNameIndex(this.uuid(), oldName, name);

            if (replace) this.addToScene();
        }
    }

    toggleShadows(flag = false): void {
        if (this.isModel()) {
            this.getBody().castShadow = flag;
            this.getBody().receiveShadow = flag;

            this.getBody().traverse((child: any) => {
                child.castShadow = flag;
                child.receiveShadow = flag;
            });
        }
    }

    /**
     * TODO: the entire animation system needs to be a component
     * e.g.
     *
     * const animationComponent = new AnimationComponent();
     * element.addComponent(animationComponent);
     *
     * element.getComponent("animation").play("animationId");
     */

    setArmature(armature: Object3D): void {
        this.armature = armature;

        Scene.add(this.armature, null, false);
    }

    addAnimationHandler(animations: any[] = []): void {
        this.animations = animations;
        this.animationHandler = new AnimationHandler(this.getBody(), animations);
        this.addAnimationHandlerListeners();
    }

    handleAnimationHandlerEvents = (e: any): void => {
        this.dispatchEvent(e);
    };

    addAnimationHandlerListeners(): void {
        this.animationHandler.addEventListener(
            ENTITY_EVENTS.ANIMATION.LOOP,
            this.handleAnimationHandlerEvents,
        );
        this.animationHandler.addEventListener(
            ENTITY_EVENTS.ANIMATION.FINISHED,
            this.handleAnimationHandlerEvents,
        );
    }

    removeAnimationHandlerListeners(): void {
        this.animationHandler.removeEventListener(
            ENTITY_EVENTS.ANIMATION.LOOP,
            this.handleAnimationHandlerEvents,
        );
        this.animationHandler.removeEventListener(
            ENTITY_EVENTS.ANIMATION.FINISHED,
            this.handleAnimationHandlerEvents,
        );
    }

    hasAnimationHandler(): boolean {
        return !!this.animationHandler;
    }

    hasAnimations(): boolean {
        return !!this.animations.length;
    }

    playAnimation(id: AnimationId, options: PlayAnimationOptions = {}): void {
        if (!this.hasAnimations()) return;

        if (this.hasAnimationHandler()) {
            this.animationHandler.playAnimation(id, options);
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
        }
    }

    stopAllAnimations(): void {
        if (!this.hasAnimations()) return;

        if (this.hasAnimationHandler()) {
            this.animationHandler.stopAll();
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
        }
    }

    stopCurrentAnimation(): void {
        if (!this.hasAnimations()) return;

        if (this.hasAnimationHandler()) {
            this.animationHandler.stopCurrentAnimation();
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
        }
    }

    getAvailableAnimations(): string[] {
        if (!this.hasAnimations()) return [];

        if (this.hasAnimationHandler()) {
            return this.animationHandler.getAvailableAnimations();
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
        }

        return [];
    }

    /**
     * Crossfade from current animation to a new animation
     * @param {string|number} id - Target animation name or index
     * @param {Object} options - Blend options
     * @param {number} options.blendDuration - Duration of the crossfade (default: 0.3)
     * @param {number} options.loop - Loop mode (LoopRepeat, LoopOnce)
     * @param {number} options.timeScale - Playback speed (1 = normal)
     * @param {boolean} options.warp - Whether to warp time scales during blend
     */
    crossFadeTo(
        id: AnimationId,
        options: PlayAnimationOptions = {},
    ): AnimationAction | null | undefined {
        if (!this.hasAnimations()) return;

        if (this.hasAnimationHandler()) {
            return this.animationHandler.crossFadeTo(id, options);
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
        }
    }

    /**
     * Stop an animation. If no id is provided, stops the current animation.
     * @param {string|number} [id] - Animation name or index (optional)
     * @param {number} fadeOutDuration - Duration to fade out (0 for immediate)
     */
    stopAnimation(id: AnimationId, fadeOutDuration = 0): void {
        if (!this.hasAnimations()) return;

        if (this.hasAnimationHandler()) {
            // If no id provided, stop the current animation
            if (id === undefined || id === null) {
                this.animationHandler.stopCurrentAnimation();
            } else {
                this.animationHandler.stopAnimation(id, fadeOutDuration);
            }
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
        }
    }

    /**
     * Set the weight of an animation for layered blending
     * @param {string|number} id - Animation name or index
     * @param {number} weight - Weight value (0-1)
     * @param {number} fadeDuration - Optional fade duration
     */
    setAnimationWeight(id: AnimationId, weight: number, fadeDuration = 0): void {
        if (!this.hasAnimations()) return;

        if (this.hasAnimationHandler()) {
            this.animationHandler.setAnimationWeight(id, weight, fadeDuration);
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
        }
    }

    /**
     * Set the playback speed of an animation
     * @param {string|number} id - Animation name or index
     * @param {number} timeScale - Speed multiplier (1 = normal, 2 = double speed)
     */
    setAnimationTimeScale(id: AnimationId, timeScale: number): void {
        if (!this.hasAnimations()) return;

        if (this.hasAnimationHandler()) {
            this.animationHandler.setAnimationTimeScale(id, timeScale);
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
        }
    }

    /**
     * Get the duration of an animation clip
     * @param {string|number} id - Animation name or index
     * @returns {number} Duration in seconds
     */
    getAnimationDuration(id: AnimationId): number {
        if (!this.hasAnimations()) return 0;

        if (this.hasAnimationHandler()) {
            return this.animationHandler.getAnimationDuration(id);
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
            return 0;
        }
    }

    /**
     * Check if a specific animation is currently playing
     * @param {string|number} id - Animation name or index
     * @returns {boolean}
     */
    isAnimationPlaying(id: AnimationId): boolean {
        if (!this.hasAnimations()) return false;

        if (this.hasAnimationHandler()) {
            return this.animationHandler.isAnimationPlaying(id);
        } else {
            console.warn(ANIMATION_HANDLER_NOT_FOUND);
            return false;
        }
    }

    /**
     * TODO: the entire physics system needs to be a component
     * e.g.
     *
     * const physicscomponent = new PhysicsComponent();
     * element.addComponent(physicscomponent);
     *
     * element.getComponent("physics").play("animationId");
     */

    setPhysicsOptions({
        applyPhysicsUpdate = true,
        ...rest
    }: PhysicsOptions = DEFAULT_PHYSICS_OPTIONS): void {
        const parsedOptions = {
            applyPhysicsUpdate,
            ...rest,
        };
        this.physicsOptions = parsedOptions;
    }

    /**
     * Precomputed convex hull sets for this element's source asset, keyed by
     * variant name. Generated in the editor and loaded with the model, so a
     * concave shape can be represented by several convex pieces without
     * decomposing anything at runtime.
     * @param {object} variants - { [variant]: Array<{ points: number[] }> }
     */
    setCollisionVariants(variants: Record<string, CollisionHull[]> = {}): void {
        this.collisionVariants = variants;
    }

    /**
     * Hulls for the variant this element is configured to use.
     *
     * Returns null when the element has no variant selected, names one that was
     * never generated, or the asset carries none — all of which mean "fall back
     * to the single hull the engine computes from the mesh".
     * @returns {Array<{points: number[]}>|null}
     */
    getCollisionHulls(): CollisionHull[] | null {
        const variant = this.getPhysicsOptions("collisionVariant");
        if (!variant || !this.collisionVariants) return null;

        const hulls = this.collisionVariants[variant];
        if (Array.isArray(hulls) && hulls.length) return hulls;

        // Selected a variant this element does not have. The collider silently
        // becomes a single computed hull, so say which names ARE available —
        // that is the difference between "wrong name" and "never loaded".
        console.warn(
            `[Mage] Element "${this.uuid()}" wants collision variant "${variant}", ` +
                `but has: ${Object.keys(this.collisionVariants).join(", ") || "(none)"}. ` +
                `Falling back to a computed hull.`,
        );
        return null;
    }

    getPhysicsOptions(option?: string): any {
        return option ? this.physicsOptions[option] : this.physicsOptions;
    }

    setPhysicsState({ dt: _dt, event: _event, ...data }: Record<string, any> = {}): void {
        populateMap(this.physicsState, data);
    }

    getPhysicsState(key?: string): any {
        return key ? this.physicsState.get(key) : this.physicsState;
    }

    /**
     * Enable physics. The options replace the stored ones; called with no arguments after
     * `disablePhysics()`, it reuses the options stored at that time instead. A first-time
     * call with no arguments uses the defaults.
     */
    enablePhysics(options?: EnablePhysicsOptions): void {
        const reuse = options === undefined && this._physicsDisabled;
        this._physicsDisabled = false;
        const { deferPhysics = false, ...physicsOptions } = reuse
            ? { ...this.physicsOptions }
            : options || {};
        // The solid body this element belonged to, in case it now becomes a trigger.
        const previousRoot =
            this.isPhysicsEnabled() && !this.isTrigger() ? Physics.topmostPhysicsRoot(this) : null;
        this.setPhysicsOptions(physicsOptions);
        this._physicsEnabled = true;

        // During import (deferPhysics) the scene hierarchy isn't wired up yet, so
        // we only record the intent here. Physics.realizeSubtree then builds one
        // body per physics subtree — a compound of a parent plus its rigidly
        // attached (scene-graph child) colliders — once parenting is complete.
        // Direct runtime calls realize immediately through the SAME world-space
        // path (realizeElement → realizeSubtree), so a runtime-enabled collider
        // is placed and sized identically to an imported one.
        if (!deferPhysics && Config.physics().enabled) {
            Physics.realizeElement(this, previousRoot);
        }
    }

    /**
     * Switch this element's collider off. Visuals, children and physics options stay as
     * they are, so `enablePhysics()` can switch it on again. What was inside a trigger
     * leaves it, a disabled element that was inside a trigger leaves too, and the
     * compound the element belonged to is rebuilt without it. Does nothing when physics
     * is not enabled on this element.
     */
    disablePhysics(): void {
        if (!this.isPhysicsEnabled()) return;

        const wasTrigger = this.isTrigger();
        const root = Physics.topmostPhysicsRoot(this);

        this._physicsEnabled = false;
        this._physicsDisabled = true;

        Physics.disableElement(this, root, wasTrigger);
    }

    isPhysicsEnabled(): boolean {
        return !!this._physicsEnabled;
    }

    /**
     * True when this element is a trigger area: physics is enabled, the `trigger`
     * option is on and the collider is a box, a sphere or a model shape (no collider
     * type means box). With any other collider the option has no effect.
     */
    isTrigger(): boolean {
        if (!this.isPhysicsEnabled()) return false;

        const { trigger, colliderType = COLLIDER_TYPES.BOX } = this.physicsOptions || {};

        return !!trigger && TRIGGER_COLLIDER_TYPES.includes(colliderType);
    }

    // Reparenting changes which compound body a collider belongs to (a child
    // welded to a kinematic floor vs. standing on its own). Reconcile physics
    // after the scene-graph move so the departed/arrived collider is rebuilt
    // rather than left stale in its former parent's compound.
    reparent(newParent: Entity | null): this {
        const oldParent = this.getParent();
        const result = super.reparent(newParent);
        Physics.rebuildAfterReparent(this, oldParent);
        return result;
    }

    getAngularVelocity(): { x: number; y: number; z: number } {
        return this.angularVelocity || DEFAULT_ANGULAR_VELOCITY;
    }

    setAngularVelocity(velocity: Vector3Like): void {
        const numericVelocity = {
            x: Number(velocity?.x) || 0,
            y: Number(velocity?.y) || 0,
            z: Number(velocity?.z) || 0,
        };
        this.angularVelocity = numericVelocity;
        console.warn("[Mage] setAngularVelocity: Physics.setAngularVelocity not yet implemented");
    }

    getLinearVelocity(): { x: number; y: number; z: number } {
        return this.linearVelocity || DEFAULT_LINEAR_VELOCITY;
    }

    setLinearVelocity(velocity: Vector3Like): void {
        const numericVelocity = {
            x: Number(velocity?.x) || 0,
            y: Number(velocity?.y) || 0,
            z: Number(velocity?.z) || 0,
        };
        this.linearVelocity = numericVelocity;
        Physics.setLinearVelocity(this, numericVelocity);
    }

    hasRayColliders = (): boolean => this.colliders.length > 0;

    areCollisionsEnabled = (): boolean => this.collisionsEnabled;

    enableCollisions = (): boolean => (this.collisionsEnabled = true);
    disableCollisions = (): boolean => (this.collisionsEnabled = false);

    updateRayColliders = (): void => {
        this.colliders.forEach(({ ray, helper, offset = DEFAULT_COLLIDER_OFFSET }) => {
            const position = this.body.position
                .clone()
                .add(new Vector3(offset.x, offset.y, offset.z));

            if (helper) {
                helper.updatePoints(this.getPointsFromRayCollider(ray, position));
            }

            ray.ray.origin.copy(position);
        });
    };

    getPointsFromRayCollider = (ray: Raycaster, position: Vector3): Vector3[] => {
        const origin = position.clone();
        const end = origin.clone().add(ray.ray.direction.clone().multiplyScalar(ray.far));
        //ray.ray.direction.clone().multiplyScalar(ray.far);

        return [origin, end];
    };

    //TODO: ray colliders need refactoring
    createRayColliderFromVector = (
        { type, vector }: RayColliderVector,
        near: number,
        far: number,
        offset: Vector3Like,
        _debug?: boolean,
    ): RayCollider => {
        const parsedOffset = {
            ...DEFAULT_COLLIDER_OFFSET,
            ...offset,
        };

        const position = this.body.position
            .clone()
            .add(new Vector3(parsedOffset.x, parsedOffset.y, parsedOffset.z));

        const ray = new Raycaster(position, vector, near, far);

        let helper;
        // if (debug) {
        //     const points = this.getPointsFromRayCollider(ray, position);
        //     helper = new Line(points);
        //     helper.addTag(COLLIDER_TAG);
        //     helper.setColor(COLLIDER_COLOR);
        //     helper.setThickness(4);
        // }

        // @ts-expect-error TODO(ts): compares the type string with the ENTITY_TYPES.SPRITE object, so this is always false
        if (this.getEntityType() === ENTITY_TYPES.SPRITE) {
            ray.setFromCamera(position, Scene.getCameraBody());
        }

        return {
            type,
            ray,
            helper,
            offset: parsedOffset,
        };
    };

    setColliders = (
        vectors: RayColliderVector[] = [],
        options: RayColliderOptions[] = [],
    ): void => {
        const colliders = vectors.map((vector, i) => {
            const {
                near = 0,
                far = 10,
                debug = false,
                offset = DEFAULT_COLLIDER_OFFSET,
            } = options[i];
            return this.createRayColliderFromVector(vector, near, far, offset, debug);
        });

        this.colliders = [...this.colliders, ...colliders];
    };

    checkRayCollider = ({ ray, type }: RayCollider): RayCollision => {
        const mapCollision = (collision: any) => {
            const { distance, object } = collision;
            const { uuid } = object;

            return {
                distance,
                body: Universe.getByUUID(uuid),
            };
        };

        const collisions = ray
            .intersectObjects(Scene.scene.children)
            .filter(collision => collision.object.uuid !== this.uuid())
            .map(mapCollision)
            .filter(({ body }) => !body.hasTag(COLLIDER_TAG));

        return {
            collisions,
            type,
        };
    };

    checkCollisions = (): RayCollision[] => {
        const collisions: RayCollision[] = [];
        this.colliders.forEach(collider => {
            const collision = this.checkRayCollider(collider);

            if (collision) {
                collisions.push(collision);
            }
        });

        if (collisions.length) {
            this.dispatchEvent({
                type: COLLISION_EVENT,
                collisions,
            });
        }

        return collisions;
    };

    isCollidingOnDirection(direction: string): RayCollision {
        const collider = this.colliders.filter(({ type }) => type === direction)[0];
        const emptyCollision = {
            collisions: [],
            type: direction,
        };

        return collider ? this.checkRayCollider(collider) : emptyCollision;
    }

    setGeometryRotation(rotation: Vector3Like = {}): void {
        const x = Number(rotation?.x) || 0;
        const y = Number(rotation?.y) || 0;
        const z = Number(rotation?.z) || 0;

        if (x !== 0) {
            this.getBody().geometry.rotateX(x);
        }

        if (y !== 0) {
            this.getBody().geometry.rotateY(y);
        }

        if (z !== 0) {
            this.getBody().geometry.rotateZ(z);
        }
    }

    setColor(
        color: ColorInput = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.COLOR] as string,
    ): void {
        const _setColor = material => {
            if (
                color &&
                typeof color === "object" &&
                "r" in color &&
                "g" in color &&
                "b" in color
            ) {
                material.color.setRGB(color.r, color.g, color.b);
            } else {
                material.color = new Color(color as Color | string | number);
            }
        };
        if (color) {
            applyMaterialChange(this.getBody(), _setColor);
        } else {
            console.warn(ELEMENT_SET_COLOR_MISSING_COLOR);
        }
    }

    getColor(): Color {
        return extractMaterialProperty(this.getBody(), PROPERTIES.COLOR);
    }

    setFog(enabled = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.FOG]): void {
        const _setFog = material => (material[PROPERTIES.FOG] = enabled);
        applyMaterialChange(this.getBody(), _setFog);
    }

    getFog(): boolean {
        return extractMaterialProperty(this.getBody(), PROPERTIES.FOG);
    }

    setReflectivity(value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.REFLECTIVITY]): void {
        const numericValue = Number(value) || 0;
        const _setReflectivity = material => (material[PROPERTIES.REFLECTIVITY] = numericValue);
        if (value != undefined) {
            applyMaterialChange(this.getBody(), _setReflectivity);
        } else {
            console.warn(ELEMENT_SET_REFLECTIVITY_MISSING_VALUE);
        }
    }

    getReflectivity(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.REFLECTIVITY);
    }

    setRefractionRatio(
        value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.REFRACTION_RATIO],
    ): void {
        const numericValue = Number(value) || 0;
        const _setRefractionRatio = material =>
            (material[PROPERTIES.REFRACTION_RATIO] = numericValue);
        if (value != undefined) {
            applyMaterialChange(this.getBody(), _setRefractionRatio);
        } else {
            console.warn(ELEMENT_SET_REFRACTION_RATIO_MISSING_VALUE);
        }
    }

    getRefractionRatio(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.REFRACTION_RATIO);
    }

    setDepthWrite(flag = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.DEPTH_WRITE]): void {
        const _setDepthWrite = material => (material[PROPERTIES.DEPTH_WRITE] = flag);
        applyMaterialChange(this.getBody(), _setDepthWrite);
    }

    getDepthWrite(): boolean {
        return extractMaterialProperty(this.getBody(), PROPERTIES.DEPTH_WRITE);
    }

    setDepthTest(flag = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.DEPTH_TEST]): void {
        const _setDepthTest = material => (material[PROPERTIES.DEPTH_TEST] = flag);
        applyMaterialChange(this.getBody(), _setDepthTest);
    }

    getDepthTest(): boolean {
        return extractMaterialProperty(this.getBody(), PROPERTIES.DEPTH_TEST);
    }

    setCombine(value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.COMBINE]): void {
        const _setCombine = material => (material[PROPERTIES.COMBINE] = value);
        applyMaterialChange(this.getBody(), _setCombine);
    }

    getCombine(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.COMBINE);
    }

    setFlatShading(flag = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.FLAT_SHADING]): void {
        const _setFlatShading = material => (material[PROPERTIES.FLAT_SHADING] = flag);
        applyMaterialChange(this.getBody(), _setFlatShading);
    }

    getFlatShading(): boolean {
        return extractMaterialProperty(this.getBody(), PROPERTIES.FLAT_SHADING);
    }

    setShininess(value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.SHININESS]): void {
        const numericValue = Number(value) || 0;
        const _setShininess = material => (material[PROPERTIES.SHININESS] = numericValue);
        applyMaterialChange(this.getBody(), _setShininess);
    }

    getShininess(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.SHININESS);
    }

    setSpecularColor(
        color: ColorInput = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.SPECULAR] as string,
    ): void {
        const _setSpecularColor = material => {
            if (
                color &&
                typeof color === "object" &&
                "r" in color &&
                "g" in color &&
                "b" in color
            ) {
                if (!material[PROPERTIES.SPECULAR]) {
                    material[PROPERTIES.SPECULAR] = new Color();
                }
                material[PROPERTIES.SPECULAR].setRGB(color.r, color.g, color.b);
            } else {
                material[PROPERTIES.SPECULAR] = new Color(color as Color | string | number);
            }
        };
        applyMaterialChange(this.getBody(), _setSpecularColor);
    }

    getSpecularColor(): Color {
        return extractMaterialProperty(this.getBody(), PROPERTIES.SPECULAR);
    }

    setNormalScale(
        normalScale = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.NORMAL_SCALE],
    ): void {
        const _setNormalScale = material => (material[PROPERTIES.NORMAL_SCALE] = normalScale);
        applyMaterialChange(this.getBody(), _setNormalScale);
    }

    getNormalScale(): Vector2 {
        return extractMaterialProperty(this.getBody(), PROPERTIES.NORMAL_SCALE);
    }

    setMetalness(value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.METALNESS]): void {
        const numericValue = Number(value) || 0;
        const _setMetalness = material => (material[PROPERTIES.METALNESS] = numericValue);
        applyMaterialChange(this.getBody(), _setMetalness);
    }

    getMetalness(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.METALNESS);
    }

    setRoughness(value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.ROUGHNESS]): void {
        const numericValue = Number(value) || 0;
        const _setRoughness = material => (material[PROPERTIES.ROUGHNESS] = numericValue);
        applyMaterialChange(this.getBody(), _setRoughness);
    }

    getRoughness(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.ROUGHNESS);
    }

    setEmissive(
        value: ColorInput = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.EMISSIVE] as string,
    ): void {
        const _setEmissive = material => {
            if (
                value &&
                typeof value === "object" &&
                "r" in value &&
                "g" in value &&
                "b" in value
            ) {
                if (!material[PROPERTIES.EMISSIVE]) {
                    material[PROPERTIES.EMISSIVE] = new Color();
                }
                material[PROPERTIES.EMISSIVE].setRGB(value.r, value.g, value.b);
            } else {
                material[PROPERTIES.EMISSIVE] = new Color(value as Color | string | number);
            }
        };
        applyMaterialChange(this.getBody(), _setEmissive);
    }

    getEmissive(): Color {
        return extractMaterialProperty(this.getBody(), PROPERTIES.EMISSIVE);
    }

    setEmissiveIntensity(
        value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.EMISSIVE_INTENSITY],
    ): void {
        const numericValue = Number(value) || 0;
        const _setEmissiveIntensity = material =>
            (material[PROPERTIES.EMISSIVE_INTENSITY] = numericValue);
        applyMaterialChange(this.getBody(), _setEmissiveIntensity);
    }

    getEmissiveIntensity(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.EMISSIVE_INTENSITY);
    }

    setLightMapIntensity(
        value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.LIGHT_MAP_INTENSITY],
    ): void {
        const numericValue = Number(value) || 0;
        const _setLightMapIntensity = material =>
            (material[PROPERTIES.LIGHT_MAP_INTENSITY] = numericValue);
        applyMaterialChange(this.getBody(), _setLightMapIntensity);
    }

    getLightMapIntensity(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.LIGHT_MAP_INTENSITY);
    }

    setAOMapIntensity(
        value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.AO_MAP_INTENSITY],
    ): void {
        const numericValue = Number(value) || 0;
        const _setAOMapIntensity = material =>
            (material[PROPERTIES.AO_MAP_INTENSITY] = numericValue);
        applyMaterialChange(this.getBody(), _setAOMapIntensity);
    }

    getAOMapIntensity(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.AO_MAP_INTENSITY);
    }

    setAoMapIntensity(
        value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.AO_MAP_INTENSITY],
    ): void {
        const numericValue = Number(value) || 0;
        const _setAoMapIntensity = material =>
            (material[PROPERTIES.AO_MAP_INTENSITY] = numericValue);
        applyMaterialChange(this.getBody(), _setAoMapIntensity);
    }

    setEnvMapIntensity(
        value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.ENV_MAP_INTENSITY],
    ): void {
        const numericValue = Number(value) || 0;
        const _setEnvMapIntensity = material =>
            (material[PROPERTIES.ENV_MAP_INTENSITY] = numericValue);
        applyMaterialChange(this.getBody(), _setEnvMapIntensity);
    }

    getEnvMapIntensity(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.ENV_MAP_INTENSITY);
    }

    setDisplacementScale(
        value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.DISPLACEMENT_SCALE],
    ): void {
        const numericValue = Number(value) || 0;
        const _setDisplacementScale = material =>
            (material[PROPERTIES.DISPLACEMENT_SCALE] = numericValue);
        applyMaterialChange(this.getBody(), _setDisplacementScale);
    }

    getDisplacementScale(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.DISPLACEMENT_SCALE);
    }

    setDisplacementBias(
        value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.DISPLACEMENT_BIAS],
    ): void {
        const numericValue = Number(value) || 0;
        const _setDisplacementBias = material =>
            (material[PROPERTIES.DISPLACEMENT_BIAS] = numericValue);
        applyMaterialChange(this.getBody(), _setDisplacementBias);
    }

    getDisplacementBias(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.DISPLACEMENT_BIAS);
    }

    setBumpScale(value = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.BUMP_SCALE]): void {
        const numericValue = Number(value) || 0;
        const _setBumpScale = material => (material[PROPERTIES.BUMP_SCALE] = numericValue);
        applyMaterialChange(this.getBody(), _setBumpScale);
    }

    getBumpScale(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.BUMP_SCALE);
    }

    setSide(side = MATERIAL_PROPERTIES_DEFAULT_VALUES[PROPERTIES.SIDE]): void {
        const _setSide = material => (material[PROPERTIES.SIDE] = side);
        applyMaterialChange(this.getBody(), _setSide);
    }

    getSide(): Side {
        return extractMaterialProperty(this.getBody(), PROPERTIES.SIDE);
    }

    recordTexture(id: string, type: string, options?: TextureOptions, assetPath?: string): void {
        // assetPath is the relative path like "textures/mytexture.png"
        this.textures.set(type, { id, options, assetPath });
    }

    setTextureMap = (textureId: string, options: TextureOptions = {}): void => {
        console.warn(DEPRECATIONS.ELEMENT_SET_TEXTURE_MAP);
        return this.setTexture(textureId, TEXTURES.MAP, options);
    };

    setTexture(
        textureId: string,
        textureType: string = TEXTURES.MAP,
        options: TextureOptions = {},
    ): void {
        if (!isTextureMapAllowedForMaterial(this.getMaterialType(), textureType)) {
            console.log(
                ELEMENT_MATERIAL_NO_SUPPORT_FOR_TEXTURE,
                textureType,
                this.getMaterialType(),
            );
            return;
        }

        if (textureId) {
            const {
                repeat = { x: 1, y: 1 },
                offset = { x: 0, y: 0 },
                wrap = RepeatWrapping,
                assetPath,
            } = options;
            // Per-axis wrapping. Fall back to the legacy single `wrap` so textures
            // recorded before per-axis support still resolve correctly.
            const wrapS = options.wrapS !== undefined ? options.wrapS : wrap;
            const wrapT = options.wrapT !== undefined ? options.wrapT : wrap;
            const textureOptions = {
                repeat,
                offset,
                wrapS,
                wrapT,
            };

            this.recordTexture(textureId, textureType, textureOptions, assetPath);

            const applyTextureTo = (material: any): void => {
                const texture = Images.get(textureId);

                if (!texture) {
                    console.warn(`[Mage] Texture not found: ${textureId}`);
                    return;
                }

                texture.wrapS = textureOptions.wrapS;
                texture.wrapT = textureOptions.wrapT;
                texture.repeat.set(textureOptions.repeat.x, textureOptions.repeat.y);
                texture.offset.set(textureOptions.offset.x, textureOptions.offset.y);
                // Wrapping is a sampler-level setting, so the texture must be
                // re-uploaded for a wrap change to take effect.
                texture.needsUpdate = true;

                // Set sRGB encoding for color textures (map, emissiveMap, specularMap)
                // This is required for textures to display with correct colors
                if (
                    textureType === TEXTURES.MAP ||
                    textureType === TEXTURES.EMISSIVE ||
                    textureType === TEXTURES.SPECULAR
                ) {
                    texture.encoding = sRGBEncoding;
                }

                material[textureType] = texture;
                material.needsUpdate = true;
            };

            applyMaterialChange(this.getBody(), applyTextureTo);
        }
    }

    setTextureOptions(textureType: string = TEXTURES.MAP, options: TextureOptions = {}): void {
        const existing = this.textures.get(textureType);

        if (!existing) {
            return;
        }

        const { id, assetPath, options: currentOptions = {} } = existing;
        const mergedOptions = { ...currentOptions, ...options };

        this.setTexture(id, textureType, { ...mergedOptions, assetPath });
    }

    getTexture(textureType: string = TEXTURES.MAP): any {
        return this.getBody().material[textureType];
    }

    getMaterials(): Material[] {
        if (hasMaterial(this.getBody())) {
            return [this.getBody().material];
        }

        const materials: Material[] = [];
        this.getBody().traverse((child: any) => {
            if (hasMaterial(child)) {
                materials.push(child.material);
            }
        });

        return materials;
    }

    getMaterialType(): string {
        return this.materialType;
    }

    setMaterialType(materialType: string = MATERIALS.BASIC): void {
        this.materialType = materialType;
    }

    hasChosenMaterialType(): boolean {
        return this.materialTypeChosen;
    }

    setMaterialFromName(materialName: string, options: Record<string, any> = {}): any {
        this.setMaterialType(materialName);
        this.materialTypeChosen = true;
        const newMaterials = [];

        if (hasMaterial(this.getBody())) {
            return replaceMaterialByName(materialName, this.getBody(), options);
        } else {
            this.getBody().traverse((child: any) => {
                if (hasMaterial(child)) {
                    newMaterials.push(replaceMaterialByName(materialName, child, options));
                }
            });

            return newMaterials;
        }
    }

    /**
     * Like setMaterialFromName, but gives each mesh of a model its own options, in the
     * order of getMaterials(). Meshes past the end of the list reuse the first entry.
     */
    setMaterialsFromName(materialName: string, optionsList: Record<string, any>[] = []): any {
        this.setMaterialType(materialName);
        this.materialTypeChosen = true;

        if (hasMaterial(this.getBody())) {
            return replaceMaterialByName(materialName, this.getBody(), optionsList[0] || {});
        }

        const newMaterials = [];
        let index = 0;
        this.getBody().traverse((child: any) => {
            if (hasMaterial(child)) {
                const options = optionsList[index] || optionsList[0] || {};
                newMaterials.push(replaceMaterialByName(materialName, child, options));
                index++;
            }
        });

        return newMaterials;
    }

    setOpacity(value = 1.0): void {
        const opacity = clamp(value, 0, 1);
        this.opacity = opacity;

        const _setOpacity = material => {
            material.transparent = true;
            material.opacity = this.opacity;
        };

        applyMaterialChange(this.getBody(), _setOpacity);
    }

    getOpacity(): number {
        return extractMaterialProperty(this.getBody(), PROPERTIES.OPACITY);
    }

    setTransparent(flag = true): void {
        const _setTransparent = material => (material.transparent = flag);
        applyMaterialChange(this.getBody(), _setTransparent);
    }

    isTransparent(): boolean {
        return extractMaterialProperty(this.getBody(), PROPERTIES.TRANSPARENT);
    }

    setVisible(flag = true): void {
        const _setVisible = material => (material.visible = flag);
        applyMaterialChange(this.getBody(), _setVisible);
    }

    isVisible(): boolean {
        return extractMaterialProperty(this.getBody(), PROPERTIES.VISIBLE);
    }

    fadeTo(opacity = 1, time = 250, options: TweenOptions = {}): Promise<any> {
        const onUpdate = (value: number) => !this.isDisposed() && this.setOpacity(value);
        return this.startMovement("opacity", this.opacity, clamp(opacity, 0, 1), {
            ...options,
            time,
            onUpdate,
        });
    }

    setWireframe(flag = true): void {
        const _setWireframe = material => (material.wireframe = flag);
        applyMaterialChange(this.getBody(), _setWireframe);
    }

    setWireframeLineWidth(width = 1): void {
        const numericWidth = Number(width) || 1;
        const _setWireframeLineWidth = material => {
            material.wireframeLinewidth = numericWidth;
        };

        applyMaterialChange(this.getBody(), _setWireframeLineWidth);
    }

    lookAt = ({ x = 0, y = 0, z = 0 }: Vector3Like = {}): void => {
        const body = this.getBody();
        if (body.lookAt) {
            body.lookAt(x, y, z);
        }
    };

    setPosition(where: Vector3Like): void {
        super.setPosition(where);
        if (Physics.hasElement(this) && !this.isTrigger()) {
            Physics.setElementPosition(this, this.getPosition());
        } else {
            // Not a realized body itself — but possibly a compound member whose
            // baked local offset just went stale. Move just its leaves in the
            // owning compound; no rebuild.
            Physics.updateCompoundMember(this);
        }
    }

    setRotation(how: Vector3Like): void {
        super.setRotation(how);
        if (Physics.hasElement(this) && !this.isTrigger()) {
            const quaternion = this.getQuaternion();
            Physics.setElementQuaternion(this, {
                x: quaternion.x,
                y: quaternion.y,
                z: quaternion.z,
                w: quaternion.w,
            });
        } else {
            Physics.updateCompoundMember(this);
        }
    }

    setQuaternion({ x, y, z, w }: QuaternionLike): void {
        super.setQuaternion({ x, y, z, w });
        if (Physics.hasElement(this) && !this.isTrigger()) {
            Physics.setElementQuaternion(this, { x, y, z, w });
        } else {
            Physics.updateCompoundMember(this);
        }
    }

    setScale(howbig: Vector3Like): void {
        super.setScale(howbig);
        // Scale is baked into collider shape sizes at (re)build time, so any
        // owning body — this element's own single body, or the compound of a
        // physics ancestor — must be rebuilt to pick it up.
        Physics.refreshOwningBody(this);
    }

    handlePhysicsUpdate = ({
        position,
        quaternion,
        linearVelocity,
        ...data
    }: Record<string, any>): void => {
        // Call super directly to update Three.js without routing back to physics
        super.setPosition(position);
        super.setQuaternion(quaternion);
        // The real speed of the body; it is a reading, not part of the physics state.
        if (linearVelocity) this.linearVelocity = linearVelocity;
        this.setPhysicsState(data);
    };

    equals = (object: any): boolean =>
        this.name === object.name && this.body.uuid === object.body.uuid;

    traverse = (cb: (object: Object3D) => void): void => {
        this.body.traverse(cb);
    };

    disposeBody(): void {
        super.disposeBody();

        // First: what the other copies of this model still use must survive the disposals below.
        releaseSharedResources(this.getBody());

        if (hasMaterial(this.getBody())) {
            disposeTextures(this.getBody());
            disposeMaterial(this.getBody());
            disposeGeometry(this.getBody());
        }

        this.getBody().traverse((child: any) => {
            if (hasMaterial(child)) {
                disposeTextures(child);
                disposeMaterial(child);
                disposeGeometry(child);
            }
        });
    }

    update(dt: number): void {
        super.update(dt);

        if (this.hasRayColliders() && this.areCollisionsEnabled()) {
            this.updateRayColliders();
            this.checkCollisions();
        }

        if (this.hasAnimationHandler() && this.animationHandler.isPlaying) {
            this.animationHandler.update(dt);
        }
    }

    dispose(): void {
        super.dispose();

        if (this.hasAnimationHandler()) {
            this.removeAnimationHandlerListeners();
        }

        Physics.disposeElement(this);
    }

    /**
     * Serialize only the material properties that the Importer actually uses.
     * This avoids bloating the JSON with full Three.js material data.
     */
    serializeMaterialProperties(): Record<string, any>[] {
        const materialType = this.getMaterialType();
        // Use allowed properties for known material types, or fallback to STANDARD properties
        // which has the most comprehensive set
        const allowedProperties =
            MATERIAL_PROPERTIES_MAP[materialType] ||
            MATERIAL_PROPERTIES_MAP[MATERIALS.STANDARD] ||
            [];
        const materials = this.getMaterials();

        if (!materials.length) return [];

        return materials.map(material => {
            const serialized: Record<string, any> = {
                // Always include the material type for the inspector
                type: material.type,
            };
            for (const prop of allowedProperties) {
                if (material[prop] !== undefined) {
                    const value = material[prop];
                    // Serialize Color objects to plain objects
                    if (value && value.isColor) {
                        serialized[prop] = { r: value.r, g: value.g, b: value.b };
                    } else if (value && value.isVector2) {
                        serialized[prop] = { x: value.x, y: value.y };
                    } else {
                        serialized[prop] = value;
                    }
                }
            }
            return serialized;
        });
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            const color = this.getColor();
            return {
                ...super.toJSON(parseJSON),
                // Physics options (state is not used by Importer, only options)
                physics: {
                    options: this.getPhysicsOptions(),
                    computedSize: this.getComputedColliderSize(),
                },
                // Textures with serialized map
                textures: serializeMap(this.textures),
                // Material type name (e.g., "STANDARD", "BASIC")
                materialType: this.getMaterialType(),
                // Whether the author picked the type (false: materials come from the model file)
                materialTypeChosen: this.hasChosenMaterialType(),
                // Lightweight material properties (type + allowed properties only)
                materials: this.serializeMaterialProperties(),
                // Opacity
                opacity: this.opacity,
                // Color (for inspector display)
                color: parseJSON ? { r: color?.r, g: color?.g, b: color?.b } : color,
                // Animation names (for inspector display - actual animations loaded from model file)
                animations: this.getAvailableAnimations(),
            };
        }
    }
}
