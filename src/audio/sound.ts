import { Object3D } from "three";
import { ENTITY_EVENTS, ENTITY_TYPES } from "../entities/constants";
import Scene from "../core/Scene";
import Entity from "../entities/Entity";
import { ALMOST_ZERO, TAGS } from "../lib/constants";
import {
    AUDIO_SOURCE_NOT_DEFINED,
    AUDIO_UNABLE_TO_LOAD_SOUND,
    SOUND_HOLDER_MODEL_NOT_FOUND,
} from "../lib/messages";
import { generateRandomName } from "../lib/uuid";
import Audio, {
    AUDIO_RAMPS,
    DEFAULT_AUDIO_NODE_RAMP_TIME,
    DEFAULT_AUDIO_NODE_VOLUME,
} from "./Audio";
import HelperSprite from "../entities/base/HelperSprite";

const DEFAULT_SETUP_CONFIG = {
    deferred: false,
};

export interface SoundSetupConfig {
    deferred?: boolean;
}

export interface SoundOptions {
    source?: string;
    loop?: boolean;
    loopStart?: number;
    loopEnd?: number;
    autoplay?: boolean;
    reconnectOnReset?: boolean;
    setupConfig?: SoundSetupConfig;
    name?: string;
    [key: string]: any;
}

export interface SoundHelperOptions {
    holderName?: string;
    holderSize?: number;
}

export interface SoundData extends SoundOptions {
    options?: SoundOptions;
}

export default class Sound extends Entity {
    declare setupConfig: SoundSetupConfig;
    declare source: string | undefined;
    declare loop: boolean;
    declare loopStart: number | undefined;
    declare loopEnd: number | undefined;
    declare autoplay: boolean | undefined;
    declare reconnectOnReset: boolean | undefined;
    declare name: string;
    declare connected: boolean;
    declare playing: boolean;
    declare setupCompleted: boolean;
    declare hasPlayed: boolean;
    declare buffer: AudioBuffer | null;
    declare audioNode: AudioBufferSourceNode | null;
    declare volumeNode: GainNode | null;
    declare detuneValue: number;
    declare holder: any;
    declare disposing: boolean;
    declare stopTimeout: ReturnType<typeof setTimeout> | undefined;
    declare convolverNode: ConvolverNode;
    declare mixerNode: any;
    declare plainGainNode: GainNode;
    declare convolverGainNode: GainNode;
    declare pannerNode: any;
    declare isUsingHelper: boolean;

    constructor(options: SoundOptions = {}) {
        const {
            source,
            loop = false,
            loopStart,
            loopEnd,
            autoplay,
            reconnectOnReset,
            setupConfig = DEFAULT_SETUP_CONFIG,
            name = generateRandomName("sound"),
        } = options;

        super({
            ...options,
            source,
            loop,
            loopStart,
            loopEnd,
            autoplay,
            reconnectOnReset,
            name,
        });

        this.setupConfig = setupConfig;

        this.source = source;
        this.loop = loop;
        this.loopStart = loopStart;
        this.loopEnd = loopEnd;
        this.autoplay = autoplay;
        this.reconnectOnReset = reconnectOnReset;
        this.name = name;

        this.connected = false;
        this.playing = false;
        this.setupCompleted = false;
        this.hasPlayed = false;

        this.buffer = null;
        this.audioNode = null;
        this.volumeNode = null;

        this.detuneValue = 0;

        if (!this.setupConfig.deferred) {
            this.setupAudio();
        }
        this.setName(name);
        this.setBody({ body: new Object3D() });
        this.setEntityType(ENTITY_TYPES.AUDIO.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.AUDIO.SUBTYPES.DEFAULT);

        Scene.add(this.getBody(), this);
        Audio.add(this);

        if (this.isSetupCompleted()) {
            this.connect();
        }
    }

    addHelpers({
        holderName = "soundholder",
        holderSize = 0.05,
    }: SoundHelperOptions = {}): boolean {
        const holderSprite = new HelperSprite(holderSize, holderSize, holderName, {
            name: holderName,
        });

        if (holderSprite) {
            holderSprite.setSizeAttenuation(false);
            holderSprite.setDepthTest(false);
            holderSprite.setDepthWrite(false);
            holderSprite.setSerializable(false);
            holderSprite.setPosition(this.getPosition());
            holderSprite.addTags([TAGS.HELPER, TAGS.SOUNDS.HELPER, TAGS.SOUNDS.HOLDER, holderName]);

            holderSprite.setHelperTarget(this);

            this.holder = holderSprite;

            return true;
        } else {
            console.warn(SOUND_HOLDER_MODEL_NOT_FOUND);
            return false;
        }
    }

    isPlaying(): boolean {
        return this.playing;
    }

    isSetupCompleted(): boolean {
        return this.setupCompleted;
    }

    isConnected(): boolean {
        return this.connected;
    }

    setupAudio(): void {
        this.createAudioNode();
        this.createVolumeNode();
        this.setBuffer();
        this.setupAudioNodeLoop();

        this.audioNode.removeEventListener(ENTITY_EVENTS.AUDIO.ENDED, this.onSoundEnded.bind(this));
        this.audioNode.addEventListener(ENTITY_EVENTS.AUDIO.ENDED, this.onSoundEnded.bind(this));

        this.setupCompleted = true;
    }

    setSource(source: string): void {
        this.source = source;
    }

    getSource(): string | undefined {
        return this.source;
    }

    get sampleRate(): number {
        return this.buffer.sampleRate;
    }

    get duration(): number {
        return this.buffer.duration * 1000;
    }

    get numberOfChannels(): number {
        return this.buffer.numberOfChannels;
    }

    createAudioNode(): void {
        this.audioNode = Audio.context.createBufferSource();
    }

    setupAudioNodeLoop(): void {
        this.audioNode.loop = this.loop;
        this.audioNode.loopEnd = this.loopEnd === undefined ? this.duration : this.loopEnd;
        this.audioNode.loopStart = this.loopStart === undefined ? this.duration : this.loopStart;
    }

    createVolumeNode(): void {
        this.volumeNode = Audio.context.createGain();
        this.volumeNode.gain.value = DEFAULT_AUDIO_NODE_VOLUME;
    }

    tryAutoplay(): void {
        if (this.autoplay && !this.hasPlayed && !this.setupConfig.deferred) {
            this.play();
        }
    }

    connect(): void {
        if (this.isConnected()) {
            this.disconnect();
        }

        this.volumeNode.connect(Audio.getMasterVolumeNode());
        this.audioNode.connect(this.volumeNode);
        this.connected = true;

        this.tryAutoplay();
    }

    disconnect(): void {
        if (this.isConnected()) {
            this.volumeNode.disconnect();
            this.audioNode.disconnect();
            this.connected = false;
        }
    }

    reset = (): void => {
        // Entity.dispose() calls reset() before it sets the disposed flag, so check both.
        if (this.disposing || this.isDisposed()) return;

        this.stopTimeout = undefined;
        this.playing = false;

        this.disconnect();

        this.setupAudio();
        this.connect();
    };

    dispose(): void {
        this.disposing = true;
        super.dispose();
        // A deferred sound that never played has no volumeNode to ramp down.
        if (this.volumeNode) {
            this.stop();
        }
        this.clearStopTimeout();
        this.disconnect();
        Audio.removeSound(this);
    }

    clearStopTimeout(): void {
        if (this.stopTimeout !== undefined) {
            clearTimeout(this.stopTimeout);
            this.stopTimeout = undefined;
        }
    }

    getVolume(): number | undefined {
        return this.volumeNode ? this.volumeNode.gain.value : Audio.getVolume();
    }

    setVolume(value = DEFAULT_AUDIO_NODE_VOLUME): void {
        this.volumeNode.gain.setValueAtTime(value, Audio.context.currentTime);
    }

    hasBuffer(): boolean {
        return !!this.buffer;
    }

    setBuffer(): boolean {
        if (!this.getSource()) {
            console.error(AUDIO_SOURCE_NOT_DEFINED);
            return false;
        }

        const buffer = Audio.get(this.source);

        if (!buffer) {
            console.error(AUDIO_UNABLE_TO_LOAD_SOUND);
            return false;
        }

        this.buffer = buffer;
        this.audioNode.buffer = buffer;

        return true;
    }

    play(
        volume = this.getVolume(),
        delay = DEFAULT_AUDIO_NODE_RAMP_TIME,
        ramp: string = AUDIO_RAMPS.LINEAR,
    ): this {
        if (this.isPlaying()) return this;
        if (!this.isSetupCompleted()) this.setupAudio();
        if (!this.isConnected()) this.connect();

        this.setVolume(0);
        this.audioNode.start();

        this.hasPlayed = true;
        this.playing = true;

        const audioDelay = delay / 1000; // linearRampToValueAtTime/exponentialRampToValueAtTime requires time to be expressed in seconds

        if (ramp === AUDIO_RAMPS.LINEAR) {
            this.volumeNode.gain.linearRampToValueAtTime(
                volume,
                Audio.context.currentTime + audioDelay,
            );
        } else {
            this.volumeNode.gain.exponentialRampToValueAtTime(
                volume,
                Audio.context.currentTime + audioDelay,
            );
        }

        return this;
    }

    onSoundEnded(): void {
        this.reset();
        this.dispatchEvent({ type: ENTITY_EVENTS.AUDIO.ENDED });
    }

    stop(delay = DEFAULT_AUDIO_NODE_RAMP_TIME, ramp: string = AUDIO_RAMPS.LINEAR): this {
        const audioDelay = delay / 1000; // linearRampToValueAtTime/exponentialRampToValueAtTime requires time to be expressed in seconds

        if (ramp === AUDIO_RAMPS.LINEAR) {
            this.volumeNode.gain.linearRampToValueAtTime(
                ALMOST_ZERO,
                Audio.context.currentTime + audioDelay,
            );
        } else {
            this.volumeNode.gain.exponentialRampToValueAtTime(
                ALMOST_ZERO,
                Audio.context.currentTime + audioDelay,
            );
        }

        this.clearStopTimeout();
        this.stopTimeout = setTimeout(this.reset, delay);

        return this;
    }

    detune(value: number): void {
        if (this.audioNode) {
            this.detuneValue = value;
            this.audioNode.detune.value = this.detuneValue;
        }
    }

    getDetune(): number {
        return this.detuneValue;
    }

    addEffect(effect: string): void {
        // TODO(ts): `hasEffect` and `Audio.createGain` do not exist, so addEffect throws
        // @ts-expect-error: known type error, see the TODO above
        if (!this.hasEffect() && effect) {
            this.convolverNode = Audio.context.createConvolver();
            // @ts-expect-error: known type error, see the TODO above
            this.mixerNode = Audio.createGain();

            // TODO(ts): `hasPannerNode` is only defined on DirectionalSound
            // @ts-expect-error: known type error, see the TODO above
            if (this.hasPannerNode()) {
                this.pannerNode.disconnect();
                this.pannerNode.connect(this.mixerNode);
            } else {
                this.volumeNode.disconnect();
                this.volumeNode.connect(this.mixerNode);
            }

            //creating gains
            this.plainGainNode = Audio.context.createGain();
            this.convolverGainNode = Audio.context.createGain();

            //connect mixer to new gains
            this.mixerNode.connect(this.plainGainNode);
            this.mixerNode.connect(this.convolverGainNode);

            this.plainGainNode.connect(Audio.getMasterVolumeNode());
            this.convolverGainNode.connect(Audio.getMasterVolumeNode());

            this.convolverNode.buffer = Audio.get(effect) as AudioBuffer;

            this.convolverGainNode.gain.setValueAtTime(0.7, Audio.context.currentTime);
            this.plainGainNode.gain.setValueAtTime(0.3, Audio.context.currentTime);
        }
    }

    setPosition(
        where: { x?: number; y?: number; z?: number },
        { updateHolder = true }: { updateHolder?: boolean } = {},
    ): void {
        const position = {
            ...this.getPosition(),
            ...where,
        };

        const { x, y, z } = position;

        if (this.hasBody()) {
            this.body.position.set(x, y, z);
        }

        if (this.hasHolder() && updateHolder) {
            this.holder.setPosition({ x, y, z });
        }
    }

    usingHelper(): boolean {
        return !!this.isUsingHelper;
    }

    hasHolder(): boolean {
        return !!this.holder;
    }

    toJSON(parseJSON = false) {
        return {
            ...super.toJSON(parseJSON),
            source: this.source,
            loop: this.loop,
            loopStart: this.loopStart,
            loopEnd: this.loopEnd,
            autoplay: this.autoplay,
            reconnectOnReset: this.reconnectOnReset,
            volume: this.getVolume(),
            detune: this.getDetune(),
            hasPlayed: this.hasPlayed,
            playing: this.isPlaying(),
            connected: this.isConnected(),
            duration: this.hasBuffer() ? this.duration : 0,
            sampleRate: this.hasBuffer() ? this.sampleRate : 0,
            numberOfChannels: this.hasBuffer() ? this.numberOfChannels : 0,
        };
    }

    static create(data: SoundData = {}): Sound {
        const { source, loop, loopStart, loopEnd, autoplay, reconnectOnReset, options = {} } = data;
        return new Sound({
            source,
            loop,
            loopStart,
            loopEnd,
            autoplay,
            reconnectOnReset,
            ...options,
        });
    }
}
