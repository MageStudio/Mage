import Fountain from "./Fountain";
import Explosion from "./Explosion";
import Fire from "./Fire";
import Rain from "./Rain";
import Snow from "./Snow";
import Trail from "./Trail";
import Burst from "./Burst";

import Scene from "../../core/Scene";
import Proton from "three.proton";
import { INVALID_EMITTER_ID } from "../../lib/messages";
import { PARTICLE_EMITTER_TYPES } from "./constants";
import ParticleEmitter from "./ParticleEmitter";
import type { ParticleEmitterOptions } from "./ParticleEmitter";
import ParticleEmitterGroup from "./ParticleEmitterGroup";
import ProtonParticleEmitter from "./ProtonParticleEmitter";

export const PARTICLES = {
    RAIN: "rain",
    EXPLOSION: "explosion",
    FOUNTAIN: "fountain",
    FIRE: "fire",
    SNOW: "snow",
    TRAIL: "trail",
    BURST: "burst",
};

const { GROUP } = PARTICLE_EMITTER_TYPES;
export type ParticleEmitterLike = ParticleEmitter | ParticleEmitterGroup | ProtonParticleEmitter;

export class Particles {
    declare map: Map<string, any>;
    declare emitters: Map<string, any>;
    declare toDispose: string[];
    declare proton: any;

    constructor() {
        this.map = new Map();
        this.map.set(PARTICLES.RAIN, Rain);
        this.map.set(PARTICLES.EXPLOSION, Explosion);
        this.map.set(PARTICLES.FOUNTAIN, Fountain);
        this.map.set(PARTICLES.FIRE, Fire);
        this.map.set(PARTICLES.SNOW, Snow);
        this.map.set(PARTICLES.TRAIL, Trail);
        this.map.set(PARTICLES.BURST, Burst);

        this.emitters = new Map();
        this.toDispose = [];
    }

    init(): void {
        if (this.isInitialised()) return;
        this.proton = new Proton();
        this.proton.addRender(new Proton.SpriteRender(Scene.getScene()));
    }

    isInitialised(): boolean {
        return !!this.proton;
    }

    get(name: string): any {
        return this.map.get(name) || null;
    }

    registerEmitter(key: string, Emitter: any): void {
        this.map.set(key, Emitter);
    }

    isValidEmitter(emitter: any): boolean {
        return (
            emitter instanceof ParticleEmitter ||
            emitter instanceof ParticleEmitterGroup ||
            emitter instanceof ProtonParticleEmitter
        );
    }

    addParticleEmitter(
        emitter: string | ParticleEmitterLike,
        options: ParticleEmitterOptions = {},
    ): ParticleEmitterLike | undefined {
        return this.add(emitter, options);
    }

    add(
        _emitter: string | ParticleEmitterLike,
        options: ParticleEmitterOptions = {},
    ): ParticleEmitterLike | undefined {
        let emitter: any;
        if (this.isRegisteredEmitter(_emitter)) {
            const Emitter = this.get(_emitter);
            emitter = new Emitter(options);
            this.keepEmitSettings(emitter, options);
        } else if (this.isValidEmitter(_emitter)) {
            emitter = _emitter;
        } else {
            console.log(INVALID_EMITTER_ID);
            return;
        }

        const key = emitter.uuid();
        this.emitters.set(key, emitter);

        // The uuid can change after this (the importer sets it), so forget by the key used here.
        if (emitter instanceof Burst) {
            emitter.onDispose(() => this.emitters.delete(key));
        }

        if (emitter.getType() === GROUP) {
            emitter.forEach((singleEmitter: any) => {
                this.handleSingleParticleEmitterCreation(singleEmitter);
            });
        } else {
            this.handleSingleParticleEmitterCreation(emitter);
        }

        return emitter;
    }

    // The presets build their config from named options only; keep the Emit Mode ones so they
    // survive a save and load. Nothing is emitted here.
    keepEmitSettings(emitter: any, options: any): void {
        const { emitMode, emitDuration } = options || {};

        if (emitMode !== undefined && emitter.setEmitMode) emitter.setEmitMode(emitMode);
        if (emitDuration !== undefined && emitter.setEmitDuration) {
            emitter.setEmitDuration(emitDuration);
        }
    }

    handleSingleParticleEmitterCreation(emitter: any): void {
        if (emitter.isProtonEmitter()) {
            this.addProtonEmitter(emitter);
        }
    }

    addProtonEmitter(emitter: any): void {
        if (!this.isInitialised()) {
            this.init();
        }
        this.proton.addEmitter(emitter.getSystem());
    }

    removeProtonEmitter(emitter: any): void {
        this.proton.removeEmitter(emitter.getSystem());
    }

    isRegisteredEmitter = (name: any): name is string =>
        typeof name === "string" && this.map.has(name);

    hasEmitters = (): boolean => this.emitters.size > 0;

    updateEmitters = (dt: number): void => {
        this.toDispose = [];
        this.emitters.forEach(emitter => {
            this.updateSingleEmitter(emitter, dt);
        });
    };

    updateSingleEmitter(emitter: any, dt: number): void {
        if (emitter instanceof Burst) {
            // Universe already calls `update` on every element; a burst moves only here.
            emitter.step(dt);
        } else if (!emitter.isProtonEmitter()) {
            emitter.update(dt);
        }

        if (emitter.isSystemDead()) {
            this.toDispose.push(emitter.uuid());
        }
    }

    disposeDeadEmitters(): void {
        this.toDispose.forEach(uuid => {
            const emitter = this.emitters.get(uuid);

            if (!emitter) return;

            if (emitter.getType() === GROUP) {
                emitter.forEach((single: any) => {
                    if (single.isProtonEmitter()) this.removeProtonEmitter(single);
                });
            } else if (emitter.isProtonEmitter()) {
                this.removeProtonEmitter(emitter);
            }

            emitter.dispose();

            this.emitters.delete(uuid);
        });
        this.toDispose = [];
    }

    update(dt: number): void {
        if (!this.isInitialised()) return;
        this.proton.update(dt);
        this.updateEmitters(dt);
        this.disposeDeadEmitters();
    }

    dispose(): void {
        if (this.isInitialised()) {
            this.proton.destroy();
            this.proton = null;
        }

        this.emitters.forEach(emitter => {
            if (emitter instanceof Burst) emitter.release();
        });

        this.emitters = new Map();
        this.toDispose = [];
    }
}

export default new Particles();
