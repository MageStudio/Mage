import { ENTITY_TYPES } from "../constants";
import Sprite from "./Sprite";
import type Entity from "../Entity";
import type { SpriteOptions } from "./Sprite";

export default class HelperSprite extends Sprite {
    declare helperTarget: Entity | undefined;

    constructor(
        ...options: [
            width?: number,
            height?: number,
            spriteTexture?: string,
            options?: SpriteOptions,
        ]
    ) {
        super(...options);

        this.helperTarget = undefined;
        this.setEntityType(ENTITY_TYPES.HELPER.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.HELPER.SUBTYPES.HELPER_SPRITE);

        // Set to layer 1 ONLY so mirrors don't render helper sprites
        // Main camera must enable layer 1 to see these
        if (this.hasBody()) {
            this.getBody().layers.set(1);
        }
    }

    setHelperTarget(element: Entity): void {
        this.helperTarget = element;
    }

    getHelperTarget(): Entity | undefined {
        return this.helperTarget;
    }
}
