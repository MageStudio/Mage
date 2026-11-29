import { CascadeShadowMaps } from "./csm/CascadeShadowMaps";
import type { CascadeShadowMapsOptions } from "./csm/CascadeShadowMaps";
import type Light from "./light";

export const POINTLIGHT = "pointlight";
export const AMBIENTLIGHT = "ambientlight";
export const SUNLIGHT = "sunlight";
export const SPOTLIGHT = "spotlight";
export const HEMISPHERELIGHT = "hemisphere";

export class Lights {
    declare lights: Light[];
    declare csm: CascadeShadowMaps | undefined;

    constructor() {
        this.lights = [];
        this.csm = undefined;
    }

    getLights(): Light[] {
        return this.lights;
    }

    isUsingCascadeShadowMaps(): boolean {
        return !!this.csm;
    }

    createCascadeShadowMaps(options: CascadeShadowMapsOptions = {}): CascadeShadowMaps {
        this.csm = new CascadeShadowMaps(options);

        return this.csm;
    }

    add(light: Light): void {
        this.lights.push(light);
    }

    dispose(): void {
        this.lights = [];
        if (this.csm) {
            this.csm.dispose();
            this.csm = undefined;
        }
    }

    update(_dt?: number): void {
        if (this.isUsingCascadeShadowMaps()) {
            this.csm.update();
        }
    }

    toJSON(parseJSON = false): { lights: any[] } {
        return {
            lights: this.lights.map(l => l.toJSON(parseJSON)),
        };
    }
}

export default new Lights();
