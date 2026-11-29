import Images from "../../images/Images";
import Scene from "../../core/Scene";
import { SpriteMaterial, Sprite as THREESprite } from "three";
import Element from "../Element";
import { ENTITY_TYPES } from "../constants";
import { cap } from "../../lib/math";
import { TEXTURES } from "../../lib/constants";
import type { ElementOptions } from "../Element";
import type { EntityJSON } from "../Entity";

const validateAnisotropy = (anisotropy: number): number => {
    const max = Scene.getRenderer().capabilities.getMaxAnisotropy();

    return cap(anisotropy, max);
};

export interface SpriteOptions extends ElementOptions {
    anisotropy?: number;
    sizeAttenuation?: boolean;
    depthTest?: boolean;
    depthWrite?: boolean;
}

export default class Sprite extends Element {
    declare width: number;
    declare height: number;
    declare spriteTexture: string;

    constructor(width = 20, height = 20, spriteTexture?: string, options: SpriteOptions = {}) {
        super({
            width,
            height,
            spriteTexture,
            ...options,
        });

        const {
            anisotropy = 1,
            sizeAttenuation = true,
            depthTest = true,
            depthWrite = true,
            ...rest
        } = options;
        const texture = Images.get(spriteTexture);
        this.recordTexture(spriteTexture, TEXTURES.MAP);

        this.width = width;
        this.height = height;
        this.spriteTexture = spriteTexture;

        const material = new SpriteMaterial({
            map: texture,
            ...rest,
        });

        const body = new THREESprite(material);
        this.setBody({ body });

        this.setAnisotropy(anisotropy);
        this.setWidth(width);
        this.setHeight(height);
        this.setSizeAttenuation(sizeAttenuation);
        this.setDepthTest(depthTest);
        this.setDepthWrite(depthWrite);
        this.setEntityType(ENTITY_TYPES.SPRITE.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.SPRITE.SUBTYPES.DEFAULT);
    }

    // @ts-expect-error TODO(ts): returns the material rotation (a number), not the Euler that Entity.getRotation returns
    getRotation(): number {
        return this.getBody().material.rotation;
    }

    // @ts-expect-error TODO(ts): takes a number, while Entity.setRotation takes an {x, y, z} rotation
    setRotation(rotation: number = this.getRotation()): void {
        const numericRotation = Number(rotation) || 0;
        this.setData("rotation", numericRotation);
        this.getBody().material.rotation = numericRotation;
    }

    setWidth(width: number = this.width): void {
        const numericWidth = Number(width) || 1;
        this.setData("width", numericWidth);
        this.getBody().scale.x = numericWidth;
    }

    setHeight(height: number = this.height): void {
        const numericHeight = Number(height) || 1;
        this.setData("height", numericHeight);
        this.getBody().scale.y = numericHeight;
    }

    setAnisotropy(anisotropy = 1): void {
        const numericAnisotropy = Number(anisotropy) || 1;
        this.setData("anisotropy", numericAnisotropy);
        this.getTexture(TEXTURES.MAP).anisotropy = validateAnisotropy(numericAnisotropy);
    }

    setSizeAttenuation(attenuation = true): void {
        this.setData("sizeAttenuation", attenuation);
        this.getBody().material.sizeAttenuation = attenuation;
    }

    setDepthTest(depthTest = true): void {
        this.setData("depthTest", depthTest);
        this.getBody().material.depthTest = depthTest;
    }

    setDepthWrite(depthWrite = true): void {
        this.setData("depthWrite", depthWrite);
        this.getBody().material.depthWrite = depthWrite;
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            return {
                ...super.toJSON(parseJSON),
                width: this.width,
                height: this.height,
                spriteTexture: this.spriteTexture,
                anisotropy: this.getBody().material.anisotropy,
                sizeAttenuation: this.getBody().material.sizeAttenuation,
                depthTest: this.getBody().material.depthTest,
                depthWrite: this.getBody().material.depthWrite,
            };
        }
    }

    static create(data: any = {}): Sprite {
        const { width, height, spriteTexture, options } = data;

        return new Sprite(width, height, spriteTexture, options);
    }
}
