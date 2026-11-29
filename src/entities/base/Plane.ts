import Element from "../Element";
import { ENTITY_TYPES } from "../constants";

import { PlaneGeometry, DoubleSide, Vector3, MeshBasicMaterial } from "three";
import Color from "../../lib/Color";
import type { ElementOptions } from "../Element";
import type { EntityJSON } from "../Entity";
import type { Vector3Like } from "../Entity";

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);

export default class Plane extends Element {
    declare height: number;
    declare width: number;
    declare color: string | number;

    constructor(
        height?: number,
        width?: number,
        color: string | number = Color.randomColor(true),
        options: ElementOptions = {},
    ) {
        super({
            height,
            width,
            color,
            ...options,
        });

        this.height = height;
        this.width = width;
        this.color = color;

        const { transparent = false, opacity = 1 } = options;

        const material = new MeshBasicMaterial({ color, side: DoubleSide, transparent, opacity });
        const geometry = new PlaneGeometry(width, height);

        this.setBody({ geometry, material });
        this.setEntityType(ENTITY_TYPES.MESH.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.MESH.SUBTYPES.PLANE);
    }

    static get UP(): Vector3 {
        return UP;
    }
    static get DOWN(): Vector3 {
        return DOWN;
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            return {
                ...super.toJSON(parseJSON),
                height: this.height,
                width: this.width,
                color: this.color,
            };
        }
    }

    face(direction: Vector3Like): void {
        const vector = new Vector3(direction.x, direction.y, direction.z);

        this.body.lookAt(vector);
    }

    static create(data: any = {}): Plane {
        return new Plane(data.height, data.width, data.color, data.options);
    }
}
