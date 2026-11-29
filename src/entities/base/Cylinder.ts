import { CylinderGeometry, MeshBasicMaterial } from "three";
import Element from "../Element";
import { ENTITY_TYPES } from "../constants";
import Color from "../../lib/Color";
import type { ElementOptions } from "../Element";
import type { EntityJSON } from "../Entity";

export default class Cylinder extends Element {
    declare radiusTop: number;
    declare radiusBottom: number;
    declare height: number;
    declare color: string | number;

    constructor(
        radiusTop = 10,
        radiusBottom = 10,
        height = 10,
        color: string | number = Color.randomColor(true),
        options: ElementOptions = {},
    ) {
        const segments = 32;

        super({
            radiusTop,
            radiusBottom,
            height,
            color,
            ...options,
        });

        this.radiusTop = radiusTop;
        this.radiusBottom = radiusBottom;
        this.height = height;
        this.color = color;

        const geometry = new CylinderGeometry(radiusTop, radiusBottom, height, segments);
        const material = new MeshBasicMaterial({
            color,
            wireframe: false,
            ...options,
        });

        this.setBody({ geometry, material });
        this.setEntityType(ENTITY_TYPES.MESH.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.MESH.SUBTYPES.CYLINDER);
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            return {
                ...super.toJSON(parseJSON),
                radiusTop: this.radiusTop,
                radiusBottom: this.radiusBottom,
                height: this.height,
                color: this.color,
            };
        }
    }

    static create(data: any = {}): Cylinder {
        const { radiusTop, radiusBottom, height, color, options } = data;

        return new Cylinder(radiusTop, radiusBottom, height, color, options);
    }
}
