import { Vector3 } from "three";
import { ENTITY_TYPES } from "../entities/constants";
import { generateRandomName } from "../lib/uuid";
import Audio from "./Audio";
import Sound from "./sound";
import type { SoundOptions } from "./sound";

export interface PannerOptions {
    coneInnerAngleDegrees?: number;
    coneOuterAngleDegrees?: number;
    coneOuterGain?: number;
    maxDistance?: number;
    rolloffFactor?: number;
    refDistance?: number;
}

export interface DirectionalSoundData extends SoundOptions {
    source?: string;
    options?: SoundOptions;
}

export default class DirectionalSound extends Sound {
    constructor(
        source: string,
        { name = generateRandomName("DirectionalSound"), ...options }: SoundOptions = {},
    ) {
        super({ source, name, ...options });

        this.setEntityType(ENTITY_TYPES.AUDIO.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.AUDIO.SUBTYPES.DIRECTIONAL);
    }

    setupAudio(): void {
        super.setupAudio();
        this.createPannerNode(this.options as PannerOptions);
    }

    hasPannerNode(): boolean {
        return !!this.pannerNode;
    }

    createPannerNode(options: PannerOptions = {}): void {
        const {
            coneInnerAngleDegrees = 360,
            coneOuterAngleDegrees = 0,
            coneOuterGain = 0,
            maxDistance = 10000,
            rolloffFactor = 1,
            refDistance = 1,
        } = options;

        this.pannerNode = Audio.context.createPanner();

        this.pannerNode.panningModel = "HRTF";
        this.pannerNode.distanceModel = "inverse";
        this.pannerNode.refDistance = refDistance;
        this.pannerNode.maxDistance = maxDistance;
        this.pannerNode.rolloffFactor = rolloffFactor;
        this.pannerNode.coneInnerAngle = coneInnerAngleDegrees;
        this.pannerNode.coneOuterAngle = coneOuterAngleDegrees;
        this.pannerNode.coneOuterGain = coneOuterGain;
    }

    connect(): void {
        if (this.connected) {
            this.disconnect();
        }

        this.volumeNode.connect(Audio.getMasterVolumeNode());
        this.pannerNode.connect(this.volumeNode);
        this.audioNode.connect(this.pannerNode);
        this.connected = true;

        this.tryAutoplay();
    }

    disconnect(): void {
        if (this.connected) {
            this.volumeNode.disconnect();
            this.pannerNode.disconnect();
            this.audioNode.disconnect();
            this.connected = false;
        }
    }

    updatePannerOrientation(): void {
        const vec = new Vector3(0, 0, 1);
        const m = this.getBody().matrixWorld;

        const mx = m.elements[12],
            my = m.elements[13],
            mz = m.elements[14];
        m.elements[12] = m.elements[13] = m.elements[14] = 0;

        vec.applyMatrix4(m);
        vec.normalize();

        this.pannerNode.orientationX.setValueAtTime(vec.x, Audio.context.currentTime);
        this.pannerNode.orientationY.setValueAtTime(vec.y, Audio.context.currentTime);
        this.pannerNode.orientationZ.setValueAtTime(vec.z, Audio.context.currentTime);

        m.elements[12] = mx;
        m.elements[13] = my;
        m.elements[14] = mz;
    }

    updatePannerPosition(): void {
        this.getBody().updateMatrixWorld();
        const position = new Vector3();

        position.setFromMatrixPosition(this.getBody().matrixWorld);

        this.pannerNode.positionX.setValueAtTime(position.x, Audio.context.currentTime);
        this.pannerNode.positionY.setValueAtTime(position.y, Audio.context.currentTime);
        this.pannerNode.positionZ.setValueAtTime(position.z, Audio.context.currentTime);
    }

    update(dt?: number): void {
        super.update(dt);
        if (this.hasPannerNode()) {
            this.updatePannerOrientation();
            this.updatePannerPosition();
        }
    }

    static create(data: DirectionalSoundData = {}): DirectionalSound {
        const {
            source,
            loop,
            loopStart,
            loopEnd,
            autoplay,
            reconnectOnReset,
            name,
            options = {},
        } = data;
        return new DirectionalSound(source, {
            loop,
            loopStart,
            loopEnd,
            autoplay,
            reconnectOnReset,
            name,
            ...options,
        });
    }
}
