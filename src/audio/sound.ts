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

export const MAX_VOICES = 8;
export const MIN_PITCH = 0.1;
export const MAX_PITCH = 16;
// Short fade on pause, resume and when a copy is replaced or stopped, to avoid clicks.
export const VOICE_FADE_MS = 10;

export type SoundPlayMode = "restart" | "overlap";

export interface SoundPlayOptions {
    /** 0 to 1. Missing or undefined means the sound's own volume. This play only. */
    volume?: number;
    /** Missing or undefined means the sound's own loop setting. */
    loop?: boolean;
    /** Playback rate, 0.1 to 16. Default 1. */
    pitch?: number;
    /** "restart" (default) restarts a playing sound; "overlap" adds a copy, up to 8. */
    mode?: SoundPlayMode;
    /** Fade-in in milliseconds. Default 0 (none). */
    delay?: number;
    ramp?: string;
}

// One playing (or paused) copy of the sound. A source node can start only once and cannot
// pause, so a pause records the position and a resume makes a new source.
interface Voice {
    source: AudioBufferSourceNode;
    gain: GainNode;
    startedAt: number; // context time at which `offset` was the position
    offset: number; // seconds into the buffer at `startedAt`
    pitch: number;
    rate: number; // pitch * 2^(detune / 1200), seconds of buffer per second
    volume: number;
    loop: boolean;
    paused: boolean;
    dead: boolean;
}

const clampVolume = (value: unknown, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value) ? clamp(value, 0, 1) : fallback;

const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));

export const normalizePitch = (pitch: unknown): number =>
    typeof pitch === "number" && Number.isFinite(pitch) ? clamp(pitch, MIN_PITCH, MAX_PITCH) : 1;

/**
 * Merges the data given to `create` with its `options`: a defined top-level field wins over
 * the same field in `options`, which holds the values from when the sound was first created.
 */
const SOUND_DATA_FIELDS = [
    "source",
    "volume",
    "loop",
    "loopStart",
    "loopEnd",
    "autoplay",
    "reconnectOnReset",
    "name",
];

export const mergeSoundData = (data: SoundData = {}): SoundOptions => {
    const { options = {} } = data;
    const merged: SoundOptions = { ...options };

    // Only the sound's own fields are read from the top level. Everything else in saved data
    // (tags, transforms, scripts, playback state) is applied by the Importer, and must not
    // end up in `options`, which toJSON writes back out.
    SOUND_DATA_FIELDS.forEach(key => {
        if (data[key] !== undefined) merged[key] = data[key];
    });

    return merged;
};

export interface SoundOptions {
    source?: string;
    volume?: number;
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
    declare voices: Voice[];
    declare fadingVoices: Set<Voice>;
    declare volume: number;
    declare autoplayVoice: Voice | null;
    declare warned: boolean;
    declare volumeNode: GainNode | null;
    declare detuneValue: number;
    declare holder: any;
    declare disposing: boolean;
    declare convolverNode: ConvolverNode;
    declare mixerNode: any;
    declare plainGainNode: GainNode;
    declare convolverGainNode: GainNode;
    declare pannerNode: any;
    declare isUsingHelper: boolean;

    constructor(options: SoundOptions = {}) {
        const {
            source,
            volume,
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
            volume,
            loop,
            loopStart,
            loopEnd,
            autoplay,
            reconnectOnReset,
            name,
        });

        this.setupConfig = setupConfig;

        this.source = source;
        this.volume = clampVolume(volume, DEFAULT_AUDIO_NODE_VOLUME);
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
        this.voices = [];
        this.fadingVoices = new Set();
        this.warned = false;
        this.autoplayVoice = null;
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
        return this.voices.some(voice => !voice.paused);
    }

    isPaused(): boolean {
        return this.voices.length > 0 && this.voices.every(voice => voice.paused);
    }

    isSetupCompleted(): boolean {
        return this.setupCompleted;
    }

    isConnected(): boolean {
        return this.connected;
    }

    private syncPlaying(): void {
        this.playing = this.isPlaying();
    }

    setupAudio(): void {
        // Without a context (it is created when the audio assets load) the setup waits for the
        // first play.
        if (!Audio.context) return;

        this.createVolumeNode();
        this.setBuffer();

        this.setupCompleted = true;
    }

    setSource(source: string): void {
        if (source === this.source) return;

        this.stop(0);
        this.source = source;
        this.buffer = null;
        this.warned = false;
        this.extendOptions({ source });
        this.setBuffer();
    }

    getSource(): string | undefined {
        return this.source;
    }

    setLoop(loop: boolean): void {
        this.loop = Boolean(loop);
        this.extendOptions({ loop: this.loop });
    }

    getLoop(): boolean {
        return this.loop;
    }

    setAutoplay(autoplay: boolean): void {
        this.autoplay = Boolean(autoplay);
        this.extendOptions({ autoplay: this.autoplay });
    }

    getAutoplay(): boolean | undefined {
        return this.autoplay;
    }

    get sampleRate(): number {
        return this.buffer ? this.buffer.sampleRate : 0;
    }

    // In milliseconds. The node's loopStart and loopEnd are in seconds.
    get duration(): number {
        return this.buffer ? this.buffer.duration * 1000 : 0;
    }

    get numberOfChannels(): number {
        return this.buffer ? this.buffer.numberOfChannels : 0;
    }

    createVolumeNode(): void {
        // The per-copy gains carry the volume, this node only sums the copies.
        this.volumeNode = Audio.context.createGain();
        this.volumeNode.gain.value = 1;
    }

    tryAutoplay(): void {
        if (this.autoplay && !this.hasPlayed && !this.setupConfig.deferred) {
            this.play();
            this.autoplayVoice = this.voices[0] || null;
        }
    }

    /** Where each copy connects to: the volume node, or the panner for a directional sound. */
    getVoiceInput(): AudioNode {
        return this.volumeNode;
    }

    connect(): void {
        if (this.isConnected()) {
            this.disconnect();
        }

        this.volumeNode.connect(Audio.getMasterVolumeNode());
        this.connected = true;

        this.tryAutoplay();
    }

    disconnect(): void {
        if (this.isConnected()) {
            this.volumeNode.disconnect();
            this.connected = false;
        }
    }

    dispose(): void {
        this.disposing = true;
        Audio.forgetPlay(this);
        this.stopAllNow();
        super.dispose();
        this.disconnect();
        Audio.removeSound(this);
    }

    getVolume(): number {
        return this.volume;
    }

    /** The sound's own volume, 0 to 1, kept for every later play. Non-finite values are ignored. */
    setVolume(value: number): void {
        if (typeof value !== "number" || !Number.isFinite(value)) return;

        this.volume = clamp(value, 0, 1);

        const now = this.now();
        this.voices.forEach(voice => {
            voice.volume = this.volume;
            if (!voice.paused) this.setGain(voice, this.volume, now);
        });
    }

    hasBuffer(): boolean {
        return !!this.buffer;
    }

    setBuffer(): boolean {
        if (!this.getSource()) return false;

        const buffer = Audio.get(this.source);

        if (!buffer) return false;

        this.buffer = buffer;

        return true;
    }

    private now(): number {
        return Audio.context ? Audio.context.currentTime : 0;
    }

    private setGain(voice: Voice, value: number, now: number): void {
        const param = voice.gain.gain;
        if (param.cancelScheduledValues) param.cancelScheduledValues(now);
        param.setValueAtTime(value, now);
    }

    private rampGain(
        voice: Voice,
        from: number,
        to: number,
        now: number,
        ms: number,
        ramp: string,
    ) {
        const param = voice.gain.gain;
        const end = now + ms / 1000;

        if (param.cancelScheduledValues) param.cancelScheduledValues(now);

        if (ramp === AUDIO_RAMPS.EXPONENTIAL) {
            param.setValueAtTime(Math.max(from, ALMOST_ZERO), now);
            param.exponentialRampToValueAtTime(Math.max(to, ALMOST_ZERO), end);
        } else {
            param.setValueAtTime(from, now);
            param.linearRampToValueAtTime(to, end);
        }
    }

    // Seconds into the buffer that a copy has reached at `now`.
    private positionOf(voice: Voice, now: number): number {
        if (voice.paused) return voice.offset;

        const duration = this.buffer ? this.buffer.duration : 0;
        const position = voice.offset + Math.max(0, now - voice.startedAt) * voice.rate;

        if (duration <= 0) return 0;

        return voice.loop ? position % duration : Math.min(position, duration);
    }

    private effectiveRate(pitch: number): number {
        return pitch * Math.pow(2, this.detuneValue / 1200);
    }

    // Begins a copy at `offset` seconds. `fadeMs` is the fade-in.
    private startVoice(
        { volume, loop, pitch }: { volume: number; loop: boolean; pitch: number },
        offset: number,
        fadeMs: number,
        ramp: string,
    ): Voice {
        const now = this.now();
        const source = Audio.context.createBufferSource();
        const gain = Audio.context.createGain();

        source.buffer = this.buffer;
        source.loop = loop;
        if (loop && this.loopStart !== undefined) source.loopStart = this.loopStart;
        if (loop && this.loopEnd !== undefined) source.loopEnd = this.loopEnd;
        source.playbackRate.value = pitch;
        source.detune.value = this.detuneValue;

        const voice: Voice = {
            source,
            gain,
            startedAt: now,
            offset,
            pitch,
            rate: this.effectiveRate(pitch),
            volume,
            loop,
            paused: false,
            dead: false,
        };

        source.addEventListener(ENTITY_EVENTS.AUDIO.ENDED, () => this.onVoiceEnded(voice));

        source.connect(gain);
        gain.connect(this.getVoiceInput());

        if (fadeMs > 0) {
            this.rampGain(voice, 0, volume, now, fadeMs, ramp);
        } else {
            this.setGain(voice, volume, now);
        }

        source.start(0, offset);

        this.voices.push(voice);
        this.hasPlayed = true;
        this.syncPlaying();

        return voice;
    }

    // Takes a copy out of `voices` and silences it. It cleans up when its source ends.
    private retireVoice(
        voice: Voice,
        fadeMs = VOICE_FADE_MS,
        ramp: string = AUDIO_RAMPS.LINEAR,
    ): void {
        const index = this.voices.indexOf(voice);
        if (index !== -1) this.voices.splice(index, 1);

        if (voice.dead) return;
        voice.dead = true;

        if (voice.paused) {
            this.releaseVoice(voice);
            return;
        }

        const now = this.now();

        if (fadeMs > 0) {
            this.rampGain(voice, voice.volume, 0, now, fadeMs, ramp);
            voice.source.stop(now + fadeMs / 1000);
            this.fadingVoices.add(voice);
        } else {
            voice.source.stop(now);
            this.releaseVoice(voice);
        }
    }

    private releaseVoice(voice: Voice): void {
        this.fadingVoices.delete(voice);
        voice.source.disconnect();
        voice.gain.disconnect();
    }

    // Stops every copy at once, fades included, without firing the ended event.
    private stopAllNow(): void {
        [...this.voices].forEach(voice => this.retireVoice(voice, 0));
        this.fadingVoices.forEach(voice => {
            voice.source.stop(this.now());
            this.releaseVoice(voice);
        });
        this.syncPlaying();
    }

    private onVoiceEnded(voice: Voice): void {
        // a retired copy, or a paused one whose source ran out its fade
        if (voice.dead || voice.paused) {
            this.releaseVoice(voice);
            return;
        }

        voice.dead = true;
        this.releaseVoice(voice);
        const index = this.voices.indexOf(voice);
        if (index !== -1) this.voices.splice(index, 1);
        this.syncPlaying();

        if (this.voices.length === 0 && !this.disposing) {
            this.dispatchEvent({ type: ENTITY_EVENTS.AUDIO.ENDED });
        }
    }

    /**
     * Whether a play can start now. Warns once per sound when there is nothing to play, and
     * stays quiet in edit mode.
     */
    private canPlay(loop: boolean, start: () => void): boolean {
        if (Audio.editMode || this.disposing || this.isDisposed()) return false;
        if (!Audio.context) return false;

        if (!this.isSetupCompleted()) this.setupAudio();
        if (!this.isConnected()) this.connect();

        if (!this.hasBuffer()) this.setBuffer();

        if (!this.hasBuffer()) {
            if (!this.warned) {
                this.warned = true;
                console.warn(
                    this.getSource() ? AUDIO_UNABLE_TO_LOAD_SOUND : AUDIO_SOURCE_NOT_DEFINED,
                );
            }
            return false;
        }

        // While the game is paused nothing starts. A loop is remembered and starts on the resume;
        // a one-shot is skipped, so a burst of them doesn't play when the game continues.
        if (Audio.gameSuspended) {
            if (loop) Audio.deferPlay(this, start);
            return false;
        }

        // Before the player taps, the browser blocks sound. A one-shot asked for then is
        // skipped; looping music is remembered and starts, once, at the first tap.
        if (Audio.isBlocked()) {
            if (loop) Audio.deferPlay(this, start);
            return false;
        }

        return true;
    }

    private resumeVoices(
        overrides: { volume?: number; loop?: boolean; pitch?: number } = {},
    ): void {
        const paused = this.voices.filter(voice => voice.paused);

        this.voices = this.voices.filter(voice => !voice.paused);

        paused.forEach(voice => {
            voice.dead = true;
            this.releaseVoice(voice);

            this.startVoice(
                {
                    volume: overrides.volume ?? voice.volume,
                    loop: overrides.loop ?? voice.loop,
                    pitch: overrides.pitch ?? voice.pitch,
                },
                voice.offset,
                VOICE_FADE_MS,
                AUDIO_RAMPS.LINEAR,
            );
        });

        this.syncPlaying();
    }

    /**
     * Plays the sound.
     *
     * `play({ volume?, loop?, pitch?, mode?, delay?, ramp? })` is the object form: a missing
     * key means the sound's own value, and there is no fade-in unless `delay` is given.
     * `play(volume, delay, ramp)` is the older positional form: it does nothing while the
     * sound is playing and fades in over 100 ms by default.
     * Either form goes on from the paused point when the sound was paused.
     */
    play(options?: SoundPlayOptions): this;
    play(volume?: number, delay?: number, ramp?: string): this;
    play(first?: SoundPlayOptions | number, delay?: number, ramp?: string): this {
        if (first !== null && typeof first === "object") {
            return this.playWithOptions(first);
        }

        const requested = first as number | undefined;
        const volume = clampVolume(first, this.volume);
        const fade = delay === undefined ? DEFAULT_AUDIO_NODE_RAMP_TIME : delay;

        if (!this.canPlay(this.loop, () => this.play(requested, delay, ramp))) return this;

        if (this.isPaused()) {
            this.resumeVoices();
            return this;
        }
        if (this.isPlaying()) return this;

        this.startVoice({ volume, loop: this.loop, pitch: 1 }, 0, fade, ramp || AUDIO_RAMPS.LINEAR);

        return this;
    }

    private playWithOptions(options: SoundPlayOptions): this {
        const loop = typeof options.loop === "boolean" ? options.loop : this.loop;
        const hasPitch = options.pitch !== undefined;
        const pitch = normalizePitch(options.pitch);
        const volume = clampVolume(options.volume, this.volume);

        if (!this.canPlay(loop, () => this.playWithOptions(options))) return this;

        if (this.isPaused()) {
            this.resumeVoices({
                volume: options.volume === undefined ? undefined : volume,
                loop: typeof options.loop === "boolean" ? loop : undefined,
                pitch: hasPitch ? pitch : undefined,
            });
            return this;
        }

        // An autoplay copy that has only just started is the same play as this call: don't double it.
        const auto = this.autoplayVoice;
        this.autoplayVoice = null;
        if (auto && this.voices.includes(auto) && this.now() - auto.startedAt < 0.25) {
            this.retireVoice(auto, 0);
        }

        if (options.mode === "overlap") {
            while (this.voices.length >= MAX_VOICES) {
                this.retireVoice(this.voices[0]);
            }
        } else {
            [...this.voices].forEach(voice => this.retireVoice(voice));
        }

        const fade = Number.isFinite(options.delay) ? Math.max(0, options.delay) : 0;

        this.startVoice({ volume, loop, pitch }, 0, fade, options.ramp || AUDIO_RAMPS.LINEAR);

        return this;
    }

    /** Pauses every copy. The next `play` goes on from the same points. */
    pause(): this {
        Audio.forgetPlay(this);

        const now = this.now();

        this.voices
            .filter(voice => !voice.paused)
            .forEach(voice => {
                voice.offset = this.positionOf(voice, now);
                voice.paused = true;

                this.rampGain(voice, voice.volume, 0, now, VOICE_FADE_MS, AUDIO_RAMPS.LINEAR);
                voice.source.stop(now + VOICE_FADE_MS / 1000);
                // this source is spent; resuming makes a new one
                this.fadingVoices.add(voice);
            });

        this.syncPlaying();

        return this;
    }

    /** Stops every copy. The next `play` starts from 0. */
    stop(delay = VOICE_FADE_MS, ramp: string = AUDIO_RAMPS.LINEAR): this {
        Audio.forgetPlay(this);

        if (this.voices.length === 0) return this;

        [...this.voices].forEach(voice => this.retireVoice(voice, delay, ramp));
        this.syncPlaying();

        if (!this.disposing) {
            this.dispatchEvent({ type: ENTITY_EVENTS.AUDIO.ENDED });
        }

        return this;
    }

    detune(value: number): void {
        const now = this.now();
        const detune = Number.isFinite(value) ? value : 0;

        // bank the position reached at the old rate before the rate changes
        this.voices
            .filter(voice => !voice.paused)
            .forEach(voice => {
                voice.offset = this.positionOf(voice, now);
                voice.startedAt = now;
            });

        this.detuneValue = detune;

        this.voices.forEach(voice => {
            voice.rate = this.effectiveRate(voice.pitch);
            if (!voice.paused) voice.source.detune.value = detune;
        });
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
            volume: this.volume,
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
        return new Sound(mergeSoundData(data));
    }
}
