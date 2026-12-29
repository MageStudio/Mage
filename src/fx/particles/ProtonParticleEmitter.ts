import Proton from "three.proton";
import { SpriteMaterial, Sprite, AdditiveBlending } from "three";
import ParticleEmitter from "./ParticleEmitter";
import type { ParticleEmitterOptions } from "./ParticleEmitter";
import Images from "../../images/Images";
import PALETTES from "../../lib/palettes";
import { ENTITY_TYPES } from "../../entities/constants";
import type { Vector3Like } from "../../entities/Entity";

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

export interface PlayOptions {
    position?: Vector3Like;
}

const isFiniteNumber = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);

export const toWorldPosition = (position: any): Vector3Like | null => {
    if (
        position &&
        isFiniteNumber(position.x) &&
        isFiniteNumber(position.y) &&
        isFiniteNumber(position.z)
    ) {
        return { x: position.x, y: position.y, z: position.z };
    }

    return null;
};

export default class ProtonParticleEmitter extends ParticleEmitter {
    declare positionOverride: Vector3Like | null;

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
        this.positionOverride = null;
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
        const wasRunning = this.isRunning();

        const runState = this.hasSystem()
            ? {
                  totalEmitTimes: this.system.totalEmitTimes,
                  currentEmitTime: this.system.currentEmitTime,
              }
            : { totalEmitTimes: -1, currentEmitTime: 0 };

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

        // Put the running state back: a running effect keeps running, one that isn't doesn't start
        if (wasRunning) {
            this.system.totalEmitTimes = runState.totalEmitTimes;
            this.system.currentEmitTime = runState.currentEmitTime;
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

    isRunning(): boolean {
        if (!this.hasSystem()) return false;

        const { totalEmitTimes, currentEmitTime } = this.system;

        return totalEmitTimes === "once" || currentEmitTime < totalEmitTimes;
    }

    /**
     * Plays the effect following its Emit Mode, optionally at a world position.
     * The effect's own position is never changed.
     */
    play({ position }: PlayOptions = {}): void {
        this.playAs(this.getEmitMode(), this.getEmitDuration(), position);
    }

    /**
     * Same as play, with the mode and duration given. Groups use it to pass their own down,
     * as their members have an empty config.
     */
    playAs(mode: string, duration: number, position?: Vector3Like): void {
        if (!this.hasSystem()) return;

        const where = toWorldPosition(position);

        if (mode === "burst") {
            this.playBurst(where);
            return;
        }

        const running = this.isRunning();

        // Playing at a position always moves it; without one, a running effect goes back to its place.
        this.positionOverride = where;
        this.writePosition();

        if (mode === "timed") {
            // Timed effects start their time again when played at a position
            if (!running || where) {
                this.system.emit(duration);
            }
        } else if (!running) {
            this.system.emit(Infinity);
        }
    }

    // One full batch, right now, at the given or placed position.
    playBurst(where: Vector3Like | null): void {
        const { system } = this;
        const target = where || this.positionOverride || this.getWorldTransform().position;

        if (!system.parent) {
            // Not added to a Proton yet: leave it pending, the first update creates the batch
            system.emit("once");
            return;
        }

        const { totalEmitTimes, currentEmitTime } = system;
        const { x, y, z } = system.p;

        system.p.x = target.x;
        system.p.y = target.y;
        system.p.z = target.z;
        system.emit("once");
        system.emitting(0);
        system.totalEmitTimes = totalEmitTimes;
        system.currentEmitTime = currentEmitTime;
        system.p.x = x;
        system.p.y = y;
        system.p.z = z;
    }

    getEmitPosition(): Vector3Like {
        return this.positionOverride || this.getWorldTransform().position;
    }

    writePosition(): void {
        const { x, y, z } = this.getEmitPosition();

        this.system.p.x = x;
        this.system.p.y = y;
        this.system.p.z = z;
    }

    syncParticleEmitter(): void {
        const { rotation } = this.getWorldTransform();

        this.system.rotation.x = rotation.x;
        this.system.rotation.y = rotation.y;
        this.system.rotation.z = rotation.z;

        this.writePosition();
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
