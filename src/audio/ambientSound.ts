import { ENTITY_TYPES } from "../entities/constants";
import { generateRandomName } from "../lib/uuid";
import Sound from "./sound";
import type { SoundOptions } from "./sound";

export interface AmbientSoundData extends SoundOptions {
    source?: string;
    options?: SoundOptions;
}

export default class AmbientSound extends Sound {
    constructor(
        source: string,
        { name = generateRandomName("AmbientSound"), ...options }: SoundOptions = {},
    ) {
        super({ source, name, ...options });
        this.setEntityType(ENTITY_TYPES.AUDIO.TYPE);
        this.setEntitySubtype(ENTITY_TYPES.AUDIO.SUBTYPES.AMBIENT);
    }

    static create(data: AmbientSoundData = {}): AmbientSound {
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
        return new AmbientSound(source, {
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
