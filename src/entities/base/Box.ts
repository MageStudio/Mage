import { BoxGeometry, MeshBasicMaterial } from "three";
import Element from "../Element";
import { ENTITY_TYPES } from "../constants";
import Color from "../../lib/Color";
import type { ElementOptions } from "../Element";
import type { EntityJSON } from "../Entity";

export default class Box extends Element {
    declare width: number;
    declare height: number;
    declare depth: number;
    declare color: string | number;

    constructor(
        width = 10,
        height = 10,
        depth = 10,
        color: string | number = Color.randomColor(true),
        options: ElementOptions = {},
    ) {
        super({
            width,
            height,
            depth,
            color,
            ...options,
        });

        this.width = width;
        this.height = height;
        this.depth = depth;
        this.color = color;

        const geometry = new BoxGeometry(width, height, depth);
        const material = new MeshBasicMaterial({
            color,
            wireframe: false,
            ...options,
        });

        this.setBody({ geometry, material });
        this.setEntityType(ENTITY_TYPES.MESH.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.MESH.SUBTYPES.BOX);
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            return {
                ...super.toJSON(parseJSON),
                width: this.width,
                height: this.height,
                depth: this.depth,
                color: this.color,
            };
        }
    }

    static create(data: any = {}): Box {
        const { width, height, depth, color, options } = data;

        return new Box(width, height, depth, color, options);
    }
}
