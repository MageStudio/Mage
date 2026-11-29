import Proton from "three.proton";
import ParticleEmitterGroup from "./ParticleEmitterGroup";
import ProtonParticleEmitter from "./ProtonParticleEmitter";
import { ENTITY_TYPES } from "../../entities/constants";
import type { ParticleEmitterGroupOptions } from "./ParticleEmitterGroup";

const DEFAULT_SIZE = 4;

const getSparksInitializers = (size = DEFAULT_SIZE) => [
    new Proton.Mass(0.1),
    new Proton.Radius(size * 0.3),
    new Proton.Life(1),
    new Proton.Position(new Proton.SphereZone(size * 1.5)),
];

const getSparksBehaviours = (size = DEFAULT_SIZE) => [
    new Proton.Alpha(1, 0),
    new Proton.RandomDrift(size * 0.75, size * 0.75, size * 0.75, 0.5),
    new Proton.Color("#ffffff"),
    new Proton.Scale(1, 0.1),
];

const getSparksRate = () => new Proton.Rate(50, 0.5);
const getDebrisRate = () => new Proton.Rate(10, 0.4);
const getFireRate = () => new Proton.Rate(10, 0.4);

const getDebrisInitializers = (size = DEFAULT_SIZE) => [
    new Proton.Mass(10),
    new Proton.Radius(size * 0.25),
    new Proton.Life(2),
    new Proton.Position(new Proton.SphereZone(size * 0.75)),
];

const getDebrisBehaviours = (size = DEFAULT_SIZE) => {
    const zone = new Proton.BoxZone(0, 50, 0, 300, 100, 300);
    zone.friction = 0.95;
    zone.max = 7;
    return [
        new Proton.Alpha(1, 0),
        new Proton.CrossZone(zone, "bound"),
        new Proton.Repulsion(new Proton.Vector3D(0, 0, 0), size * 12.5, size * 1.5),
        new Proton.G(3),
        new Proton.Color("#95a5a6", "#000000"),
    ];
};

const getFireInitializers = (size = DEFAULT_SIZE) => [
    new Proton.Mass(1),
    new Proton.Radius(size * 1.5),
    new Proton.Life(0.2, 0.5),
    new Proton.Position(new Proton.SphereZone(size * 1.25)),
];

const getFireBehaviours = () => [
    new Proton.Alpha(1, 0),
    new Proton.Scale(1, 2),
    new Proton.Color("#c0392b", "#f1c40f"),
];
export interface ExplosionOptions extends ParticleEmitterGroupOptions {
    texture?: any;
    hasDebris?: boolean;
    size?: number;
    autoEmit?: boolean;
    emitWhenEditing?: boolean;
}

export default class Explosion extends ParticleEmitterGroup {
    constructor(options: ExplosionOptions = {}) {
        const {
            texture = false,
            hasDebris = false,
            size = DEFAULT_SIZE,
            autoEmit = false,
            emitWhenEditing = false,
        } = options;

        const sparks = new ProtonParticleEmitter({
            rate: getSparksRate(),
            texture,
            initializers: getSparksInitializers(size),
            behaviours: getSparksBehaviours(size),
            skipSceneAdd: true,
        });
        const fire = new ProtonParticleEmitter({
            rate: getFireRate(),
            texture,
            initializers: getFireInitializers(size),
            // TODO(ts): getFireBehaviours ignores its argument
            // @ts-expect-error: known type error, see the TODO above
            behaviours: getFireBehaviours(size),
            skipSceneAdd: true,
        });

        const system = [sparks, fire];

        if (hasDebris) {
            system.push(
                new ProtonParticleEmitter({
                    rate: getDebrisRate(),
                    texture,
                    initializers: getDebrisInitializers(size),
                    behaviours: getDebrisBehaviours(size),
                    skipSceneAdd: true,
                }),
            );
        }

        const name = "ExplosionGroup";

        super({ system, name, autoEmit, emitWhenEditing });
        this.setPreset("explosion");
        this.setEntitySubtype(ENTITY_TYPES.PARTICLE.SUBTYPES.EXPLOSION);
        this.setParticleConfig({
            texture,
            hasDebris,
            size,
            autoEmit,
            emitWhenEditing,
            emitMode: "burst",
        });
    }

    rebuild(): void {
        const config = this.getParticleConfig();
        const { texture = false, size = DEFAULT_SIZE } = config;

        const emitters = Array.from(this.system.values());
        // Rebuild sparks (first emitter)
        if (emitters[0]) {
            emitters[0].rebuildSystem({
                rate: getSparksRate(),
                initializers: getSparksInitializers(size),
                behaviours: getSparksBehaviours(size),
                texture,
            });
        }
        // Rebuild fire (second emitter)
        if (emitters[1]) {
            emitters[1].rebuildSystem({
                rate: getFireRate(),
                initializers: getFireInitializers(size),
                // TODO(ts): getFireBehaviours ignores its argument
                // @ts-expect-error: known type error, see the TODO above
                behaviours: getFireBehaviours(size),
                texture,
            });
        }
        // Rebuild debris (third emitter, if exists)
        if (emitters[2]) {
            emitters[2].rebuildSystem({
                rate: getDebrisRate(),
                initializers: getDebrisInitializers(size),
                behaviours: getDebrisBehaviours(size),
                texture,
            });
        }
    }

    setSize(size: number): void {
        this.particleConfig.size = size;
        this.rebuild();
    }

    getSize(): number {
        return this.particleConfig.size;
    }

    setTexture(texture: any): void {
        this.particleConfig.texture = texture;
        this.rebuild();
    }

    getTexture(): any {
        return this.particleConfig.texture;
    }
}
