import type { Color } from "three";
import Light from "./light";
import type { LightOptions, LightHelpersOptions } from "./light";
import Scene from "../core/Scene";
import Config from "../core/config";

import { PointLight as THREEPointLight, PointLightHelper, CameraHelper } from "three";
import { ENTITY_TYPES } from "../entities/constants";
import { generateRandomName } from "../lib/uuid";

const DEFAULT_NEAR = 0.1;
const DEFAULT_FAR = 100;

const DEFAULT_POSITION = { x: 0, y: 0, z: 0 };
const DEFAULT_INTENSITY = 0.5;
const DEFAULT_DISTANCE = 0;
const DEFAULT_DECAY = 1;
const DEFAULT_MAP_SIZE = 2048;
const DEFAULT_BIAS = -0.0001;
const WHITE = 0xffffff;
const GREEN = 0x2ecc71;

export interface PointLightOptions extends LightOptions {
    distance?: number;
    decay?: number;
    near?: number;
    far?: number;
    mapSize?: number;
    bias?: number;
}

export interface SetPointLightOptions {
    light?: THREEPointLight;
    color?: Color | string | number;
    intensity?: number;
    distance?: number;
    decay?: number;
}

// Serialized point light, as read back by PointLight.create.
export interface PointLightData extends LightOptions {
    distance?: number;
    decay?: number;
    bias?: number;
    mapSize?: number;
    shadowCamera?: { near?: number; far?: number };
}

export default class PointLight extends Light {
    declare body: THREEPointLight & { shadow: { camera: any } } & Record<string, any>;
    declare helper: any;
    declare shadowHelper: any;
    declare near: number;
    declare far: number;
    declare mapSize: number;
    declare bias: number;
    declare distance: number;
    declare decay: number;

    constructor(options: PointLightOptions = {}) {
        const {
            color = WHITE,
            intensity = DEFAULT_INTENSITY,
            name = generateRandomName("PointLight"),
            distance,
            decay,
        } = options;

        super({ color, intensity, name });
        this.options = options;
        this.setLight({ color, intensity, distance, decay });
        this.setEntityType(ENTITY_TYPES.LIGHT.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.LIGHT.SUBTYPES.POINT);
        this.setName(name);
    }

    setLight({
        light,
        color = WHITE,
        intensity = DEFAULT_INTENSITY,
        distance = DEFAULT_DISTANCE,
        decay = DEFAULT_DECAY,
    }: SetPointLightOptions): void {
        if (light) {
            this.setBody({ body: light });
        } else {
            this.setBody({ body: new THREEPointLight(color, intensity) });
            this.setDistance(distance);
            this.setDecay(decay);
        }

        if (this.hasBody()) {
            this.postLightCreation();
        }
    }

    postLightCreation(): void {
        const { position = DEFAULT_POSITION } = this.options;

        this.setPosition(position);
        this.setLightShadows();
        this.addToScene();
    }

    setLightShadows(): void {
        const {
            near = DEFAULT_NEAR,
            far = DEFAULT_FAR,
            mapSize = DEFAULT_MAP_SIZE,
            bias = DEFAULT_BIAS,
        } = this.options;

        if (Config.lights().shadows) {
            this.setCastShadow(true);
            this.setMapSize(mapSize);
            this.setShadowCameraNearFar(near, far);
            this.setBias(bias);
        }
    }

    setDistance(distance = DEFAULT_DISTANCE): void {
        this.distance = distance;

        this.getBody().distance = distance;
    }

    getDistance(): number {
        return this.distance;
    }

    setDecay(decay = DEFAULT_DECAY): void {
        this.decay = decay;

        this.getBody().decay = decay;
    }

    getDecay(): number {
        return this.decay;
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

    addHelpers({
        holderName = "pointlightholder",
        holderSize = 0.05,
    }: LightHelpersOptions = {}): void {
        this.helper = new PointLightHelper(this.getBody(), 2, GREEN);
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

    toJSON(parseJSON?: boolean) {
        return {
            ...super.toJSON(parseJSON),
            distance: this.getDistance(),
            decay: this.getDecay(),
            bias: this.getBias(),
            mapSize: this.getMapSize(),
            shadowCamera: this.getShadowCameraNearFar(),
        };
    }

    static create(data: PointLightData = {}): PointLight {
        const { color, intensity, name, position, distance, decay, bias, mapSize, shadowCamera } =
            data;
        const { near, far } = shadowCamera || {};
        return new PointLight({
            color,
            intensity,
            name,
            position,
            distance,
            decay,
            near,
            far,
            mapSize,
            bias,
        });
    }
}
