import Element from "../Element";
import { ENTITY_TYPES } from "../constants";
import type { ElementOptions } from "../Element";
import type { EntityJSON } from "../Entity";
import type { Vector3Like } from "../Entity";

import {
    LineBasicMaterial,
    LineDashedMaterial,
    BufferGeometry,
    Line as THREELine,
    Vector3,
} from "three";

const DEFAULT_LINE_COLOR = 0xffffff;
const DEFAULT_LINE_THICKNESS = 2;

export interface LineOptions extends ElementOptions {
    color?: string | number;
    dashed?: boolean;
    thickness?: number;
}

export default class Line extends Element {
    declare options: LineOptions;
    declare points: Vector3Like[];

    constructor(points: Vector3Like[] = [], options: LineOptions = {}) {
        super({
            points,
            ...options,
        });

        this.points = points;

        const material = this.buildMaterial();
        const geometry = this.getGeometryFromPoints();
        const body = new THREELine(geometry, material);

        this.setBody({ body });
        this.setEntityType(ENTITY_TYPES.MESH.TYPE);
        // @ts-expect-error TODO(ts): setEntitySubType does not exist (setEntitySubtype does), so constructing a Line throws
        this.setEntitySubType(ENTITY_TYPES.MESH.SUBTYPES.LINE);
    }

    postBodyCreation(): void {
        super.postBodyCreation();
        const { dashed = false } = this.options;

        if (dashed) {
            this.body.computeLineDistances();
        }
    }

    buildMaterial(): LineBasicMaterial | LineDashedMaterial {
        const {
            color = DEFAULT_LINE_COLOR,
            dashed = false,
            thickness = DEFAULT_LINE_THICKNESS,
        } = this.options;

        return dashed
            ? new LineDashedMaterial({ color, linewidth: thickness })
            : new LineBasicMaterial({ color, linewidth: thickness });
    }

    getGeometryFromPoints(): BufferGeometry {
        const vectors = this.points.map(({ x = 0, y = 0, z = 0 }) => new Vector3(x, y, z));

        return new BufferGeometry().setFromPoints(vectors);
    }

    // TODO(ts): writes the legacy Geometry `vertices` fields, which a BufferGeometry ignores
    updatePoints = (points: Vector3Like[]): void => {
        const vectors = points.map(({ x, y, z }) => new Vector3(x, y, z));
        this.body.geometry.vertices = vectors;
        this.body.geometry.verticesNeedUpdate = true;
    };

    setThickness(thickness = DEFAULT_LINE_THICKNESS): void {
        const numericThickness = Number(thickness) || DEFAULT_LINE_THICKNESS;
        this.body.material.linewidth = numericThickness;
    }

    toJSON(parseJSON = false): EntityJSON {
        if (this.isSerializable()) {
            return {
                ...super.toJSON(parseJSON),
                points: this.points,
            };
        }
    }

    static create(data: any = {}): Line {
        return new Line(data.points, data.options);
    }
}
