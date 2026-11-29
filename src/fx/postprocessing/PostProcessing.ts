import EffectComposer from "./passes/EffectComposer";
import RenderPass from "./passes/RenderPass";
import Scene from "../../core/Scene";
import HueSaturationEffect from "./HueSaturationEffect";
import SepiaEffect from "./SepiaEffect";
import BloomPass from "./BloomPass";
import DepthOfField from "./DepthOfField";
import SelectiveOutline from "./SelectiveOutline";
import GlitchEffect from "./GlitchEffect";
import { EFFECTS } from "../../lib/constants";
import { EFFECT_COULD_NOT_BE_CREATED, EFFECT_UNAVAILABLE } from "../../lib/messages";
import Config from "../../core/config";
import PixelEffect from "./PixelEffect";
import OutlineEffect from "./OutlineEffect";

export interface EffectDescription {
    effect: any;
    isClass: boolean;
}

export class PostProcessing {
    declare map: { [effectId: string]: EffectDescription };
    declare effects: any[];
    declare customs: any[];
    declare enabled: boolean;
    declare composer: EffectComposer | undefined;

    constructor() {
        this.map = {
            [EFFECTS.SEPIA]: {
                effect: SepiaEffect,
                isClass: false,
            },
            [EFFECTS.HUE_SATURATION]: {
                effect: HueSaturationEffect,
                isClass: false,
            },
            [EFFECTS.BLOOM]: {
                effect: BloomPass,
                isClass: true,
            },
            [EFFECTS.DEPTH_OF_FIELD]: {
                effect: DepthOfField,
                isClass: true,
            },
            [EFFECTS.SELECTIVE_OUTLINE]: {
                effect: SelectiveOutline,
                isClass: true,
            },
            [EFFECTS.GLITCH]: {
                effect: GlitchEffect,
                isClass: true,
            },
            [EFFECTS.PIXEL]: {
                effect: PixelEffect,
                isClass: true,
            },
            [EFFECTS.OUTLINE]: {
                effect: OutlineEffect,
                isClass: true,
            },
        };

        this.effects = [];
        this.customs = [];
        this.enabled = false;
    }

    isEnabled = (): boolean => this.enabled && (!!this.effects.length || !!this.customs.length);

    init = (): void => {
        const { enabled = false } = Config.postprocessing();
        this.enabled = enabled;

        if (enabled) {
            window.addEventListener("resize", this.onWindowResize, false);

            this.composer = new EffectComposer(Scene.getRenderer());
            this.composer.addPass(new RenderPass(Scene.getScene(), Scene.getCameraBody()));
        }
    };

    dispose = (): void => {
        window.removeEventListener("resize", this.onWindowResize);

        // effects are also in composer.passes; a Set avoids disposing them twice
        const disposables = new Set([
            ...(this.composer ? this.composer.passes : []),
            ...this.effects,
            ...this.customs,
        ]);

        disposables.forEach((item: any) => {
            if (item && typeof item.dispose === "function") item.dispose();
        });

        if (this.composer) {
            this.composer.dispose();
        }

        this.composer = undefined;
        this.effects = [];
        this.customs = [];
    };

    onWindowResize = (): void => {
        const { h, w } = Config.screen();

        this.composer.setSize(w, h);

        this.effects.forEach(effect => {
            if (effect.onWindowResize) {
                effect.onWindowResize();
            }
        });
    };

    get(id: string): EffectDescription | null {
        return this.map[id] || null;
    }

    static createEffect({ effect, isClass }: EffectDescription, options?: any): any {
        let pass: any;
        if (effect && !isClass) {
            pass = effect(options);
        } else if (effect && isClass) {
            pass = new effect(options);
        }

        return pass;
    }

    addEffectToComposer = (effect: any): void => {
        this.composer.addPass(effect);
        this.effects.push(effect);
        this.composer.ensureLastPassIsRendered();
    };

    addEffectToCustomEffects = (effect: any): void => {
        this.customs.push(effect);
    };

    add = (desiredEffect: string | EffectDescription, options: any = {}): any => {
        let effect: any;
        if (typeof desiredEffect === "string") {
            const effectDescription = this.get(desiredEffect);
            if (effectDescription) {
                effect = PostProcessing.createEffect(effectDescription, options);
            } else {
                console.error(EFFECT_UNAVAILABLE);
                return;
            }
        } else {
            effect = PostProcessing.createEffect(desiredEffect, options);
        }

        if (effect) {
            if (effect.isPass) {
                this.addEffectToComposer(effect);
            } else {
                this.addEffectToCustomEffects(effect);
            }

            return effect;
        } else {
            console.error(EFFECT_COULD_NOT_BE_CREATED);
        }
    };

    render(dt?: number): void {
        const scene = Scene.getScene();
        const camera = Scene.getCameraBody();

        this.composer.render(dt);
        this.customs.forEach(e => e.render(scene, camera, dt));
    }
}

export default new PostProcessing();
