import { SphereGeometry, MeshBasicMaterial } from "three";
import Element from "../Element";
import { ENTITY_TYPES } from "../constants";
import Color from "../../lib/Color";
import type { ElementOptions } from "../Element";
import type { EntityJSON } from "../Entity";

export default class Sphere extends Element {
    declare radius: number;
    declare color: string | number;

    constructor(
        radius = 10,
        color: string | number = Color.randomColor(true),
        options: ElementOptions = {},
    ) {
        super({
            radius,
            color,
            ...options,
        });

        this.radius = radius;
        this.color = color;

        const segments = 32;

        const geometry = new SphereGeometry(radius, segments, segments);
        const material = new MeshBasicMaterial({
            color,
            wireframe: false,
            ...options,
        });

        this.setBody({ geometry, material });
        this.setEntityType(ENTITY_TYPES.MESH.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.MESH.SUBTYPES.SPHERE);
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            return {
                ...super.toJSON(parseJSON),
                radius: this.radius,
                color: this.color,
            };
        }
    }

    static create(data: any = {}): Sphere {
        return new Sphere(data.radius, data.color, data.options);
    }
}
