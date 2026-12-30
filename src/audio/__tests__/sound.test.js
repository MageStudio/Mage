jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({ start: jest.fn(), stop: jest.fn(), send: jest.fn() })),
}));
jest.mock("../../scripts/Scripts", () => ({ get: jest.fn() }));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn() }));
jest.mock("../../core/Scene", () => ({
    add: jest.fn(),
    remove: jest.fn(),
    getCameraBody: jest.fn(),
}));

import Audio from "../Audio";
import Sound from "../sound";
import DirectionalSound from "../directionalSound";
import AmbientSound from "../ambientSound";
import { ENTITY_EVENTS } from "../../entities/constants";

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
    gain: makeParam(1),
    detune: makeParam(0),
});

const makeSourceNode = () => {
    const listeners = [];
    return {
        ...makeNode(),
        buffer: null,
        loop: false,
        start: jest.fn(),
        stop: jest.fn(),
        playbackRate: makeParam(1),
        addEventListener: jest.fn((type, fn) => listeners.push({ type, fn })),
        fireEnded: () => listeners.filter(l => l.type === "ended").forEach(l => l.fn()),
    };
};

const makePanner = () => ({
    ...makeNode(),
    positionX: makeParam(),
    positionY: makeParam(),
    positionZ: makeParam(),
    orientationX: makeParam(),
    orientationY: makeParam(),
    orientationZ: makeParam(),
});

let sources;
let ctx;

const makeSound = (options = {}) => new Sound({ source: "boom", ...options });
const live = () => sources.filter(s => s.start.mock.calls.length > 0);
const lastStart = node => node.start.mock.calls[node.start.mock.calls.length - 1];

const setup = () => {
    sources = [];
    ctx = {
        currentTime: 0,
        state: "running",
        createBufferSource: jest.fn(() => {
            const node = makeSourceNode();
            sources.push(node);
            return node;
        }),
        createGain: jest.fn(makeNode),
        createPanner: jest.fn(makePanner),
    };
    Audio.reset();
    Audio.editMode = false;
    Audio.context = ctx;
    Audio.masterVolumeNode = makeNode();
    Audio.buffersMap = { boom: { sampleRate: 44100, duration: 10, numberOfChannels: 2 } };
};

const teardown = () => {
    Audio.context = null;
    Audio.buffersMap = {};
    Audio.editMode = false;
    Audio.reset();
};

describe("Sound disposal", () => {
    beforeEach(() => {
        jest.useFakeTimers();
        setup();
    });

    afterEach(() => {
        jest.useRealTimers();
        teardown();
    });

    test("S9: dispose of a playing sound stops every copy and leaves no timers", () => {
        const sound = makeSound();
        sound.play({ mode: "overlap" });
        sound.play({ mode: "overlap" });
        sound.play({ mode: "overlap" });
        const nodes = live();
        expect(nodes.length).toBe(3);

        sound.dispose();

        nodes.forEach(node => expect(node.stop).toHaveBeenCalled());
        expect(jest.getTimerCount()).toBe(0);
        expect(sound.isPlaying()).toBe(false);
    });

    test("S9: Audio.dispose stops every copy of every sound", () => {
        const a = makeSound();
        const b = makeSound();
        a.play({ mode: "overlap" });
        a.play({ mode: "overlap" });
        b.play();

        Audio.dispose();

        live().forEach(node => expect(node.stop).toHaveBeenCalled());
        expect(jest.getTimerCount()).toBe(0);
    });

    test("S9: dispose does not fire the ended event", () => {
        const sound = makeSound();
        const ended = jest.fn();
        sound.addEventListener(ENTITY_EVENTS.AUDIO.ENDED, ended);
        sound.play();

        sound.dispose();

        expect(ended).not.toHaveBeenCalled();
    });

    test("S9: a source ending after dispose does not rebuild or reconnect the graph", () => {
        const sound = makeSound();
        sound.play();
        const setupAudio = jest.spyOn(sound, "setupAudio");
        const connect = jest.spyOn(sound, "connect");

        sound.dispose();
        live().forEach(node => node.fireEnded());
        jest.runAllTimers();

        expect(setupAudio).not.toHaveBeenCalled();
        expect(connect).not.toHaveBeenCalled();
    });

    test("a stopped sound leaves no timers", () => {
        const sound = makeSound();
        sound.play();
        sound.stop();
        sound.stop();

        expect(jest.getTimerCount()).toBe(0);
    });

    test("a disposed sound is removed from Audio.levelSounds", () => {
        const a = makeSound();
        const b = makeSound();
        expect(Audio.levelSounds.length).toBe(2);

        a.dispose();

        expect(Audio.levelSounds.length).toBe(1);
        expect(Audio.levelSounds[0]).toBe(b);
    });

    test("Audio.dispose disposes every level sound and ends empty", () => {
        const sounds = [makeSound(), makeSound(), makeSound()];
        const spies = sounds.map(s => jest.spyOn(s, "dispose"));

        Audio.dispose();

        spies.forEach(spy => expect(spy).toHaveBeenCalledTimes(1));
        expect(Audio.levelSounds.length).toBe(0);
    });

    test("disposing a deferred sound does not throw and Audio.dispose still clears every level sound", () => {
        const deferred = new Sound({ source: "boom", setupConfig: { deferred: true } });
        const other = makeSound();

        expect(deferred.volumeNode).toBeNull();
        expect(() => deferred.dispose()).not.toThrow();
        expect(Audio.levelSounds).toEqual([other]);

        const deferredToo = new Sound({ source: "boom", setupConfig: { deferred: true } });
        expect(() => Audio.dispose()).not.toThrow();
        expect(Audio.levelSounds.length).toBe(0);
        expect(deferredToo.isDisposed()).toBe(true);
        expect(other.isDisposed()).toBe(true);
    });
});

describe("Sound playback", () => {
    beforeEach(() => setup());
    afterEach(() => teardown());

    test("S2: pause then play goes on from the same point", () => {
        const sound = makeSound();
        sound.play({});
        ctx.currentTime = 3;
        sound.pause();
        ctx.currentTime = 8;
        sound.play({});

        expect(live().length).toBe(2);
        expect(lastStart(live()[1])[1]).toBeCloseTo(3);
        expect(sound.isPlaying()).toBe(true);
    });

    test("S2: pause then play on a looping sound goes on from the same point, modulo the duration", () => {
        const sound = makeSound();
        sound.play({ loop: true });
        ctx.currentTime = 23;
        sound.pause();
        sound.play({});

        const resumed = live()[1];
        expect(lastStart(resumed)[1]).toBeCloseTo(3);
        expect(resumed.loop).toBe(true);
    });

    test("S2: pause then play at pitch 2 advances the position at double speed", () => {
        const sound = makeSound();
        sound.play({ pitch: 2 });
        ctx.currentTime = 2;
        sound.pause();
        sound.play({});

        const resumed = live()[1];
        expect(lastStart(resumed)[1]).toBeCloseTo(4);
        expect(resumed.playbackRate.value).toBe(2);
    });

    test("S2: the position follows detune as well as pitch", () => {
        const sound = makeSound();
        sound.play({ pitch: 1 });
        sound.detune(1200);
        ctx.currentTime = 1;
        sound.detune(0);
        ctx.currentTime = 2;
        sound.pause();
        sound.play({});

        expect(lastStart(live()[1])[1]).toBeCloseTo(3);
    });

    test("S2: stop then play starts from 0", () => {
        const sound = makeSound();
        sound.play({});
        ctx.currentTime = 4;
        sound.stop();
        sound.play({});

        expect(live().length).toBe(2);
        expect(lastStart(live()[1])[1]).toBe(0);
        expect(sound.isPlaying()).toBe(true);
    });

    test("S2: pause marks the sound as not playing and play adds no copy to a paused sound", () => {
        const sound = makeSound();
        sound.play({ mode: "overlap" });
        sound.play({ mode: "overlap" });
        sound.pause();
        expect(sound.isPlaying()).toBe(false);

        sound.play({ mode: "overlap" });

        expect(live().length).toBe(4);
        expect(sound.voices.length).toBe(2);
    });

    test("S4: play({}) uses the sound's own volume", () => {
        const sound = makeSound();
        sound.setVolume(0.4);
        sound.play({});

        expect(sound.voices[0].volume).toBe(0.4);
        expect(sound.voices[0].gain.gain.setValueAtTime).toHaveBeenCalledWith(0.4, 0);
    });

    test("S4: play({ volume }) applies to that play only", () => {
        const sound = makeSound();
        sound.setVolume(0.8);
        sound.play({ volume: 0.2 });

        expect(sound.voices[0].volume).toBe(0.2);
        expect(sound.getVolume()).toBe(0.8);
        sound.stop();
        sound.play({});
        expect(sound.voices[0].volume).toBe(0.8);
    });

    test("S5: play({ loop: true }) repeats until stop", () => {
        const sound = makeSound();
        sound.play({ loop: true });

        expect(live()[0].loop).toBe(true);
        sound.stop();
        expect(sound.isPlaying()).toBe(false);
    });

    test("S5: play({ loop: false }) plays once even when the sound's loop is on", () => {
        const sound = makeSound({ loop: true });
        sound.play({ loop: false });

        expect(live()[0].loop).toBe(false);
    });

    test("S5: without loop the sound's own setting is used", () => {
        const looping = makeSound({ loop: true });
        looping.play({});
        const once = makeSound({ loop: false });
        once.play({});

        expect(live()[0].loop).toBe(true);
        expect(live()[1].loop).toBe(false);
    });

    test("S6: play({ pitch }) sets the playback rate, limited to 0.1 to 16", () => {
        const rates = [2, 0.01, 100, NaN, Infinity, undefined].map(pitch => {
            const sound = makeSound();
            sound.play({ pitch });
            return sources[sources.length - 1].playbackRate.value;
        });

        expect(rates).toEqual([2, 0.1, 16, 1, 1, 1]);
    });

    test("S7: three overlap plays within 0.2 s give three copies at once", () => {
        const sound = makeSound();
        sound.play({ mode: "overlap" });
        ctx.currentTime = 0.1;
        sound.play({ mode: "overlap" });
        ctx.currentTime = 0.2;
        sound.play({ mode: "overlap" });

        expect(sound.voices.length).toBe(3);
        expect(live().length).toBe(3);
        live().forEach(node => expect(node.stop).not.toHaveBeenCalled());
    });

    test("S7: at most 8 copies play at once and a 9th replaces the oldest", () => {
        const sound = makeSound();
        for (let i = 0; i < 9; i++) sound.play({ mode: "overlap" });

        expect(sound.voices.length).toBe(8);
        expect(live().length).toBe(9);
        const first = live()[0];
        expect(first.stop).toHaveBeenCalled();
        live()
            .slice(1)
            .forEach(node => expect(node.stop).not.toHaveBeenCalled());
    });

    test("restart mode and no mode restart a playing sound from 0 with one copy", () => {
        const sound = makeSound();
        sound.play({ mode: "restart" });
        ctx.currentTime = 2;
        sound.play({});
        sound.play({ mode: "restart" });

        expect(sound.voices.length).toBe(1);
        expect(live().length).toBe(3);
        expect(lastStart(live()[2])[1]).toBe(0);
        expect(live()[0].stop).toHaveBeenCalled();
        expect(live()[1].stop).toHaveBeenCalled();
    });

    test("stop, pause and setVolume act on every copy", () => {
        const sound = makeSound();
        sound.play({ mode: "overlap" });
        sound.play({ mode: "overlap" });
        sound.setVolume(0.3);
        sound.voices.forEach(v => expect(v.volume).toBe(0.3));

        sound.pause();
        live().forEach(node => expect(node.stop).toHaveBeenCalledTimes(1));

        sound.play();
        sound.stop();
        expect(sound.voices.length).toBe(0);
        live()
            .slice(2)
            .forEach(node => expect(node.stop).toHaveBeenCalled());
    });

    test("the positional form keeps its fade-in and does nothing while playing", () => {
        const sound = makeSound();
        sound.play(0.5);

        const gain = sound.voices[0].gain.gain;
        expect(gain.setValueAtTime).toHaveBeenCalledWith(0, 0);
        expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.5, 0.1);

        sound.play(0.5);
        expect(live().length).toBe(1);
    });

    test("the object form has no fade-in by default and honours delay and ramp", () => {
        const plain = makeSound();
        plain.play({});
        expect(plain.voices[0].gain.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

        const faded = makeSound();
        faded.play({ delay: 200 });
        expect(faded.voices[0].gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, 0.2);
    });

    test("ended fires once when the last copy ends, and not on pause or restart", () => {
        const sound = makeSound();
        const ended = jest.fn();
        sound.addEventListener(ENTITY_EVENTS.AUDIO.ENDED, ended);

        sound.play({ mode: "overlap" });
        sound.play({ mode: "overlap" });
        sound.pause();
        sound.play({});
        sound.play({ mode: "restart" });
        expect(ended).not.toHaveBeenCalled();

        sound.play({ mode: "overlap" });
        const [a, b] = sound.voices.map(v => v.source);
        a.fireEnded();
        expect(ended).not.toHaveBeenCalled();
        b.fireEnded();
        expect(ended).toHaveBeenCalledTimes(1);
        expect(sound.isPlaying()).toBe(false);
    });

    test("ended fires once when stop ends the last copies", () => {
        const sound = makeSound();
        const ended = jest.fn();
        sound.addEventListener(ENTITY_EVENTS.AUDIO.ENDED, ended);
        sound.play({ mode: "overlap" });
        sound.play({ mode: "overlap" });

        sound.stop();
        live().forEach(node => node.fireEnded());

        expect(ended).toHaveBeenCalledTimes(1);
    });

    test("stop on a sound that is not playing does not fire ended", () => {
        const sound = makeSound();
        const ended = jest.fn();
        sound.addEventListener(ENTITY_EVENTS.AUDIO.ENDED, ended);
        sound.stop();
        expect(ended).not.toHaveBeenCalled();
    });

    test("a quick stop then play is not lost", () => {
        const sound = makeSound();
        sound.play();
        sound.stop();
        sound.play();

        expect(sound.isPlaying()).toBe(true);
        expect(sound.voices.length).toBe(1);
    });
});

describe("Sound volume", () => {
    beforeEach(() => setup());
    afterEach(() => teardown());

    test("the default sound volume is 1 and the default master volume is 1", () => {
        expect(makeSound().getVolume()).toBe(1);
        Audio.context.destination = makeNode();
        Audio.masterVolumeNode = null;
        Audio.createMasterVolumeNode();
        expect(Audio.masterVolumeNode.gain.setValueAtTime).toHaveBeenCalledWith(1, 0);
    });

    test("setVolume clamps to 0 to 1 and ignores non-finite values", () => {
        const sound = makeSound();
        sound.setVolume(5);
        expect(sound.getVolume()).toBe(1);
        sound.setVolume(-2);
        expect(sound.getVolume()).toBe(0);
        sound.setVolume(0.3);
        sound.setVolume(NaN);
        sound.setVolume(Infinity);
        sound.setVolume(undefined);
        expect(sound.getVolume()).toBe(0.3);
    });

    test("the volume works before the first play and survives later plays", () => {
        const sound = makeSound({ setupConfig: { deferred: true } });
        sound.setVolume(0.25);
        expect(sound.getVolume()).toBe(0.25);

        sound.play({});
        sound.stop();
        sound.play({});
        sound.play({ mode: "overlap" });

        expect(sound.getVolume()).toBe(0.25);
        expect(sound.voices[0].volume).toBe(0.25);
    });

    test("toJSON volume is the sound's own volume, not the momentary gain or master volume", () => {
        const sound = makeSound();
        sound.setVolume(0.6);
        sound.play({ volume: 0.1 });
        sound.volumeNode.gain.value = 0.01;
        Audio.masterVolumeNode.gain.value = 7;

        expect(sound.toJSON().volume).toBe(0.6);
    });

    test("setSource, setLoop and setAutoplay survive toJSON followed by create", () => {
        const sound = makeSound({ loop: false, autoplay: false });
        Audio.buffersMap.coin = Audio.buffersMap.boom;
        sound.setSource("coin");
        sound.setLoop(true);
        sound.setAutoplay(true);
        sound.setVolume(0.5);

        const copy = Sound.create(JSON.parse(JSON.stringify(sound.toJSON())));

        expect(copy.getSource()).toBe("coin");
        expect(copy.loop).toBe(true);
        expect(copy.autoplay).toBe(true);
        expect(copy.getVolume()).toBe(0.5);
    });

    test("in create a defined top-level field wins over the same field in options", () => {
        const sound = Sound.create({
            source: "boom",
            loop: true,
            options: { loop: false, source: "x" },
        });
        expect(sound.loop).toBe(true);
        expect(sound.getSource()).toBe("boom");

        const fallback = Sound.create({ source: "boom", options: { loop: true } });
        expect(fallback.loop).toBe(true);
    });

    test("create from saved data keeps tags, transforms and scripts out of options and logs nothing", () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const log = jest.spyOn(console, "log").mockImplementation(() => {});
        const data = {
            source: "boom",
            tags: ["coin"],
            tag: "coin",
            position: { x: 1, y: 2, z: 3 },
            scale: { x: 2, y: 2, z: 2 },
            scripts: [{ name: "a" }],
            uuid: "u",
            playing: true,
            hasPlayed: true,
            options: {},
        };

        [Sound, AmbientSound, DirectionalSound].forEach(Cls => {
            const sound = Cls.create(data);
            ["position", "scale", "scripts", "uuid", "playing", "hasPlayed"].forEach(key =>
                expect(sound.options).not.toHaveProperty(key),
            );
            expect(sound.options.tags).toEqual([]);
        });

        expect(warn).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
        warn.mockRestore();
        log.mockRestore();
    });

    test("an autoplay sound whose first explicit play is overlap does not start two copies", () => {
        const sound = makeSound({ autoplay: true });
        expect(sound.voices.length).toBe(1);

        sound.play({ mode: "overlap" });

        expect(sound.voices.length).toBe(1);
    });

    test("in create of the ambient and directional sounds a defined top-level field wins too", () => {
        const data = { source: "boom", loop: true, options: { loop: false, source: "x" } };
        const ambient = AmbientSound.create(data);
        const directional = DirectionalSound.create(data);

        [ambient, directional].forEach(sound => {
            expect(sound.loop).toBe(true);
            expect(sound.getSource()).toBe("boom");
        });
    });
});

describe("Sound without a source", () => {
    let warn;
    let error;

    beforeEach(() => {
        setup();
        warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        error = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        warn.mockRestore();
        error.mockRestore();
        teardown();
    });

    test("creating or importing a sound with no source or an unloaded file does not throw or log", () => {
        expect(() => new Sound({})).not.toThrow();
        expect(() => Sound.create({})).not.toThrow();
        expect(() => Sound.create({ source: "missing.mp3" })).not.toThrow();
        expect(() => new AmbientSound(undefined)).not.toThrow();
        expect(() => new DirectionalSound("missing.mp3")).not.toThrow();

        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    test("playing it does nothing and warns once per sound", () => {
        const noSource = new Sound({});
        const missing = new Sound({ source: "missing.mp3" });

        noSource.play({});
        noSource.play({});
        noSource.play();
        missing.play({ mode: "overlap" });
        missing.play({ mode: "overlap" });

        expect(sources.filter(s => s.start.mock.calls.length).length).toBe(0);
        expect(warn).toHaveBeenCalledTimes(2);
        expect(error).not.toHaveBeenCalled();
        expect(noSource.isPlaying()).toBe(false);
    });

    test("a file that loads after the sound was created can be played", () => {
        const late = new Sound({ source: "late.mp3" });
        Audio.buffersMap["late.mp3"] = { sampleRate: 44100, duration: 2, numberOfChannels: 1 };

        late.play({});

        expect(late.isPlaying()).toBe(true);
        expect(warn).not.toHaveBeenCalled();
    });
});

describe("Audio edit mode and unlock", () => {
    let warn;

    beforeEach(() => {
        setup();
        warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        warn.mockRestore();
        teardown();
    });

    test("setEditMode(true) stops what plays and makes play do nothing without warnings", () => {
        const sound = makeSound();
        sound.play({});
        expect(sound.isPlaying()).toBe(true);

        Audio.setEditMode(true);
        expect(sound.isPlaying()).toBe(false);

        sound.play({});
        sound.play(1);
        const missing = new Sound({ source: "missing.mp3" });
        missing.play({});

        expect(live().length).toBe(1);
        expect(warn).not.toHaveBeenCalled();
        expect(Audio.isEditMode()).toBe(true);
    });

    test("setEditMode(true) stops autoplay", () => {
        Audio.setEditMode(true);
        const sound = makeSound({ autoplay: true });

        expect(sound.isPlaying()).toBe(false);
        expect(live().length).toBe(0);
    });

    test("setEditMode(false) lets sounds play again", () => {
        Audio.setEditMode(true);
        Audio.setEditMode(false);
        const sound = makeSound();
        sound.play({});
        expect(sound.isPlaying()).toBe(true);
    });

    test("S8: a one-shot asked for before the first tap is skipped, a loop waits for the tap", () => {
        ctx.state = "suspended";
        const once = makeSound();
        once.play({});
        once.play(1);
        const music = makeSound();
        music.play({ loop: true });

        expect(once.isPlaying()).toBe(false);
        expect(music.isPlaying()).toBe(false);
        expect(live().length).toBe(0);
        expect(warn).not.toHaveBeenCalled();

        ctx.state = "running";
        once.play({});
        expect(once.isPlaying()).toBe(true);
    });
});

describe("DirectionalSound", () => {
    beforeEach(() => setup());
    afterEach(() => teardown());

    const makeDirectional = () => new DirectionalSound("boom");

    test("overlap, pause and volume work through the panner", () => {
        const sound = makeDirectional();
        sound.play({ mode: "overlap" });
        sound.play({ mode: "overlap" });
        sound.play({ mode: "overlap" });
        expect(sound.voices.length).toBe(3);
        sound.voices.forEach(v => expect(v.gain.connect).toHaveBeenCalledWith(sound.pannerNode));
        expect(ctx.createPanner).toHaveBeenCalledTimes(1);

        sound.setVolume(0.5);
        sound.voices.forEach(v => expect(v.volume).toBe(0.5));

        ctx.currentTime = 2;
        sound.pause();
        ctx.currentTime = 6;
        sound.play({});
        live()
            .slice(3)
            .forEach(node => expect(lastStart(node)[1]).toBeCloseTo(2));
        expect(sound.getVolume()).toBe(0.5);
    });

    test("a sound that keeps moving keeps one panner across plays", () => {
        const sound = makeDirectional();
        sound.play({});
        sound.stop();
        sound.play({});
        expect(ctx.createPanner).toHaveBeenCalledTimes(1);
    });
});
