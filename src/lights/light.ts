import { ENTITY_TYPES } from "../entities/constants";
import Entity from "../entities/Entity";
import type { EntityOptions, EntityJSON, Vector3Like } from "../entities/Entity";
import type { Color } from "three";

import Lights from "./Lights";
import Scene from "../core/Scene";
import { TAGS } from "../lib/constants";
import { LIGHT_HOLDER_MODEL_NOT_FOUND, LIGHT_NOT_FOUND } from "../lib/messages";
import { generateRandomName } from "../lib/uuid";
import { tweenTo } from "../lib/easing";
import HelperSprite from "../entities/base/HelperSprite";
import { serializeColor } from "../lib/meshUtils";

// Options accepted by the base Light constructor.
export interface LightOptions extends EntityOptions {
    color?: any;
    intensity?: number;
    name?: string;
    position?: Partial<Vector3Like>;
}

// Options for addHelpers; the target fields apply only to lights with a target.
export interface LightHelpersOptions {
    holderName?: string;
    holderSize?: number;
    targetHolderName?: string;
    targetHolderSize?: number;
}

export interface SetPositionOptions {
    updateHolder?: boolean;
}

export default class Light extends Entity {
    declare color: any;
    declare intensity: number;
    declare isLightOn: boolean;
    declare isUsingHelper: boolean | undefined;
    declare holder: HelperSprite | undefined;
    declare target: any;
    declare targetHolder: HelperSprite;
    declare castShadow: boolean;

    constructor({ color, intensity, name }: LightOptions) {
        super({ name });
        this.color = color;
        this.intensity = intensity;
        this.name = name || generateRandomName("Light");
        this.isLightOn = false;
        this.body = undefined;

        // helper body for this light
        this.isUsingHelper = undefined;
        // holder body representing the light
        this.holder = undefined;
        // target body for the light (only used by directional light)
        this.target = undefined;

        this.setEntityType(ENTITY_TYPES.LIGHT.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.LIGHT.SUBTYPES.DEFAULT);

        Lights.add(this);
    }

    addToScene(): void {
        if (this.hasBody()) {
            Scene.add(this.body, this);
            // When a new light is added to the scene, all materials need
            // their shaders recompiled so THREE.js picks up the updated
            // shadow-casting light count (NUM_DIR_LIGHT_SHADOWS, etc.).
            Scene.updateChildren();
        }
    }

    addHolder = (name = "lightholder", size = 0.05): boolean => {
        const holderSprite = new HelperSprite(size, size, name, { name });

        if (holderSprite) {
            holderSprite.setSizeAttenuation(false);
            holderSprite.setDepthTest(false);
            holderSprite.setDepthWrite(false);
            holderSprite.setSerializable(false);
            holderSprite.setPosition(this.getPosition());
            holderSprite.addTags([TAGS.HELPER, TAGS.LIGHTS.HELPER, TAGS.LIGHTS.HOLDER, name]);

            holderSprite.setHelperTarget(this);

            this.holder = holderSprite;

            return true;
        } else {
            console.warn(LIGHT_HOLDER_MODEL_NOT_FOUND);
            return false;
        }
    };

    addTargetHolder = (name = "targetholder", size = 0.05): void => {
        const targetSprite = new HelperSprite(size, size, name, { name });

        if (targetSprite) {
            targetSprite.setSizeAttenuation(false);
            targetSprite.setDepthTest(false);
            targetSprite.setDepthWrite(false);
            targetSprite.setSerializable(false);
            targetSprite.setPosition(
                // TODO(ts): getTarget is only defined by subclasses (Sun, Spot)
                (this as any).getTarget().getPosition(),
            );
            targetSprite.addTags([TAGS.LIGHTS.HELPER, TAGS.LIGHTS.TARGET, name]);

            targetSprite.setHelperTarget(this);

            targetSprite.getBody().add(this.getBody().target);

            this.targetHolder = targetSprite;
        }
    };

    usingHelper(): boolean {
        return !!this.isUsingHelper;
    }

    hasHolder(): boolean {
        return !!this.holder;
    }

    hasTarget(): boolean {
        return false;
    }

    // TODO(ts): returns a plain {x, y, z} while Entity.getPosition returns a Vector3
    getPosition(): any {
        return {
            x: this.body.position.x,
            y: this.body.position.y,
            z: this.body.position.z,
        };
    }

    setPosition(
        where: Partial<Vector3Like>,
        { updateHolder = true }: SetPositionOptions = {},
    ): void {
        const position = {
            ...this.getPosition(),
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

    isAlreadyOn(): boolean {
        return this.hasBody() && this.body.intensity === this.intensity;
    }

    isAlreadyOff(): boolean {
        return this.hasBody() && this.body.intensity <= 0;
    }

    setIntensity(value: number): void {
        if (this.hasBody()) {
            this.body.intensity = value;
            this.intensity = value;
        }
    }

    getIntensity(): number | undefined {
        if (this.hasBody()) {
            return this.body.intensity;
        }
    }

    setColor(color: any): void {
        if (color && typeof color === "object" && "r" in color && "g" in color && "b" in color) {
            this.body.color.setRGB(color.r, color.g, color.b);
        } else {
            this.body.color.set(color);
        }
    }

    getColor(): Color | any {
        return this.body.color;
    }

    setCastShadow(castShadow: boolean): void {
        this.castShadow = castShadow;

        this.getBody().castShadow = castShadow;

        // Changing shadow-casting state alters the number of active shadow
        // maps, so every material must recompile its shader.
        Scene.updateChildren();
    }

    getCastShadow(): boolean {
        return this.castShadow;
    }

    dim(value: number = this.getIntensity(), time = 250): Promise<any> {
        const intensity = this.getIntensity();
        const onUpdate = (value: number) => !this.isDisposed() && this.setIntensity(value);
        return tweenTo(intensity, value, { time, onUpdate });
    }

    on(time = 500): void {
        if (this.hasBody()) {
            this.dim(this.intensity, time).then(() => (this.isLightOn = true));
        } else {
            console.log(LIGHT_NOT_FOUND);
        }
    }

    off(time = 500): void {
        if (this.hasBody()) {
            this.dim(0, time).then(() => (this.isLightOn = false));
        } else {
            console.log(LIGHT_NOT_FOUND);
        }
    }

    toJSON(parseJSON = false): EntityJSON | undefined {
        if (this.isSerializable()) {
            return {
                ...super.toJSON(parseJSON),
                type: this.getEntityType(),
                color: parseJSON ? serializeColor(this.getColor()) : this.getColor(),
                intensity: this.getIntensity(),
                name: this.getName(),
                castShadow: this.getCastShadow(),
            };
        }
    }
}
