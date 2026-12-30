import { Vector3 } from "three";
import Scene from "../core/Scene";
import env from "../env";
import { buildAssetId } from "../lib/utils/assets";
import { ROOT } from "../lib/constants";
import {
    ASSETS_AUDIO_FILE_LOAD_FAIL,
    ASSETS_AUDIO_LOAD_FAIL,
    AUDIO_CONTEXT_NOT_AVAILABLE,
} from "../lib/messages";

export const TIME_FOR_UPDATE = 5;
export const DELAY_FACTOR = 0.02;
export const DELAY_STEP = 1;
export const DELAY_MIN_VALUE = 0.2;
export const DELAY_NORMAL_VALUE = 40;
export const VOLUME = 1;
export const DEFAULT_AUDIO_NODE_VOLUME = 1;
export const DEFAULT_AUDIO_NODE_RAMP_TIME = 100; // value in ms

export const AUDIO_RAMPS = {
    LINEAR: "LINEAR",
    EXPONENTIAL: "EXPONENTIAL",
};

/**
 * Checks if a path is an absolute URL (with protocol).
 */
const isAbsoluteURL = (path: string): boolean => {
    try {
        new URL(path);
        return true;
    } catch {
        return false;
    }
};

/**
 * Checks if a path is already a fully resolved URL.
 * The engine is agnostic about asset locations - it just needs to know
 * if the path is absolute (use as-is) or relative (prepend base URL).
 */
const isAlreadyResolved = (path: string): boolean => {
    return path && isAbsoluteURL(path);
};

/**
 * Resolves an asset path to a full URL.
 * If path is already an absolute URL or contains the API path, returns it as-is.
 * If path is root-relative (starts with /), returns it as-is (served from public folder).
 * If path is relative and MAGE_ASSETS_BASE_URL is set, prepends the base URL.
 * @param {string} path - The asset path (relative or absolute)
 * @returns {string} - The resolved full URL
 */
const resolveAssetPath = (path: string): string => {
    // If already a full URL or already contains the API path, return as-is
    if (isAlreadyResolved(path)) {
        return path;
    }

    // Root-relative paths (starting with /) are served from the public folder
    // and should not be modified with base URL
    if (path && path.startsWith("/")) {
        return path;
    }

    // If MAGE_ASSETS_BASE_URL is set, prepend it to the relative path
    const baseUrl = env.MAGE_ASSETS_BASE_URL;
    if (baseUrl) {
        return `${baseUrl}/${path}`;
    }

    // Warn if path contains colon (could be mistaken for protocol) and no base URL is set
    if (path && path.includes(":") && !path.startsWith("/")) {
        console.warn(
            `[Mage] Asset path "${path}" contains a colon but MAGE_ASSETS_BASE_URL is not set. ` +
                `This may cause the browser to interpret it as a protocol scheme. ` +
                `Prepending "./" to make it a relative path.`,
        );
        return `./${path}`;
    }

    // Fallback: return the path as-is (for backwards compatibility)
    return path;
};

// Events that count as the player's first tap or key press. Some browsers count only the
// release of a touch, so the context is resumed on all of them until it runs.
export const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchend", "click", "keydown"];

export type AudioRamp = keyof typeof AUDIO_RAMPS;

export type AudioAssets = Record<string, string>;

export interface AudioListenerLike {
    [key: string]: any;
}

export class Audio {
    declare masterVolumeNode: GainNode | null;
    declare context: AudioContext | null;
    declare levelSounds: any[];
    declare buffersMap: Record<string, AudioBuffer | null>;
    declare audioAssets: AudioAssets;
    declare currentLevel: string;
    declare editMode: boolean;
    declare gameSuspended: boolean;
    declare unlockListening: boolean;
    declare pendingPlays: Map<any, () => void>;

    constructor() {
        this.masterVolumeNode = null;
        this.context = null;

        this.levelSounds = [];
        this.buffersMap = {};
        this.audioAssets = {};

        this.currentLevel = ROOT;
        this.editMode = false;

        // True while the game's own pause has the context suspended.
        this.gameSuspended = false;
        this.unlockListening = false;
        // Looping sounds asked for while the browser blocks audio: one entry per sound.
        this.pendingPlays = new Map();
    }

    reset(): void {
        this.levelSounds = [];
        this.pendingPlays.clear();
    }

    /**
     * True while the browser keeps sound blocked until the player taps or presses a key: the
     * context isn't running, the game's pause didn't suspend it, and the page hasn't had a tap yet
     * (browsers without `navigator.userActivation` rely on the state alone).
     */
    isBlocked(): boolean {
        if (!this.context || this.context.state === "running") return false;
        if (this.gameSuspended) return false;

        const activation = typeof navigator !== "undefined" ? navigator.userActivation : undefined;

        return !activation?.hasBeenActive;
    }

    /** Remembers a play that starts at the first tap. A later one for the same sound replaces it. */
    deferPlay(sound: any, start: () => void): void {
        this.pendingPlays.set(sound, start);
    }

    /** Forgets what a sound was waiting to play. */
    forgetPlay(sound: any): void {
        this.pendingPlays.delete(sound);
    }

    /** Starts the remembered sounds, once, when the context runs and the game isn't paused. */
    flushPendingPlays(): void {
        if (!this.context || this.context.state !== "running" || this.gameSuspended) return;
        if (this.pendingPlays.size === 0) return;

        const pending = [...this.pendingPlays.values()];
        this.pendingPlays.clear();
        pending.forEach(start => {
            try {
                start();
            } catch (error) {
                console.error(error);
            }
        });
    }

    private onPlayerActivation = (): void => {
        const context = this.context;

        if (!context || this.gameSuspended) return;

        if (context.state === "running") {
            this.flushPendingPlays();
            return;
        }

        try {
            const resumed: any = context.resume();
            if (resumed && typeof resumed.then === "function") {
                resumed.then(
                    () => this.flushPendingPlays(),
                    () => {},
                );
            }
        } catch {
            // a later tap tries again
        }
    };

    private listenForUnlock(): void {
        if (this.context && typeof this.context.addEventListener === "function") {
            this.context.addEventListener("statechange", () => this.flushPendingPlays());
        }

        if (this.unlockListening) return;
        if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;

        this.unlockListening = true;
        UNLOCK_EVENTS.forEach(type => window.addEventListener(type, this.onPlayerActivation, true));
    }

    /** The game's pause suspends the context; a tap must not undo it. */
    suspend(): void {
        if (!this.context) return;

        this.gameSuspended = true;
        this.context.suspend();
    }

    /** Ends the game's pause. The remembered sounds start when the context runs. */
    resume(): void {
        if (!this.context) return;

        this.gameSuspended = false;
        const resumed: any = this.context.resume();
        if (resumed && typeof resumed.then === "function") {
            resumed.then(
                () => this.flushPendingPlays(),
                () => {},
            );
        }
    }

    setCurrentLevel = (level: string): void => {
        this.currentLevel = level;
    };

    /**
     * While on, no sound starts and the ones playing are stopped. Same naming as `UI.setEditMode`.
     */
    setEditMode(editMode: boolean): void {
        this.editMode = Boolean(editMode);

        if (this.editMode) {
            [...this.levelSounds].forEach(sound => sound.stop());
        }
    }

    isEditMode(): boolean {
        return this.editMode;
    }

    hasContext(): boolean {
        return !!this.context;
    }

    hasSounds(): boolean {
        return this.levelSounds.length > 0;
    }

    createAudioContext(): void {
        const AudioContext = window.AudioContext || window.webkitAudioContext || null;

        if (!this.hasContext()) {
            if (AudioContext) {
                this.context = new AudioContext();
                this.createMasterVolumeNode();
                this.listenForUnlock();
            } else {
                console.error(AUDIO_CONTEXT_NOT_AVAILABLE);
            }
        }
    }

    createMasterVolumeNode(): void {
        this.masterVolumeNode = this.context.createGain();
        this.setVolume(VOLUME);

        this.masterVolumeNode.connect(this.getDestination());
    }

    getDestination(): AudioDestinationNode | undefined {
        if (this.context) {
            return this.context.destination;
        }
        console.log(AUDIO_CONTEXT_NOT_AVAILABLE);
    }

    getVolume(): number | undefined {
        if (this.masterVolumeNode) {
            return this.masterVolumeNode.gain.value;
        }
        console.log(AUDIO_CONTEXT_NOT_AVAILABLE);
    }

    getMasterVolumeNode(): GainNode | null {
        return this.masterVolumeNode;
    }

    setVolume(value: number): void {
        this.masterVolumeNode.gain.setValueAtTime(value, this.context.currentTime);
    }

    load = (audioAssets: AudioAssets = {}, level?: string): Promise<any> => {
        this.audioAssets = audioAssets;
        this.createAudioContext();

        if (Object.keys(this.audioAssets).length === 0) {
            return Promise.resolve();
        }

        return Promise.all(
            Object.keys(this.audioAssets).map(id => this.loadAssetByName(id, level)),
        ).catch(e => {
            console.error(ASSETS_AUDIO_LOAD_FAIL);
            console.log(e);

            return Promise.resolve();
        });
    };

    get(id: string): AudioBuffer | null | false {
        return this.buffersMap[id] || this.buffersMap[buildAssetId(id, this.currentLevel)] || false;
    }

    loadAssetByName = (name: string, level?: string): Promise<void> => {
        const path = this.audioAssets[name];
        const id = buildAssetId(name, level);

        return this.loadAssetByPath(path, id);
    };

    loadAssetByPath = (path: string, id: string): Promise<void> => {
        // Resolve the path using MAGE_ASSETS_BASE_URL if available
        const resolvedPath = resolveAssetPath(path);
        const request = new XMLHttpRequest();
        return new Promise<void>(resolve => {
            request.open("GET", resolvedPath, true);
            request.responseType = "arraybuffer";
            request.onreadystatechange = _e => {
                if (request.readyState === 4) {
                    if (request.status === 200) {
                        this.context.decodeAudioData(
                            request.response,
                            buffer => {
                                this.buffersMap[id] = buffer;
                                resolve();
                            },
                            () => {
                                this.buffersMap[id] = null;
                                console.error(ASSETS_AUDIO_FILE_LOAD_FAIL);
                                resolve();
                            },
                        );
                    } else {
                        // Handle HTTP errors (404, etc.) - log warning and continue
                        console.warn(
                            `[Mage] Failed to load audio "${id}" from ${resolvedPath}: HTTP ${request.status}`,
                        );
                        this.buffersMap[id] = null;
                        resolve();
                    }
                }
            };
            request.send();
        });
    };

    add(sound: any): void {
        this.levelSounds.push(sound);
    }

    removeSound(sound: any): void {
        const index = this.levelSounds.indexOf(sound);

        if (index !== -1) {
            this.levelSounds.splice(index, 1);
        }
    }

    updateListenerPosition(): void {
        Scene.getCameraBody().updateMatrixWorld();
        const p = new Vector3();
        p.setFromMatrixPosition(Scene.getCameraBody().matrixWorld);

        this.context.listener.positionX.setValueAtTime(p.x, this.context.currentTime);
        this.context.listener.positionY.setValueAtTime(p.y, this.context.currentTime);
        this.context.listener.positionZ.setValueAtTime(p.z, this.context.currentTime);
    }

    updatelistenerOrientation(): void {
        const m = Scene.getCameraBody().matrix;
        const mx = m.elements[12],
            my = m.elements[13],
            mz = m.elements[14];
        m.elements[12] = m.elements[13] = m.elements[14] = 0;

        const vec = new Vector3(0, 0, 1);
        vec.applyMatrix4(m);
        vec.normalize();

        const up = new Vector3(0, -1, 0);
        up.applyMatrix4(m);
        up.normalize();

        this.context.listener.forwardX.setValueAtTime(vec.x, this.context.currentTime);
        this.context.listener.forwardY.setValueAtTime(vec.y, this.context.currentTime);
        this.context.listener.forwardZ.setValueAtTime(vec.z, this.context.currentTime);
        this.context.listener.upX.setValueAtTime(up.x, this.context.currentTime);
        this.context.listener.upY.setValueAtTime(up.y, this.context.currentTime);
        this.context.listener.upZ.setValueAtTime(up.z, this.context.currentTime);

        m.elements[12] = mx;
        m.elements[13] = my;
        m.elements[14] = mz;
    }

    dispose(): void {
        // sound.dispose() removes the sound from levelSounds, so iterate over a copy
        [...this.levelSounds].forEach(sound => sound.dispose());

        this.reset();
    }

    update(dt?: number): void {
        if (!this.hasContext()) return;

        if (this.hasSounds()) {
            this.updateListenerPosition();
            this.updatelistenerOrientation();
        }

        const start = new Date();
        for (const index in this.levelSounds) {
            const sound = this.levelSounds[index];
            sound.update(dt);

            if (+new Date() - +start > TIME_FOR_UPDATE) break;
        }
    }

    toJSON(parseJSON = false): { sounds: any[] } {
        return {
            sounds: this.levelSounds.map(sound => sound.toJSON(parseJSON)),
        };
    }
}

export default new Audio();
