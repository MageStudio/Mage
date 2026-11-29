import Element from "../Element";
import { ENTITY_TYPES } from "../constants";
// TODO(ts): AnimatedSprite is unused and broken: three 0.126 exports neither THREESprite nor
// SpriteNodeMaterial, and Images.get is an instance method called here on the class.
import { Images } from "../../images/Images";
import type { ElementOptions } from "../Element";
import type { EntityJSON } from "../Entity";

// @ts-expect-error TODO(ts): see above, these names are not exported by three
import { THREESprite, SpriteNodeMaterial } from "three";

export default class AnimatedSprite extends Element {
    declare width: number;
    declare height: number;
    declare spriteTexture: string;

    constructor(width = 20, height = 20, spriteTexture?: string, options: ElementOptions = {}) {
        super(options);

        const material = new SpriteNodeMaterial({
            // @ts-expect-error TODO(ts): Images.get is not static
            map: Images.get(spriteTexture),
            ...options,
        });

        const body = new THREESprite(material);
        body.scale.x = width;
        body.scale.y = height;

        this.width = width;
        this.height = height;
        this.spriteTexture = spriteTexture;

        this.setBody({ body });
        this.setEntityType(ENTITY_TYPES.SPRITE.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.SPRITE.SUBTYPES.ANIMATED_SPRITE);
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            return {
                ...super.toJSON(parseJSON),
                width: this.width,
                height: this.height,
                spriteTexture: this.spriteTexture,
            };
        }
    }

    static create(data: any = {}): AnimatedSprite {
        const { width, height, spriteTexture, options } = data;

        return new AnimatedSprite(width, height, spriteTexture, options);
    }
}
