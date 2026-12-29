import { Object3D } from "three";
import { PARTICLE_EMITTER_TYPES } from "./constants";
import Entity from "../../entities/Entity";
import type { EntityJSON, EntityOptions, SetBodyOptions, Vector3Like } from "../../entities/Entity";
import { ENTITY_TYPES } from "../../entities/constants";
import Scene from "../../core/Scene";
import { generateRandomName } from "../../lib/uuid";
import HelperSprite from "../../entities/base/HelperSprite";
import { TAGS } from "../../lib/constants";

export interface ParticleEmitterOptions extends EntityOptions {
    name?: string;
    addUniverse?: boolean;
    skipSceneAdd?: boolean;
}

export interface EmitterHelpersOptions {
    holderName?: string;
    holderSize?: number;
}

export default class ParticleEmitter extends Entity {
    declare particleConfig: any;
    declare preset: string | null;
    declare _sceneEmitter: boolean;
    declare isUsingHelper: boolean | undefined;
    declare holder: HelperSprite | undefined;
    declare system: any;

    constructor(options: ParticleEmitterOptions = {}) {
        super({ tag: "particle " });

        const { name = generateRandomName("Emitter") } = options;

        this.options = {
            ...options,
            name,
        };

        this.particleConfig = {};
        this.preset = null;
        this._sceneEmitter = false;
        this.isUsingHelper = undefined;
        this.holder = undefined;

        this.setSystem();
        this.setName(name);
        this.setBody({ body: new Object3D() });
        this.setEntityType(ENTITY_TYPES.PARTICLE.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.PARTICLE.SUBTYPES.EMITTER);
    }

    setParticleConfig(config: any): void {
        this.particleConfig = config;
    }

    getParticleConfig(): any {
        return this.particleConfig;
    }

    setBody({ body }: SetBodyOptions): void {
        this.body = body;

        if (this.hasBody()) {
            this.addToScene();
        }
    }

    addToScene(): void {
        const { addUniverse = true, skipSceneAdd = false } = this.options;

        if (skipSceneAdd) return;

        if (this.hasBody()) {
            Scene.add(this.getBody(), this, addUniverse);
        }
    }

    isProtonEmitter(): boolean {
        return false;
    }

    getType(): string {
        return PARTICLE_EMITTER_TYPES.SINGLE;
    }

    hasSystem(): boolean {
        return !!this.system;
    }

    isSystemDead(): boolean {
        return this.hasSystem() && this.system.dead;
    }

    setSystem(): void {
        // Base implementation is a no-op.
        // Subclasses (ProtonParticleEmitter) override this to create their system.
        this.system = null;
    }

    getSystem(): any {
        return this.system;
    }

    emit(..._options: any[]): this {
        return this;
    }

    stop(): void {}

    play(_options: { position?: Vector3Like } = {}): void {}

    syncParticleEmitter(): void {}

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

        // Replace `options` with the serializable particleConfig
        // so that Proton objects (Rate, Initializers, Behaviours) don't end up in JSON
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

    update(dt: number): void {
        super.update(dt);
        this.syncParticleEmitter();

        if (this.usingHelper()) {
            this.setPosition(this.holder.getPosition(), { updateHolder: false });
        }
    }
}
