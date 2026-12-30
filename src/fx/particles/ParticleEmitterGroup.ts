import { Object3D } from "three";
import { EMITTER_NOT_FOUND, ELEMENT_NOT_SET } from "../../lib/messages";
import type { EmitterHelpersOptions } from "./ParticleEmitter";
import { PARTICLE_EMITTER_TYPES } from "./constants";
import Entity from "../../entities/Entity";
import type { EntityJSON, EntityOptions, SetBodyOptions, Vector3Like } from "../../entities/Entity";
import { ENTITY_TYPES } from "../../entities/constants";
import Scene from "../../core/Scene";
import { generateRandomName } from "../../lib/uuid";
import HelperSprite from "../../entities/base/HelperSprite";
import { TAGS } from "../../lib/constants";

export interface ParticleEmitterGroupOptions extends EntityOptions {
    name?: string;
    system?: any[];
    autoEmit?: boolean;
    emitWhenEditing?: boolean;
    addUniverse?: boolean;
}

export default class ParticleEmitterGroup extends Entity {
    declare system: Map<string, any>;
    declare particleConfig: any;
    declare preset: string | null;
    declare _sceneEmitter: boolean;
    declare isUsingHelper: boolean | undefined;
    declare holder: HelperSprite | undefined;

    constructor(options: ParticleEmitterGroupOptions = {}) {
        super({ tag: "particle " });

        const {
            name = generateRandomName("EmitterGroup"),
            system,
            autoEmit = false,
            emitWhenEditing = false,
        } = options;

        this.options = {
            ...options,
            name,
            autoEmit,
            emitWhenEditing,
        };
        this.system = new Map();
        this.particleConfig = {};
        this.preset = null;
        this._sceneEmitter = false;
        this.isUsingHelper = undefined;
        this.holder = undefined;

        this.setBody({ body: new Object3D() });
        this.setName(name);
        this.setEntityType(ENTITY_TYPES.PARTICLE.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.PARTICLE.SUBTYPES.EMITTER_GROUP);
        this.setSystem(system);

        if (autoEmit || emitWhenEditing) {
            this.emit();
        }
    }

    setBody({ body }: SetBodyOptions): void {
        this.body = body;

        if (this.hasBody()) {
            this.addToScene();
        }
    }

    addToScene(): void {
        const { addUniverse = true } = this.options;

        if (this.hasBody()) {
            Scene.add(this.getBody(), this, addUniverse);
        } else {
            console.warn(ELEMENT_NOT_SET);
        }
    }

    isProtonEmitter(): boolean {
        let result = false;
        this.system.forEach(emitter => {
            if (emitter.isProtonEmitter()) result = true;
        });
        return result;
    }

    getType(): string {
        return PARTICLE_EMITTER_TYPES.GROUP;
    }

    hasSystem(): boolean {
        return !!this.system && this.system.size > 0;
    }

    isSystemDead(): boolean {
        let allDead = true;
        this.system.forEach(emitter => {
            if (!emitter.isSystemDead()) allDead = false;
        });
        return this.system.size > 0 && allDead;
    }

    setSystem(system: any[] = []): void {
        system.forEach(emitter => {
            this.add(emitter);
            this.system.set(emitter.getName(), emitter);
        });
    }

    getSystem(): Map<string, any> {
        return this.system;
    }

    getEmitter(name: string): any {
        const emitter = this.system.get(name);

        if (emitter) {
            return emitter;
        } else {
            console.log(EMITTER_NOT_FOUND, name);
        }
    }

    forEach(cb: (emitter: any) => void): void {
        this.system.forEach(emitter => cb(emitter));
    }

    emit(duration?: number, life?: number): void {
        if (this.hasSystem()) {
            const d = duration !== undefined ? duration : this.getEmitDurationValue();
            this.system.forEach(emitter => emitter.emit(d, life));
        }
    }

    stop(): void {
        if (this.hasSystem()) {
            this.system.forEach(emitter => emitter.stop());
        }
    }

    /**
     * Plays every member with the group's Emit Mode, duration and position.
     */
    play({ position }: { position?: Vector3Like } = {}): void {
        const mode = this.getEmitMode();
        const duration = this.getEmitDuration();

        this.system.forEach(emitter => emitter.playAs(mode, duration, position));
    }

    // Override in subclasses to rebuild from particleConfig
    rebuild(): void {}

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
        return this.getEmitDuration();
    }

    setParticleConfig(config: any): void {
        this.particleConfig = config;
    }

    getParticleConfig(): any {
        return this.particleConfig;
    }

    addHolder(name = "particleholder", size = 0.15): boolean {
        const holderSprite = new HelperSprite(size, size, name, { name });

        if (holderSprite) {
            holderSprite.setSizeAttenuation(false);
            holderSprite.setDepthTest(false);
            holderSprite.setDepthWrite(false);
            holderSprite.setSerializable(false);
            holderSprite.setPosition(this.getPosition());
            holderSprite.addTags([TAGS.HELPER, TAGS.PARTICLES.HELPER, TAGS.PARTICLES.HOLDER, name]);
            holderSprite.setHelperTarget(this);
            this.holder = holderSprite;
            return true;
        }

        return false;
    }

    addHelpers({
        holderName = "particleholder",
        holderSize = 0.15,
    }: EmitterHelpersOptions = {}): void {
        this.addHolder(holderName, holderSize);
        this.isUsingHelper = true;
    }

    usingHelper(): boolean {
        return !!this.isUsingHelper;
    }

    hasHolder(): boolean {
        return !!this.holder;
    }

    setPosition(
        where: Vector3Like,
        { updateHolder = true }: { updateHolder?: boolean } = {},
    ): void {
        super.setPosition(where);

        if (this.hasHolder() && updateHolder) {
            this.holder.setPosition(this.getPosition());
        }
    }

    setPreset(preset: string | null): void {
        this.preset = preset;
    }

    getPreset(): string | null {
        return this.preset;
    }

    setSceneEmitter(value: boolean): void {
        this._sceneEmitter = !!value;
    }

    isSceneEmitter(): boolean {
        return this._sceneEmitter;
    }

    toJSON(parseJSON = false): EntityJSON {
        const base = super.toJSON(parseJSON);
        if (!base) return base;

        return {
            ...base,
            preset: this.preset,
            options: this.particleConfig,
        };
    }

    dispose(): void {
        if (this.holder) {
            this.holder.dispose();
            this.holder = undefined;
        }
        super.dispose();
        this.system.forEach(emitter => emitter.dispose());
    }

    update(dt: number): void {
        super.update(dt);

        if (this.usingHelper()) {
            this.setPosition(this.holder.getPosition(), { updateHolder: false });
        }

        if (this.hasSystem()) {
            this.system.forEach(emitter => emitter.update(dt));
        }
    }
}
