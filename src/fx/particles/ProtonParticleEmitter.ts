import Proton from "three.proton";
import { SpriteMaterial, Sprite, AdditiveBlending } from "three";
import ParticleEmitter from "./ParticleEmitter";
import type { ParticleEmitterOptions } from "./ParticleEmitter";
import Images from "../../images/Images";
import PALETTES from "../../lib/palettes";
import { ENTITY_TYPES } from "../../entities/constants";

const DEFAULT_PARTICLE_COLOR = PALETTES.BASE.BLACK;
const SYSTEM_DISPOSE_TIMEOUT = 700;

export interface ProtonParticleEmitterOptions extends ParticleEmitterOptions {
    initializers?: any[];
    behaviours?: any[];
    texture?: any;
    color?: any;
    rate?: any;
    autoEmit?: boolean;
    emitWhenEditing?: boolean;
}

export interface RebuildSystemOptions {
    rate?: any;
    initializers?: any[];
    behaviours?: any[];
    texture?: any;
    color?: any;
}

export default class ProtonParticleEmitter extends ParticleEmitter {
    constructor(options: ProtonParticleEmitterOptions = {}) {
        const {
            initializers = [],
            behaviours = [],
            texture = false,
            color = DEFAULT_PARTICLE_COLOR,
            rate,
            autoEmit = false,
            emitWhenEditing = false,
            ...rest
        } = options;

        const parsedOptions = {
            initializers,
            behaviours,
            texture,
            color,
            rate,
            autoEmit,
            emitWhenEditing,
            ...rest,
        };

        super(parsedOptions);
        this.setEntitySubtype(ENTITY_TYPES.PARTICLE.SUBTYPES.PROTON_EMITTER);

        if (autoEmit || emitWhenEditing) {
            this.emit();
        }
    }

    isProtonEmitter(): boolean {
        return true;
    }
    isSystemDead(): boolean {
        return this.system.dead;
    }

    createParticleBody(texture: any, color: any): Sprite {
        return new Sprite(
            new SpriteMaterial({
                map: Images.get(texture),
                transparent: true,
                color,
                blending: AdditiveBlending,
                depthWrite: false,
                fog: true,
            }),
        );
    }

    setSystem(): void {
        const { initializers = [], behaviours = [], texture, color, rate } = this.options;

        this.system = new Proton.Emitter();
        this.system.rate = rate;

        initializers.forEach(initializer => this.system.addInitialize(initializer));

        if (texture) {
            this.system.addInitialize(new Proton.Body(this.createParticleBody(texture, color)));
        }

        behaviours.forEach(behaviour => this.system.addBehaviour(behaviour));
    }

    rebuildSystem({
        rate,
        initializers = [],
        behaviours = [],
        texture,
        color,
    }: RebuildSystemOptions): void {
        const wasEmitting = this.hasSystem() && !this.system.dead;

        if (this.hasSystem()) {
            this.system.stopEmit();
            this.system.removeAllParticles();
            // Clear existing initializers and behaviours
            this.system.initializes.length = 0;
            this.system.behaviours.length = 0;
        }

        // Update options so setSystem can re-read if needed
        this.options = {
            ...this.options,
            rate,
            initializers,
            behaviours,
            texture,
            color,
        };

        // Set new rate
        this.system.rate = rate;

        // Re-add initializers
        initializers.forEach(init => this.system.addInitialize(init));

        if (texture) {
            this.system.addInitialize(new Proton.Body(this.createParticleBody(texture, color)));
        }

        // Re-add behaviours
        behaviours.forEach(beh => this.system.addBehaviour(beh));

        // Re-emit if was emitting
        if (wasEmitting) {
            this.emit();
        }
    }

    // Override in subclasses to rebuild from particleConfig
    rebuild(): void {}

    setTexture(texture: any): void {
        this.particleConfig.texture = texture;
        this.rebuild();
    }

    getTexture(): any {
        return this.particleConfig.texture;
    }

    setAutoEmit(autoEmit: boolean): void {
        this.particleConfig.autoEmit = autoEmit;
    }

    getAutoEmit(): boolean {
        return this.particleConfig.autoEmit;
    }

    setEmitWhenEditing(emitWhenEditing: boolean): void {
        this.particleConfig.emitWhenEditing = emitWhenEditing;
    }

    getEmitWhenEditing(): boolean {
        return this.particleConfig.emitWhenEditing;
    }

    setEmitMode(emitMode: string): void {
        this.particleConfig.emitMode = emitMode;
    }

    getEmitMode(): string {
        return this.particleConfig.emitMode || "continuous";
    }

    setEmitDuration(emitDuration: number): void {
        this.particleConfig.emitDuration = emitDuration;
    }

    getEmitDuration(): number {
        return this.particleConfig.emitDuration || 1;
    }

    getEmitDurationValue(): number {
        const mode = this.getEmitMode();
        if (mode === "continuous") return Infinity;
        if (mode === "burst") return 0.1;
        // timed
        return this.getEmitDuration();
    }

    emit(duration?: number, life?: number): this {
        if (this.hasSystem()) {
            const d = duration !== undefined ? duration : this.getEmitDurationValue();
            this.system.emit(d, life);
        }

        return this;
    }

    stop(): void {
        if (this.hasSystem()) {
            this.system.stopEmit();
        }
    }

    syncParticleEmitter(): void {
        const { position, rotation } = this.getWorldTransform();

        this.system.rotation.x = rotation.x;
        this.system.rotation.y = rotation.y;
        this.system.rotation.z = rotation.z;

        this.system.p.x = position.x;
        this.system.p.y = position.y;
        this.system.p.z = position.z;
    }

    disposeSystem = (): void => {
        if (this.hasSystem()) {
            this.system.removeAllParticles();
            this.system.destroy();
        }
    };

    dispose(): void {
        super.dispose();
        this.stop();
        setTimeout(this.disposeSystem, SYSTEM_DISPOSE_TIMEOUT);
    }
}
