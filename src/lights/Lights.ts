import { CascadeShadowMaps } from "./csm/CascadeShadowMaps";
import type { CascadeShadowMapsOptions } from "./csm/CascadeShadowMaps";
import type Light from "./light";

export const POINTLIGHT = "pointlight";
export const AMBIENTLIGHT = "ambientlight";
export const SUNLIGHT = "sunlight";
export const SPOTLIGHT = "spotlight";
export const HEMISPHERELIGHT = "hemisphere";

export type ShadowFocusGetter = () => { x: number; y: number; z: number } | null | undefined;

export class Lights {
    declare lights: Light[];
    declare shadowFocus: ShadowFocusGetter | null;
    declare csm: CascadeShadowMaps | undefined;

    constructor() {
        this.lights = [];
        this.csm = undefined;
        this.shadowFocus = null;
    }

    // The point a camera-following sun centres its square on, instead of the point in front of
    // the camera. Never saved. null puts the default back.
    setShadowFocus(getter: ShadowFocusGetter | null): void {
        this.shadowFocus = typeof getter === "function" ? getter : null;
    }

    getShadowFocus(): ShadowFocusGetter | null {
        return this.shadowFocus;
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
        this.shadowFocus = null;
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
