import type { Color } from "three";
import Light from "./light";
import type { LightOptions, LightHelpersOptions } from "./light";
import Config from "../core/config";
import Element from "../entities/Element";
import { SpotLight as THREESpotLight, SpotLightHelper, CameraHelper, Object3D } from "three";
import Scene from "../core/Scene";
import { ENTITY_TYPES } from "../entities/constants";
import { generateRandomName } from "../lib/uuid";

const DEFAULT_NEAR = 0.1;
const DEFAULT_FAR = 100;

const DEFAULT_POSITION = { x: 0, y: 0, z: 0 };
const DEFAULT_INTENSITY = 0.5;
const DEFAULT_MAP_SIZE = 2048;
const DEFAULT_BIAS = -0.0001;
const WHITE = 0xffffff;
const GREEN = 0x2ecc71;

const DEFAULT_SPOTLIGHT_ANGLE = 0.32;
const DEFAULT_SPOTLIGHT_PENUMBRA = 0.5;
const DEFAULT_SPOTLIGHT_DECAY = 2;

export interface SpotLightOptions extends LightOptions {
    distance?: number;
    angle?: number;
    penumbra?: number;
    decay?: number;
    near?: number;
    far?: number;
    mapSize?: number;
    bias?: number;
}

export interface SetSpotLightOptions {
    light?: THREESpotLight;
    color?: Color | string | number;
    intensity?: number;
    distance?: number;
    angle?: number;
    penumbra?: number;
    decay?: number;
}

// Serialized spot light, as read back by SpotLight.create.
export interface SpotLightData extends LightOptions {
    distance?: number;
    angle?: number;
    penumbra?: number;
    decay?: number;
    bias?: number;
    mapSize?: number;
    shadowCamera?: { near?: number; far?: number };
}

export default class SpotLight extends Light {
    declare body: THREESpotLight & { shadow: { camera: any } } & Record<string, any>;
    declare helper: any;
    declare shadowHelper: any;
    declare near: number;
    declare far: number;
    declare mapSize: number;
    declare bias: number;
    declare distance: number;
    declare angle: number;
    declare penumbra: number;
    declare decay: number;

    constructor(options: SpotLightOptions = {}) {
        const {
            color = WHITE,
            intensity = DEFAULT_INTENSITY,
            name = generateRandomName("SpotLight"),
            distance = DEFAULT_FAR,
            angle = DEFAULT_SPOTLIGHT_ANGLE,
            penumbra = DEFAULT_SPOTLIGHT_PENUMBRA,
            decay = DEFAULT_SPOTLIGHT_DECAY,
        } = options;

        super({ color, intensity, name });
        this.options = options;
        this.setLight({ color, intensity, distance, angle, penumbra, decay });
        this.setEntityType(ENTITY_TYPES.LIGHT.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.LIGHT.SUBTYPES.SPOT);
        this.setName(name);
    }

    setLight({
        light,
        color = WHITE,
        intensity = DEFAULT_INTENSITY,
        distance,
        angle,
        penumbra,
        decay,
    }: SetSpotLightOptions): void {
        if (light) {
            this.setBody({ body: light });
        } else {
            this.setBody({
                body: new THREESpotLight(color, intensity),
            });
            this.setDistance(distance);
            this.setAngle(angle);
            this.setPenumbra(penumbra);
            this.setDecay(decay);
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
        } = this.options;

        if (Config.lights().shadows) {
            this.setCastShadow(true);
            this.setMapSize(mapSize);
            this.setShadowCameraNearFar(near, far);
            this.setBias(bias);
        }
    }

    setDistance(distance = DEFAULT_FAR): void {
        this.distance = distance;

        this.getBody().distance = distance;
    }

    getDistance(): number {
        return this.distance;
    }

    setAngle(angle = DEFAULT_SPOTLIGHT_ANGLE): void {
        this.angle = angle;

        this.getBody().angle = angle;
    }

    getAngle(): number {
        return this.angle;
    }

    setPenumbra(penumbra = DEFAULT_SPOTLIGHT_PENUMBRA): void {
        this.penumbra = penumbra;

        this.getBody().penumbra = penumbra;
    }

    getPenumbra(): number {
        return this.penumbra;
    }

    setDecay(decay = DEFAULT_SPOTLIGHT_DECAY): void {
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

    setTarget(target: Element): void {
        this.target = target;
        this.getBody().target = target.getBody();
        Scene.add(this.getBody().target, null, false);
    }

    getTarget(): any {
        return this.target;
    }

    addHelpers({
        holderName = "spotlightholder",
        holderSize = 0.05,
        targetHolderName = "targetholder",
        targetHolderSize = 0.05,
    }: LightHelpersOptions = {}): void {
        this.helper = new SpotLightHelper(this.getBody(), GREEN);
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

    hasTarget(): boolean {
        return !!this.target;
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
            distance: this.getDistance(),
            decay: this.getDecay(),
            bias: this.getBias(),
            mapSize: this.getMapSize(),
            shadowCamera: this.getShadowCameraNearFar(),
            penumbra: this.getPenumbra(),
            angle: this.getAngle(),
        };
    }

    static create(data: SpotLightData = {}): SpotLight {
        const {
            color,
            intensity,
            name,
            position,
            distance,
            angle,
            penumbra,
            decay,
            bias,
            mapSize,
            shadowCamera,
        } = data;
        const { near, far } = shadowCamera || {};
        return new SpotLight({
            color,
            intensity,
            name,
            position,
            distance,
            angle,
            penumbra,
            decay,
            near,
            far,
            mapSize,
            bias,
        });
    }
}
