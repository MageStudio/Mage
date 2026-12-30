import { PerspectiveCamera, Vector3, CameraHelper } from "three";
import type { EntityOptions, EntityJSON, Vector3Like } from "./Entity";
import config from "../core/config";
import Scene from "../core/Scene";
import Universe from "../core/universe";
import { ENTITY_TYPES } from "./constants";
import Entity from "./Entity";
import HelperSprite from "./base/HelperSprite";
import { TAGS } from "../lib/constants";
import {
    advanceFollow,
    createFollowState,
    getFollowOffset,
    getFollowPose,
    normaliseFollow,
} from "./cameraFollow";
import {
    createShake,
    getShakeOffset,
    getShakeRemaining,
    isShakeDone,
    isValidShake,
} from "./cameraShake";
import type { ShakeState } from "./cameraShake";
import { getWindow } from "../core/window";
import type { FollowPose, FollowSettings, FollowState, FollowVector } from "./cameraFollow";

export interface CameraOptions extends EntityOptions {
    fov?: number;
    ratio?: number;
    near?: number;
    far?: number;
}

export interface CameraHelperOptions {
    holderName?: string;
    holderSize?: number;
}

export interface CameraSetPositionOptions {
    // false leaves the editor holder sprite where it is
    updateHolder?: boolean;
}

const getWorldPoint = (entity: Entity): FollowVector => {
    const { x, y, z } = entity.getBody().getWorldPosition(new Vector3());
    return { x, y, z };
};

const prefersReducedMotion = (): boolean => {
    try {
        return !!getWindow()?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    } catch {
        return false;
    }
};

export default class Camera extends Entity {
    declare body: PerspectiveCamera & Record<string, any>;
    declare isUsingHelper: boolean;
    declare holder: HelperSprite | null;
    declare helper: CameraHelper | null;
    declare follow: FollowSettings | null;
    declare followState: FollowState | null;
    // last view applied, held while the target is lost
    declare followPose: FollowPose | null;
    // uuid the follow state was last advanced for
    declare followedUuid: string | null;
    // uuid of the lost target already warned about
    declare lostTargetUuid: string | null;
    declare shakeState: ShakeState | null;
    // position the camera had before the shake was added for drawing
    declare unshakenPosition: Vector3 | null;

    constructor(options: CameraOptions = {}) {
        const {
            name = "Main PerspectiveCamera",
            fov = config.camera().fov,
            ratio = config.screen().ratio,
            near = config.camera().near,
            far = config.camera().far,
            serializable = true,
        } = options;

        super({ name, serializable });

        this.extendOptions(options);
        const body = new PerspectiveCamera(fov, ratio, near, far);

        this.setBody({ body });
        this.setEntityType(ENTITY_TYPES.CAMERA.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.CAMERA.SUBTYPES.MAIN);
        this.setName(name);

        // Helper body for this camera
        this.isUsingHelper = false;
        // Holder body representing the camera (for selection in editor)
        this.holder = null;
        // THREE.js CameraHelper for visual feedback
        this.helper = null;

        this.follow = null;
        this.followState = null;
        this.followPose = null;
        this.followedUuid = null;
        this.lostTargetUuid = null;

        this.shakeState = null;
        this.unshakenPosition = null;
    }

    hasHolder(): boolean {
        return !!this.holder;
    }

    usingHelper(): boolean {
        return this.isUsingHelper;
    }

    addHolder(name = "cameraholder", size = 0.05): boolean {
        const holderSprite = new HelperSprite(size, size, name, { name });

        if (holderSprite) {
            holderSprite.setSizeAttenuation(false);
            holderSprite.setDepthTest(false);
            holderSprite.setDepthWrite(false);
            holderSprite.setSerializable(false);
            holderSprite.setPosition(this.getPosition());
            holderSprite.addTags([TAGS.HELPER, TAGS.CAMERA_HELPER, name]);

            holderSprite.setHelperTarget(this);

            this.holder = holderSprite;

            return true;
        }

        console.warn("[Mage] Camera holder texture not found");
        return false;
    }

    addHelpers({ holderName = "cameraholder", holderSize = 0.05 }: CameraHelperOptions = {}): void {
        // Add THREE.js CameraHelper for visual feedback
        this.helper = new CameraHelper(this.getBody());

        // Set to layer 1 ONLY so mirrors don't render camera helper
        this.helper.layers.set(1);

        // Disable depth test so helper always renders on top of sky/water
        this.helper.renderOrder = 999;

        // Helper function to set depth properties on materials
        const setMaterialDepth = (material: any): void => {
            if (!material) return;
            const mats = Array.isArray(material) ? material : [material];
            mats.forEach(mat => {
                mat.depthTest = false;
                mat.depthWrite = false;
                mat.transparent = true;
                mat.needsUpdate = true;
            });
        };

        setMaterialDepth(this.helper.material);

        // Also apply to all children
        this.helper.traverse((child: any) => {
            child.layers.set(1);
            child.renderOrder = 999;
            setMaterialDepth(child.material);
        });

        Scene.add(this.helper, null, false);

        // Add holder sprite for selection
        this.addHolder(holderName, holderSize);

        this.isUsingHelper = true;
    }

    getDirection(): { x: number; y: number; z: number } {
        const vector = new Vector3();
        const { x, y, z } = this.getBody().getWorldDirection(vector);

        return {
            x,
            y,
            z,
        };
    }

    lookAt(position: Vector3Like = {}): void {
        const { x = 0, y = 0, z = 0 } = position;
        this.body.lookAt(x, y, z);
    }

    setPosition(where: Vector3Like, { updateHolder = true }: CameraSetPositionOptions = {}): void {
        const currentPos = this.getPosition();
        const position = {
            x: currentPos.x,
            y: currentPos.y,
            z: currentPos.z,
            ...where,
        };

        const { x, y, z } = position;

        if (this.hasBody()) {
            this.body.position.set(x, y, z);
        }

        if (this.hasHolder() && updateHolder) {
            this.holder.setPosition({ x, y, z });
        }
    }

    /**
     * Replaces the follow settings; missing or invalid values become the defaults. null removes
     * them, so they are no longer saved either. Only the scene camera acts on them.
     */
    setFollow(settings: Partial<FollowSettings> | null): void {
        this.follow = settings ? normaliseFollow(settings) : null;
        if (!this.isFollowing()) this.resetFollow();
    }

    getFollow(): FollowSettings | null {
        return this.follow ? normaliseFollow(this.follow) : null;
    }

    isFollowing(): boolean {
        return !!this.follow?.target;
    }

    /**
     * Follows an entity, keeping the other settings. Without an offset, the camera's current
     * distance from the entity becomes the offset. No entity stops following.
     */
    setFollowTarget(entity?: Entity | null): void {
        if (!entity?.hasBody()) {
            this.stopFollowing();
            return;
        }

        const settings = this.follow ?? normaliseFollow();
        this.follow = {
            ...settings,
            target: { uuid: entity.uuid(), name: entity.getName() },
            offset: settings.offset ?? getFollowOffset(getWorldPoint(this), getWorldPoint(entity)),
        };
    }

    // Leaves the camera where it is and keeps the other settings.
    stopFollowing(): void {
        if (this.follow) this.follow.target = null;
        this.resetFollow();
    }

    /**
     * View the follow settings give at the start of the level, with the target where it is now, or
     * null when there is no target to look at.
     */
    getFollowView({ aspect = this.getBody().aspect }: { aspect?: number } = {}): FollowPose | null {
        const target = this.getFollowTargetPoint();
        if (!target) return null;

        const offset = this.follow.offset ?? getFollowOffset(getWorldPoint(this), target);

        return getFollowPose(target, { ...this.follow, offset }, { fov: this.getFov(), aspect });
    }

    // Forgets the eased position: the next followed frame starts at the follow view again.
    resetFollow(): void {
        this.followState = null;
        this.followPose = null;
        this.followedUuid = null;
    }

    // Driven by Scene.updateCameraFollow, for the scene camera only.
    updateFollow(dt: number): void {
        if (!this.isFollowing()) return;

        const target = this.getFollowTargetPoint();

        if (target) {
            this.advanceFollowState(target, dt);
            this.followPose = getFollowPose(this.followState.focus, this.follow, {
                fov: this.getFov(),
                aspect: this.getBody().aspect,
            });
        } else if (!this.followPose) {
            // Not there yet: while a level loads, the camera is created before its target.
            return;
        } else {
            this.warnLostTarget();
        }

        const { position, lookAt } = this.followPose;
        const { parent } = this.getBody();
        if (parent) {
            parent.updateWorldMatrix(true, false);
            const { x, y, z } = position;
            this.setPosition(parent.worldToLocal(new Vector3(x, y, z)));
        } else {
            this.setPosition(position);
        }
        this.lookAt(lookAt);
    }

    advanceFollowState(target: FollowVector, dt: number): void {
        const { uuid } = this.follow.target;

        if (!this.follow.offset) {
            this.follow.offset = getFollowOffset(getWorldPoint(this), target);
        }

        if (!this.followState) {
            this.followState = createFollowState(target);
        } else if (this.followedUuid !== uuid) {
            // Ease over to the new target, but don't take the change for movement.
            this.followState = { ...createFollowState(target), focus: this.followState.focus };
        }
        this.followedUuid = uuid;

        advanceFollow(this.followState, this.follow, target, dt);
    }

    warnLostTarget(): void {
        const { uuid, name } = this.follow.target;
        if (this.lostTargetUuid === uuid) return;

        this.lostTargetUuid = uuid;
        console.warn(`[Mage] Camera follow target "${name}" not found, camera stays in place`);
    }

    // By uuid only: a name could match another entity.
    getFollowTargetPoint(): FollowVector | null {
        const entity = this.isFollowing() && Universe.getByUUID(this.follow.target.uuid);

        return entity && entity.hasBody() ? getWorldPoint(entity) : null;
    }

    /**
     * Shakes the drawn view: strength is the largest displacement in world units along the
     * camera's own right and up axes, fading to 0 over the given seconds. A shake stronger than
     * what remains of the current one replaces it; a weaker one is ignored. The camera's own
     * position is never changed, only what is drawn.
     */
    shake(strength: number, seconds: number): void {
        if (!isValidShake(strength, seconds)) return;
        if (prefersReducedMotion()) return;
        if (strength <= getShakeRemaining(this.shakeState)) return;

        this.shakeState = createShake(strength, seconds);
    }

    isShaking(): boolean {
        return !!this.shakeState;
    }

    // Driven by Scene.updateCameraFollow, right before drawing; dt 0 (paused) holds the shake.
    applyShake(dt: number): void {
        this.removeShake();
        if (!this.shakeState) return;

        this.shakeState.elapsed += dt;
        if (isShakeDone(this.shakeState)) {
            this.shakeState = null;
            return;
        }

        const { right, up } = getShakeOffset(this.shakeState);
        const { position, quaternion } = this.getBody();

        this.unshakenPosition = position.clone();
        position.add(new Vector3(right, up, 0).applyQuaternion(quaternion));
    }

    // Puts the camera back on its path after drawing, so nothing reads a shaken position.
    removeShake(): void {
        if (!this.unshakenPosition) return;

        const body = this.getBody();
        body.position.copy(this.unshakenPosition);
        this.unshakenPosition = null;
        body.updateWorldMatrix(true, false);
    }

    update(dt: number): void {
        // eslint-disable-next-line @typescript-eslint/no-unused-expressions
        super.update && super.update(dt);

        // Update the THREE.js CameraHelper
        if (this.usingHelper() && this.helper) {
            this.helper.update();
        }

        // Sync camera position from holder (when user drags the holder)
        if (this.hasHolder()) {
            // Read directly from the holder's THREE.js body position
            const holderBody = this.holder.getBody();
            const holderPos = {
                x: holderBody.position.x,
                y: holderBody.position.y,
                z: holderBody.position.z,
            };
            const cameraPos = this.getPosition();
            // Only update if positions differ significantly
            const threshold = 0.001;
            if (
                Math.abs(holderPos.x - cameraPos.x) > threshold ||
                Math.abs(holderPos.y - cameraPos.y) > threshold ||
                Math.abs(holderPos.z - cameraPos.z) > threshold
            ) {
                this.setPosition(holderPos, { updateHolder: false });
            }
        }
    }

    getFov(): number {
        return this.getBody().fov;
    }

    setFov(fov: number): void {
        const num = Number(fov);
        const numericFov = Number.isFinite(num) ? num : 75;
        this.getBody().fov = numericFov;
        this.getBody().updateProjectionMatrix();
    }

    getNear(): number {
        return this.getBody().near;
    }

    setNear(near: number): void {
        const num = Number(near);
        const numericNear = Number.isFinite(num) ? num : 0.1;
        this.getBody().near = numericNear;
        this.getBody().updateProjectionMatrix();
    }

    getFar(): number {
        return this.getBody().far;
    }

    setFar(far: number): void {
        const num = Number(far);
        const numericFar = Number.isFinite(num) ? num : 3000000;
        this.getBody().far = numericFar;
        this.getBody().updateProjectionMatrix();
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            // Sync position from holder before serializing to ensure the
            // serialized position matches the holder (which the user drags).
            // Without this, the camera body can lag the holder by one frame.
            if (this.hasHolder()) {
                const holderBody = this.holder.getBody();
                this.setPosition(
                    {
                        x: holderBody.position.x,
                        y: holderBody.position.y,
                        z: holderBody.position.z,
                    },
                    { updateHolder: false },
                );
            }

            return {
                ...super.toJSON(parseJSON),
                fov: this.getFov(),
                near: this.getNear(),
                far: this.getFar(),
                ...(this.follow ? { follow: this.getFollow() } : {}),
            };
        }
    }
}
