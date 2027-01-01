import type { Color } from "three";
import Light from "./light";
import type { LightOptions, LightHelpersOptions } from "./light";
import Config from "../core/config";
import Element from "../entities/Element";
import {
    DirectionalLight as THREEDirectionalLight,
    DirectionalLightHelper,
    BufferAttribute,
    BufferGeometry,
    LineBasicMaterial,
    LineLoop,
    Matrix4,
    Vector3,
} from "three";
import Scene from "../core/Scene";
import Universe from "../core/universe";
import Lights from "./Lights";
import { SHADOW_TYPES } from "./constants";
import { mapShadowTypeToShadowMap } from "./utils";
import {
    SHADOW_FOLLOW,
    getCameraShadowCenter,
    getShadowBasis,
    getShadowOutlineCorners,
    isBoxInShadowVolume,
    getShadowNormalBias,
    getShadowRadius,
    isVec3,
    normalizeShadowArea,
    normalizeShadowMode,
    normalizeShadowSoftness,
    snapToShadowPixels,
} from "./sunShadow";
import type { ShadowBasis, ShadowFollowMode, Vec3 } from "./sunShadow";
import { ENTITY_TYPES } from "../entities/constants";
import { generateRandomName } from "../lib/uuid";
import { ORIGIN } from "../lib/constants";
import { Object3D } from "three";
import type { Box3 } from "three";

const DEFAULT_NEAR = 0.1;
const DEFAULT_FAR = 100;
const DEFAULT_FOV = 75;

const DEFAULT_POSITION = { x: 0, y: 1, z: 0 };
const DEFAULT_INTENSITY = 0.5;
const DEFAULT_MAP_SIZE = 512;
const DEFAULT_BIAS = -0.0001;
const WHITE = 0xffffff;
const OUTLINE_COLOR = 0xffd54a;

export interface SunLightOptions extends LightOptions {
    near?: number;
    far?: number;
    mapSize?: number;
    bias?: number;
    fov?: number;
    shadowFollow?: ShadowFollowSetting | string;
    shadowArea?: number;
    shadowSoftness?: number;
}

// Saved form of the follow setting: the mode, and the followed entity's uuid for "entity".
export interface ShadowFollowSetting {
    mode: ShadowFollowMode;
    target?: string | null;
}

export interface SetSunLightOptions {
    light?: THREEDirectionalLight;
    color?: Color | string | number;
    intensity?: number;
}

// Serialized sun light, as read back by SunLight.create.
export interface SunLightData extends LightOptions {
    bias?: number;
    mapSize?: number;
    shadowCamera?: { near?: number; far?: number; fov?: number };
    shadowFollow?: ShadowFollowSetting | string;
    shadowArea?: number;
    shadowSoftness?: number;
}

export default class SunLight extends Light {
    declare body: THREEDirectionalLight & { shadow: { camera: any } } & Record<string, any>;
    declare helper: any;
    declare shadowHelper: any;
    declare near: number;
    declare far: number;
    declare mapSize: number;
    declare bias: number;
    declare fov: number;
    // Unset (undefined) means an existing sun: three's own shadow square, nothing saved.
    declare shadowFollowMode: ShadowFollowMode | undefined;
    declare shadowFollowTarget: string | null;
    declare shadowArea: number | undefined;
    declare shadowSoftness: number | undefined;
    declare lastShadowCenter: Vec3 | null;
    declare shadowOutlineVisible: boolean;
    declare shadowOutline: LineLoop | undefined;

    constructor(options: SunLightOptions = {}) {
        const {
            color = WHITE,
            intensity = DEFAULT_INTENSITY,
            name = generateRandomName("SunLight"),
        } = options;

        super({ color, intensity, name });
        this.options = options;
        this.shadowFollowMode = undefined;
        this.shadowFollowTarget = null;
        this.shadowArea = undefined;
        this.shadowSoftness = undefined;
        this.lastShadowCenter = null;
        this.shadowOutlineVisible = false;
        this.shadowOutline = undefined;
        this.target = ORIGIN;

        this.setLight({ color, intensity });
        this.setEntityType(ENTITY_TYPES.LIGHT.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.LIGHT.SUBTYPES.SUN);
        this.setName(name);
    }

    setLight({ light, color = WHITE, intensity = DEFAULT_INTENSITY }: SetSunLightOptions): void {
        if (light) {
            this.setBody({ body: light });
        } else {
            this.setBody({ body: new THREEDirectionalLight(color, intensity) });
        }

        if (this.hasBody()) {
            this.postLightCreation();
        }
    }

    postLightCreation(): void {
        const { position = DEFAULT_POSITION } = this.options;
        const emptyTarget = new Element({ body: new Object3D() });

        emptyTarget.setEntitySubtype(ENTITY_TYPES.MESH.SUBTYPES.TARGET);

        this.setPosition(position);
        this.setTarget(emptyTarget);

        this.setLightShadows();
        this.addToScene();
    }

    setLightShadows(): void {
        const {
            near = DEFAULT_NEAR,
            far = DEFAULT_FAR,
            mapSize = DEFAULT_MAP_SIZE,
            bias = DEFAULT_BIAS,
            fov = DEFAULT_FOV,
        } = this.options;

        if (Config.lights().shadows) {
            this.setCastShadow(true);
            this.setMapSize(mapSize);
            this.setShadowCameraNearFar(near, far);
            this.setBias(bias);
            this.setShadowCameraFov(fov);
        }

        this.applyShadowOptions();
    }

    // The new shadow settings do not depend on Config: they only touch the shadow object.
    applyShadowOptions(): void {
        const { shadowFollow, shadowArea, shadowSoftness } = this.options;

        if (shadowArea !== undefined) this.setShadowArea(shadowArea);
        if (shadowSoftness !== undefined) this.setShadowSoftness(shadowSoftness);
        if (shadowFollow !== undefined) {
            const { mode, target } =
                typeof shadowFollow === "string"
                    ? { mode: shadowFollow, target: null }
                    : shadowFollow;
            this.setShadowFollow(mode, target);
        }
    }

    setShadowCameraNearFar = (near = DEFAULT_NEAR, far = DEFAULT_FAR): void => {
        this.near = near;
        this.far = far;

        this.getBody().shadow.camera.near = near;
        this.getBody().shadow.camera.far = far;
        this.updateShadowSquare();
    };

    // Half-size of the square: the saved area, else far / 2 as it always was.
    getShadowHalfSize(): number {
        return (this.shadowArea ?? this.far) / 2;
    }

    updateShadowSquare(): void {
        const d = this.getShadowHalfSize();
        const camera = this.getBody().shadow.camera;

        camera.left = -d;
        camera.right = d;
        camera.top = d;
        camera.bottom = -d;
        camera.updateProjectionMatrix();
        this.updateShadowNormalBias();
    }

    // Near and far change; the visible square stays as it was, saved or not.
    setShadowRange(near = DEFAULT_NEAR, far = DEFAULT_FAR): void {
        if (this.shadowArea === undefined) {
            this.shadowArea = this.getShadowHalfSize() * 2;
        }
        this.setShadowCameraNearFar(near, far);
    }

    setShadowArea(area: number): void {
        const valid = normalizeShadowArea(area);
        if (valid === undefined) return;

        this.shadowArea = valid;
        this.updateShadowSquare();
    }

    getShadowArea(): number | undefined {
        return this.shadowArea;
    }

    setShadowSoftness(softness: number): void {
        const valid = normalizeShadowSoftness(softness);
        if (valid === undefined) return;

        this.shadowSoftness = valid;
        this.getBody().shadow.radius = getShadowRadius(valid);
        this.updateShadowNormalBias();

        // Only the hard type blurs by radius. setShadowType also turns shadows on.
        const hard = mapShadowTypeToShadowMap(SHADOW_TYPES.HARD);
        if (Config.lights().shadows && Scene.renderer && Scene.shadowType !== hard) {
            Scene.setShadowType(SHADOW_TYPES.HARD);
            Scene.updateChildren();
        }
    }

    getShadowSoftness(): number | undefined {
        return this.shadowSoftness;
    }

    // Only a sun with a saved area gets the bias; the others stay as they were.
    updateShadowNormalBias(): void {
        if (this.shadowArea === undefined) return;

        const { shadow } = this.getBody();
        shadow.normalBias = getShadowNormalBias(this.shadowArea, shadow.mapSize.x, shadow.radius);
    }

    setShadowFollow(mode: unknown, target?: Element | string | null): void {
        const next = normalizeShadowMode(mode);
        const uuid = typeof target === "string" ? target : (target?.uuid?.() ?? null);

        this.shadowFollowMode = next;
        this.shadowFollowTarget = next === SHADOW_FOLLOW.ENTITY ? uuid : null;
        this.lastShadowCenter = null;
        this.installShadowFollow();
    }

    getShadowFollow(): ShadowFollowSetting | undefined {
        if (this.shadowFollowMode === undefined) return undefined;

        return { mode: this.shadowFollowMode, target: this.shadowFollowTarget };
    }

    resetShadowFollow(): void {
        this.setShadowFollow(SHADOW_FOLLOW.NONE);
    }

    // The square is only worked out when three asks for it, which it does for lights that cast.
    installShadowFollow(): void {
        const shadow = this.getBody().shadow;
        const following =
            this.shadowFollowMode === SHADOW_FOLLOW.CAMERA ||
            this.shadowFollowMode === SHADOW_FOLLOW.ENTITY;

        if (following) {
            shadow.updateMatrices = (light: any) => this.updateShadowMatrices(light);
        } else {
            delete shadow.updateMatrices;
        }
    }

    // The point the square is centred on, or null for the plain square at the light.
    getShadowCenter(): Vec3 | null {
        if (this.shadowFollowMode === SHADOW_FOLLOW.ENTITY) {
            const entity = this.shadowFollowTarget && Universe.getByUUID(this.shadowFollowTarget);

            if (entity && entity.hasBody()) {
                const { x, y, z } = entity.getBody().getWorldPosition(new Vector3());
                this.lastShadowCenter = { x, y, z };
            }
            return this.lastShadowCenter;
        }

        if (this.shadowFollowMode === SHADOW_FOLLOW.CAMERA) {
            const focus = Lights.getShadowFocus();
            const point = focus && focus();
            if (isVec3(point)) return { x: point.x, y: point.y, z: point.z };

            const camera = Scene.getCamera();
            if (!camera || !camera.hasBody()) return null;

            const body = camera.getBody();
            const position = new Vector3();
            if (camera.unshakenPosition) {
                // The body is displaced while it draws; the sun follows the unshaken path.
                body.parent?.updateWorldMatrix(true, false);
                position.copy(camera.unshakenPosition);
                if (body.parent) position.applyMatrix4(body.parent.matrixWorld);
            } else {
                body.getWorldPosition(position);
            }

            return getCameraShadowCenter(
                position,
                body.getWorldDirection(new Vector3()),
                this.getShadowHalfSize() * 2,
            );
        }

        return null;
    }

    // Where the square sits: its centre, the shadow camera's position and the orientation.
    // `followed` is false when three's own square is in use, centred on the light's position.
    getShadowFrame(): { center: Vec3; origin: Vec3; basis: ShadowBasis; followed: boolean } {
        const body: any = this.getBody();
        const lightPosition = new Vector3().setFromMatrixPosition(body.matrixWorld);
        const targetPosition = new Vector3().setFromMatrixPosition(body.target.matrixWorld);
        const basis = getShadowBasis({
            x: lightPosition.x - targetPosition.x,
            y: lightPosition.y - targetPosition.y,
            z: lightPosition.z - targetPosition.z,
        });
        const center = this.getShadowCenter();

        if (!center) {
            const { x, y, z } = lightPosition;
            return { center: { x, y, z }, origin: { x, y, z }, basis, followed: false };
        }

        const pixel = (this.getShadowHalfSize() * 2) / body.shadow.mapSize.x;
        const snapped = snapToShadowPixels(center, basis, pixel);
        const reach = body.shadow.camera.far / 2;

        return {
            center: snapped,
            origin: {
                x: snapped.x + basis.back.x * reach,
                y: snapped.y + basis.back.y * reach,
                z: snapped.z + basis.back.z * reach,
            },
            basis,
            followed: true,
        };
    }

    // Same steps as three's LightShadow.updateMatrices, with the square moved to the centre
    // and the orientation worked out from the unshifted light-to-target direction.
    updateShadowMatrices(light: any): void {
        const shadow: any = this.getBody().shadow;
        const { origin, basis, followed } = this.getShadowFrame();

        if (!followed) {
            // three's own: the prototype's method, not this instance override
            Object.getPrototypeOf(shadow).updateMatrices.call(shadow, light);
            return;
        }

        const shadowCamera = shadow.camera;

        shadowCamera.position.set(origin.x, origin.y, origin.z);
        shadowCamera.quaternion.setFromRotationMatrix(
            new Matrix4().makeBasis(
                new Vector3(basis.right.x, basis.right.y, basis.right.z),
                new Vector3(basis.up.x, basis.up.y, basis.up.z),
                new Vector3(basis.back.x, basis.back.y, basis.back.z),
            ),
        );
        shadowCamera.updateMatrixWorld();

        const projScreen = new Matrix4().multiplyMatrices(
            shadowCamera.projectionMatrix,
            shadowCamera.matrixWorldInverse,
        );
        shadow.getFrustum().setFromProjectionMatrix(projScreen);

        shadow.matrix.set(
            0.5,
            0.0,
            0.0,
            0.5,
            0.0,
            0.5,
            0.0,
            0.5,
            0.0,
            0.0,
            0.5,
            0.5,
            0.0,
            0.0,
            0.0,
            1.0,
        );
        shadow.matrix.multiply(shadowCamera.projectionMatrix);
        shadow.matrix.multiply(shadowCamera.matrixWorldInverse);
    }

    getShadowCameraNearFar(): { near: number; far: number } {
        return {
            near: this.near,
            far: this.far,
        };
    }

    setShadowCameraFov(fov = DEFAULT_FOV): void {
        this.fov = fov;
        this.getBody().shadow.camera.fov = fov;
        this.getBody().shadow.camera.updateProjectionMatrix();
    }

    getShadowCameraFov(): number {
        return this.fov;
    }

    setMapSize(mapSize = DEFAULT_MAP_SIZE): void {
        this.mapSize = mapSize;

        const shadow: any = this.getBody().shadow;
        const changed = shadow.mapSize.x !== mapSize || shadow.mapSize.y !== mapSize;

        shadow.mapSize.height = mapSize;
        shadow.mapSize.width = mapSize;

        // three keeps drawing into the old map, so drop it: it makes a new one at the new size.
        if (changed && shadow.map) {
            shadow.map.dispose();
            shadow.map = null;
        }
        if (changed && shadow.mapPass) {
            shadow.mapPass.dispose();
            shadow.mapPass = null;
        }
        this.updateShadowNormalBias();
    }

    getMapSize(): number {
        return this.mapSize;
    }

    setBias = (bias = DEFAULT_BIAS): void => {
        this.bias = bias;

        this.getBody().shadow.bias = bias;
    };

    getBias(): number {
        return this.bias;
    }

    hasTarget(): boolean {
        return true;
    }

    setTarget(target: Element): void {
        this.target = target;
        this.getBody().target = target.getBody();
        Scene.add(this.getBody().target, null, false);
    }

    getTarget(): any {
        return this.target;
    }

    // Four corners, drawn as a closed line; the corners are rewritten in place by updateShadowOutline.
    createShadowOutline(): LineLoop {
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(new Float32Array(12), 3));

        const outline = new LineLoop(geometry, new LineBasicMaterial({ color: OUTLINE_COLOR }));
        outline.name = "sunshadowoutline";
        outline.visible = false;
        // The corners move every frame, so the bounds from the first ones would be wrong
        outline.frustumCulled = false;
        this.shadowOutline = outline;

        return outline;
    }

    setShadowOutlineVisible(visible: boolean): void {
        this.shadowOutlineVisible = !!visible;
        this.updateShadowOutline();
    }

    isShadowOutlineVisible(): boolean {
        return this.shadowOutlineVisible;
    }

    // Shown only while asked for and while the sun casts shadows; the corners follow the square.
    updateShadowOutline(): void {
        const outline = this.shadowOutline;
        if (!outline) return;

        const show = this.shadowOutlineVisible && !!this.getBody().castShadow;
        outline.visible = show;
        if (!show) return;

        const { center, basis } = this.getShadowFrameNow();
        const corners = getShadowOutlineCorners(center, basis, this.getShadowHalfSize());
        const position = outline.geometry.getAttribute("position") as BufferAttribute;
        corners.forEach(({ x, y, z }, i) => position.setXYZ(i, x, y, z));
        position.needsUpdate = true;
    }

    // The frame with the light and its target brought up to date, for use between draws.
    getShadowFrameNow(): ReturnType<SunLight["getShadowFrame"]> {
        const body: any = this.getBody();
        body.updateWorldMatrix(true, false);
        body.target.updateWorldMatrix(true, false);

        return this.getShadowFrame();
    }

    /**
     * False only when the box is entirely outside the volume the sun's shadows cover: the square,
     * between near and far. A box outside only across a corner of the volume still counts as inside.
     */
    isInShadowArea(box: Box3): boolean {
        const { origin, basis } = this.getShadowFrameNow();
        const { near, far } = this.getBody().shadow.camera;

        return isBoxInShadowVolume(box.min, box.max, {
            origin,
            basis,
            halfSize: this.getShadowHalfSize(),
            near,
            far,
        });
    }

    dispose(): void {
        const outline = this.shadowOutline;

        if (outline) {
            Scene.remove(outline);
            outline.geometry.dispose();
            (outline.material as LineBasicMaterial).dispose();
            this.shadowOutline = undefined;
            this.shadowHelper = undefined;
        }

        super.dispose();
    }

    addHelpers({
        holderName = "sunlightholder",
        holderSize = 0.05,
        targetHolderName = "targetholder",
        targetHolderSize = 0.05,
    }: LightHelpersOptions = {}): void {
        this.helper = new DirectionalLightHelper(this.getBody(), 5);
        this.shadowHelper = this.createShadowOutline();

        // Set to layer 1 ONLY so mirrors don't render light helpers
        // Disable depth test so helpers always render on top of sky/water
        const setMaterialDepth = (material: any) => {
            if (!material) return;
            const mats = Array.isArray(material) ? material : [material];
            mats.forEach((mat: any) => {
                mat.depthTest = false;
                mat.depthWrite = false;
                mat.transparent = true;
                mat.needsUpdate = true;
            });
        };

        [this.helper, this.shadowHelper].forEach((helper: any) => {
            helper.layers.set(1);
            helper.renderOrder = 999;
            setMaterialDepth(helper.material);
            helper.traverse((child: any) => {
                child.layers.set(1);
                child.renderOrder = 999;
                setMaterialDepth(child.material);
            });
        });

        Scene.add(this.helper, null, false);
        Scene.add(this.shadowHelper, null, false);
        this.updateShadowOutline();

        this.addHolder(holderName, holderSize);
        this.addTargetHolder(targetHolderName, targetHolderSize);

        this.isUsingHelper = true;
    }

    update(dt: number): void {
        super.update(dt);
        if (this.usingHelper()) {
            this.helper.update();
            this.updateShadowOutline();
        }

        if (this.hasHolder()) {
            this.setPosition(this.holder.getPosition(), { updateHolder: false });
        }
    }

    toJSON(parseJSON = false) {
        const shadowFollow = this.getShadowFollow();

        return {
            ...super.toJSON(parseJSON),
            target: parseJSON ? this.getTarget().toJSON(parseJSON) : this.getTarget(),
            bias: this.getBias(),
            mapSize: this.getMapSize(),
            shadowCamera: {
                ...this.getShadowCameraNearFar(),
                fov: this.getShadowCameraFov(),
            },
            ...(shadowFollow !== undefined && { shadowFollow }),
            ...(this.shadowArea !== undefined && { shadowArea: this.shadowArea }),
            ...(this.shadowSoftness !== undefined && { shadowSoftness: this.shadowSoftness }),
        };
    }

    static create(data: SunLightData = {}): SunLight {
        const {
            color,
            intensity,
            name,
            position,
            bias,
            mapSize,
            shadowCamera,
            shadowFollow,
            shadowArea,
            shadowSoftness,
        } = data;
        const { near, far, fov } = shadowCamera || {};
        return new SunLight({
            color,
            intensity,
            name,
            position,
            near,
            far,
            mapSize,
            bias,
            fov,
            shadowFollow,
            shadowArea,
            shadowSoftness,
        });
    }
}
