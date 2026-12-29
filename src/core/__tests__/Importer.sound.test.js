jest.mock("whatwg-fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({ start: jest.fn(), stop: jest.fn(), send: jest.fn() })),
}));
jest.mock("../../scripts/Scripts", () => ({ get: jest.fn() }));
jest.mock("../Scene", () => ({
    add: jest.fn(),
    remove: jest.fn(),
    getCameraBody: jest.fn(),
}));

import { Importer } from "../Importer";
import Audio from "../../audio/Audio";
import Sound from "../../audio/sound";

const makeParam = (value = 0) => ({
    value,
    setValueAtTime: jest.fn(),
    linearRampToValueAtTime: jest.fn(),
    exponentialRampToValueAtTime: jest.fn(),
    cancelScheduledValues: jest.fn(),
});

const makeNode = () => ({
    connect: jest.fn(),
    disconnect: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    start: jest.fn(),
    stop: jest.fn(),
    gain: makeParam(1),
    detune: makeParam(0),
    playbackRate: makeParam(1),
});

const saved = extra => ({
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    uuid: "11111111-1111-1111-1111-111111111111",
    name: "boom",
    data: {},
    ...extra,
});

describe("Importer.completeSoundCreation", () => {
    beforeEach(() => {
        Audio.reset();
        Audio.context = {
            currentTime: 0,
            createBufferSource: jest.fn(makeNode),
            createGain: jest.fn(makeNode),
        };
        Audio.masterVolumeNode = makeNode();
        Audio.buffersMap = { boom: { sampleRate: 44100, duration: 1, numberOfChannels: 2 } };
    });

    afterEach(() => {
        Audio.context = null;
        Audio.buffersMap = {};
        Audio.reset();
    });

    it("clamps a saved volume of 5 to 1", () => {
        const data = saved({ source: "boom", volume: 5 });
        const sound = Sound.create(data);

        Importer.completeSoundCreation(sound, data);

        expect(sound.getVolume()).toBe(1);
    });

    it("keeps a saved volume in range and a saved detune", () => {
        const data = saved({ source: "boom", volume: 0.4, detune: 100 });
        const sound = Sound.create(data);

        Importer.completeSoundCreation(sound, data);

        expect(sound.getVolume()).toBe(0.4);
        expect(sound.getDetune()).toBe(100);
        expect(sound.toJSON().volume).toBe(0.4);
    });

    it("imports a sound with no source or an unloaded file without throwing or logging", () => {
        const error = jest.spyOn(console, "error").mockImplementation(() => {});
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

        [saved({ volume: 0.5 }), saved({ source: "missing.mp3", volume: 5 })].forEach(data => {
            expect(() => Importer.completeSoundCreation(Sound.create(data), data)).not.toThrow();
        });

        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
        error.mockRestore();
        warn.mockRestore();
    });
});
