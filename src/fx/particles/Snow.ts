import Proton from "three.proton";
import ProtonParticleEmitter from "./ProtonParticleEmitter";
import PALETTES from "../../lib/palettes";
import { ENTITY_TYPES } from "../../entities/constants";
import type { ProtonParticleEmitterOptions } from "./ProtonParticleEmitter";

const getSnowRate = particleCount =>
    new Proton.Rate(
        new Proton.Span(particleCount / 10, particleCount / 5),
        new Proton.Span(0.02, 0.05),
    );

const getSnowInitializers = (size, strength, area) => [
    new Proton.Mass(0.3),
    new Proton.Life(3, 6),
    new Proton.Radius(size / 2, size),
    new Proton.Position(new Proton.BoxZone(area, 0, area)),
    new Proton.V(new Proton.Span(strength / 2, strength), new Proton.Vector3D(0, -1, 0), 15),
];

const getSnowBehaviours = (drift, colors) => [
    new Proton.Alpha(0.8, 0),
    new Proton.Scale(new Proton.Span(0.5, 1), 0.2),
    new Proton.G(0.5),
    new Proton.Color(colors[0], colors[1], Infinity, Proton.easeLinear),
    new Proton.RandomDrift(drift, drift / 4, drift, 0.5),
];

export interface SnowOptions extends ProtonParticleEmitterOptions {
    texture?: any;
    size?: number;
    strength?: number;
    area?: number;
    drift?: number;
    particleCount?: number;
    colors?: any[];
    autoEmit?: boolean;
    emitWhenEditing?: boolean;
}

export default class Snow extends ProtonParticleEmitter {
    constructor(options: SnowOptions = {}) {
        const {
            texture,
            size = 2,
            strength = 30,
            area = 200,
            drift = 3,
            particleCount = 400,
            colors = [PALETTES.BASE.WHITE, PALETTES.BASE.WHITE],
            autoEmit = false,
            emitWhenEditing = false,
            ...rest
        } = options;

        const snowOptions = {
            rate: getSnowRate(particleCount),
            texture,
            initializers: getSnowInitializers(size, strength, area),
            behaviours: getSnowBehaviours(drift, colors),
            autoEmit,
            emitWhenEditing,
            ...rest,
        };

        super(snowOptions);
        this.setPreset("snow");
        this.setEntitySubtype(ENTITY_TYPES.PARTICLE.SUBTYPES.SNOW);
        this.setParticleConfig({
            texture,
            size,
            strength,
            area,
            drift,
            particleCount,
            colors,
            autoEmit,
            emitWhenEditing,
        });
    }

    rebuild(): void {
        const config = this.getParticleConfig();
        const {
            texture,
            size = 2,
            strength = 30,
            area = 200,
            drift = 3,
            particleCount = 400,
            colors = [PALETTES.BASE.WHITE, PALETTES.BASE.WHITE],
        } = config;

        this.rebuildSystem({
            rate: getSnowRate(particleCount),
            initializers: getSnowInitializers(size, strength, area),
            behaviours: getSnowBehaviours(drift, colors),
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

    setArea(area: number): void {
        this.particleConfig.area = area;
        this.rebuild();
    }

    getArea(): number {
        return this.particleConfig.area;
    }

    setDrift(drift: number): void {
        this.particleConfig.drift = drift;
        this.rebuild();
    }

    getDrift(): number {
        return this.particleConfig.drift;
    }

    setParticleCount(particleCount: number): void {
        this.particleConfig.particleCount = particleCount;
        this.rebuild();
    }

    getParticleCount(): number {
        return this.particleConfig.particleCount;
    }

    setColors(colors: any[]): void {
        this.particleConfig.colors = colors;
        this.rebuild();
    }

    getColors(): any[] {
        return this.particleConfig.colors;
    }
}
