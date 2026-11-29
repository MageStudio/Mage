import { Vector3, CatmullRomCurve3 } from "three";
import Line from "./Line";
import { ENTITY_TYPES } from "../constants";
import type { LineOptions } from "./Line";
import type { Vector3Like } from "../Entity";

const DEFAULT_CURVE_LINE_DIVISIONS = 20;

export interface CurveLineOptions extends LineOptions {
    divisions?: number;
}

export default class CurveLine extends Line {
    declare curve: Vector3[];

    constructor(points: Vector3Like[] = [], options: CurveLineOptions = {}) {
        const { divisions = DEFAULT_CURVE_LINE_DIVISIONS } = options;
        const curve = CurveLine.genereateCurve(points, divisions);

        super(curve, options);

        this.curve = curve;
        this.setEntitySubtype(ENTITY_TYPES.MESH.SUBTYPES.CURVE_LINE);
    }

    static genereateCurve(points: Vector3Like[], divisions: number): Vector3[] {
        return new CatmullRomCurve3(points.map(({ x, y, z }) => new Vector3(x, y, z))).getPoints(
            divisions,
        );
    }

    static create(data: any = {}): CurveLine {
        return new CurveLine(data.points, data.options);
    }
}
