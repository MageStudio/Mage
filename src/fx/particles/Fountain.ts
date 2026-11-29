import Proton from "three.proton";
import ProtonParticleEmitter from "./ProtonParticleEmitter";
import PALETTES from "../../lib/palettes";
import { ENTITY_TYPES } from "../../entities/constants";
import type { ProtonParticleEmitterOptions } from "./ProtonParticleEmitter";

const getFountainRate = () => new Proton.Rate(new Proton.Span(5, 10), new Proton.Span(0.05, 0.1));

const getFountainInitializers = (size, strength) => [
    new Proton.Mass(1),
    new Proton.Life(2, 4),
    new Proton.Radius(size / 2, size),
    new Proton.Position(new Proton.SphereZone(size / 2)),
    new Proton.V(new Proton.Span(strength, strength * 1.5), new Proton.Vector3D(0, 1, 0), 30),
];

const getFountainBehaviours = (gravity, colors) => [
    new Proton.Alpha(1, 0, Infinity, Proton.easeOutSine),
    new Proton.Scale(new Proton.Span(1, 1.5), 0.1),
    new Proton.G(gravity),
    new Proton.Color(colors[0], colors[1], Infinity, Proton.easeLinear),
    new Proton.RandomDrift(1, 0, 1, 0.5),
];

export interface FountainOptions extends ProtonParticleEmitterOptions {
    texture?: any;
    size?: number;
    strength?: number;
    gravity?: number;
    colors?: any[];
    autoEmit?: boolean;
    emitWhenEditing?: boolean;
}

export default class Fountain extends ProtonParticleEmitter {
    constructor(options: FountainOptions = {}) {
        const {
            texture,
            size = 5,
            strength = 25,
            gravity = 3,
            colors = [PALETTES.FRENCH.FLAT_FLESH, PALETTES.FRENCH.MELON_MELODY],
            autoEmit = false,
            emitWhenEditing = false,
            ...rest
        } = options;

        const fountainOptions = {
            rate: getFountainRate(),
            texture,
            initializers: getFountainInitializers(size, strength),
            behaviours: getFountainBehaviours(gravity, colors),
            autoEmit,
            emitWhenEditing,
            ...rest,
        };

        super(fountainOptions);
        this.setPreset("fountain");
        this.setEntitySubtype(ENTITY_TYPES.PARTICLE.SUBTYPES.FOUNTAIN);
        this.setParticleConfig({
            texture,
            size,
            strength,
            gravity,
            colors,
            autoEmit,
            emitWhenEditing,
        });
    }

    rebuild(): void {
        const config = this.getParticleConfig();
        const {
            texture,
            size = 5,
            strength = 25,
            gravity = 3,
            colors = [PALETTES.FRENCH.FLAT_FLESH, PALETTES.FRENCH.MELON_MELODY],
        } = config;

        this.rebuildSystem({
            rate: getFountainRate(),
            initializers: getFountainInitializers(size, strength),
            behaviours: getFountainBehaviours(gravity, colors),
            texture,
        });
    }

    setSize(size: number): void {
        this.particleConfig.size = size;
        this.rebuild();
    }

    getSize(): number {
        return this.particleConfig.size;
    }

    setStrength(strength: number): void {
        this.particleConfig.strength = strength;
        this.rebuild();
    }

    getStrength(): number {
        return this.particleConfig.strength;
    }

    setGravity(gravity: number): void {
        this.particleConfig.gravity = gravity;
        this.rebuild();
    }

    getGravity(): number {
        return this.particleConfig.gravity;
    }

    setColors(colors: any[]): void {
        this.particleConfig.colors = colors;
        this.rebuild();
    }

    getColors(): any[] {
        return this.particleConfig.colors;
    }
}
