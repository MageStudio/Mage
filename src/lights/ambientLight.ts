import type { Color } from "three";
import Light from "./light";
import type { LightOptions, LightHelpersOptions } from "./light";
import { AmbientLight as THREEAmbientLight } from "three";
import { ENTITY_TYPES } from "../entities/constants";
import { generateRandomName } from "../lib/uuid";

const DEFAULT_POSITION = { x: 0, y: 0, z: 0 };
const DEFAULT_INTENSITY = 0.5;
const WHITE = 0xffffff;

export type AmbientLightOptions = LightOptions;

export interface SetAmbientLightOptions {
    light?: THREEAmbientLight;
    color?: Color | string | number;
    intensity?: number;
}

export default class AmbientLight extends Light {
    constructor(options: AmbientLightOptions = {}) {
        const {
            color = WHITE,
            intensity = DEFAULT_INTENSITY,
            name = generateRandomName("AmbientLight"),
        } = options;
        super({ color, intensity, name });

        this.options = options;
        this.setLight({ color, intensity });
        this.setEntityType(ENTITY_TYPES.LIGHT.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.LIGHT.SUBTYPES.AMBIENT);
        this.setName(name);
    }

    setLight({
        light,
        color = WHITE,
        intensity = DEFAULT_INTENSITY,
    }: SetAmbientLightOptions): void {
        if (light) {
            this.setBody({ body: light });
        } else {
            this.setBody({ body: new THREEAmbientLight(color, intensity) });
        }

        if (this.hasBody()) {
            this.postLightCreation();
        }
    }

    postLightCreation(): void {
        const { position = DEFAULT_POSITION } = this.options;

        this.setPosition(position);
        this.addToScene();
    }

    addHelpers({
        holderName = "ambientlightholder",
        holderSize = 0.05,
    }: LightHelpersOptions = {}): void {
        this.addHolder(holderName, holderSize);
        this.isUsingHelper = true;
    }

    update(dt: number): void {
        super.update(dt);
        if (this.usingHelper()) {
            this.setPosition(this.holder.getPosition(), { updateHolder: false });
        }
    }

    static create(data: AmbientLightOptions = {}): AmbientLight {
        const { color, intensity, name, position } = data;
        return new AmbientLight({ color, intensity, name, position });
    }
}
