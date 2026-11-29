import Particles, { PARTICLES } from "../../fx/particles/Particles";

import BaseScript from "../BaseScript";

export interface TrailsOptions {
    texture?: boolean | string;
    size?: number;
}

export default class Trails extends BaseScript {
    declare element: any;
    declare emitter: any;

    constructor() {
        super("Trails");
    }

    start(element: any, { texture = false, size }: TrailsOptions = {}): void {
        this.element = element;
        this.emitter = Particles.add(PARTICLES.TRAIL, { texture, size });

        this.emitter.start(Infinity);
    }

    stop(): void {
        this.emitter.dispose();
    }

    update(): void {
        this.emitter.setPosition(this.element.getPosition());
    }
}
