import type { Color } from "three";
import Light from "./light";
import type { LightOptions, LightHelpersOptions } from "./light";
import Config from "../core/config";
import Element from "../entities/Element";
import {
    DirectionalLight as THREEDirectionalLight,
    DirectionalLightHelper,
    CameraHelper,
} from "three";
import Scene from "../core/Scene";
import { ENTITY_TYPES } from "../entities/constants";
import { generateRandomName } from "../lib/uuid";
import { ORIGIN } from "../lib/constants";
import { Object3D } from "three";

const DEFAULT_NEAR = 0.1;
const DEFAULT_FAR = 100;
const DEFAULT_FOV = 75;

const DEFAULT_POSITION = { x: 0, y: 1, z: 0 };
const DEFAULT_INTENSITY = 0.5;
const DEFAULT_MAP_SIZE = 512;
const DEFAULT_BIAS = -0.0001;
const WHITE = 0xffffff;

export interface SunLightOptions extends LightOptions {
    near?: number;
    far?: number;
    mapSize?: number;
    bias?: number;
    fov?: number;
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

    constructor(options: SunLightOptions = {}) {
        const {
            color = WHITE,
            intensity = DEFAULT_INTENSITY,
            name = generateRandomName("SunLight"),
        } = options;

        super({ color, intensity, name });
        this.options = options;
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
    }

    setShadowCameraNearFar = (near = DEFAULT_NEAR, far = DEFAULT_FAR): void => {
        this.near = near;
        this.far = far;

        const d = this.far / 2;

        this.getBody().shadow.camera.left = -d;
        this.getBody().shadow.camera.right = d;
        this.getBody().shadow.camera.top = d;
        this.getBody().shadow.camera.bottom = -d;

        this.getBody().shadow.camera.near = near;
        this.getBody().shadow.camera.far = far;
        this.getBody().shadow.camera.updateProjectionMatrix();
    };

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

        this.getBody().shadow.mapSize.height = mapSize;
        this.getBody().shadow.mapSize.width = mapSize;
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

    addHelpers({
        holderName = "sunlightholder",
        holderSize = 0.05,
        targetHolderName = "targetholder",
        targetHolderSize = 0.05,
    }: LightHelpersOptions = {}): void {
        this.helper = new DirectionalLightHelper(this.getBody(), 5);
        this.shadowHelper = new CameraHelper(this.getBody().shadow.camera);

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

        this.addHolder(holderName, holderSize);
        this.addTargetHolder(targetHolderName, targetHolderSize);

        this.isUsingHelper = true;
    }

    update(dt: number): void {
        super.update(dt);
        if (this.usingHelper()) {
            this.helper.update();
            this.shadowHelper.update();
        }

        if (this.hasHolder()) {
            this.setPosition(this.holder.getPosition(), { updateHolder: false });
        }
    }

    toJSON(parseJSON = false) {
        return {
            ...super.toJSON(parseJSON),
            target: parseJSON ? this.getTarget().toJSON(parseJSON) : this.getTarget(),
            bias: this.getBias(),
            mapSize: this.getMapSize(),
            shadowCamera: {
                ...this.getShadowCameraNearFar(),
                fov: this.getShadowCameraFov(),
            },
        };
    }

    static create(data: SunLightData = {}): SunLight {
        const { color, intensity, name, position, bias, mapSize, shadowCamera } = data;
        const { near, far, fov } = shadowCamera || {};
        return new SunLight({ color, intensity, name, position, near, far, mapSize, bias, fov });
    }
}
