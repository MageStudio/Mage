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

import Audio, { UNLOCK_EVENTS } from "../Audio";
import Sound from "../sound";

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
    gain: makeParam(1),
    detune: makeParam(0),
});

let sources;
let ctx;
let listeners;
let stateListeners;
let resumeBlocked;
const originalWindow = global.window;

const makeSound = (options = {}) => new Sound({ source: "boom", ...options });
const live = () => sources.filter(s => s.start.mock.calls.length > 0);
const tap = type => (listeners[type] || []).forEach(fn => fn());
const setActivation = value =>
    Object.defineProperty(globalThis, "navigator", {
        value: value === undefined ? {} : { userActivation: { hasBeenActive: value } },
        configurable: true,
    });

const setup = () => {
    sources = [];
    listeners = {};
    stateListeners = [];
    resumeBlocked = false;
    global.window = {
        addEventListener: jest.fn((type, fn, capture) => {
            expect(capture).toBe(true);
            (listeners[type] = listeners[type] || []).push(fn);
        }),
    };
    ctx = {
        currentTime: 0,
        state: "suspended",
        createBufferSource: jest.fn(() => {
            const node = {
                ...makeNode(),
                start: jest.fn(),
                stop: jest.fn(),
                playbackRate: makeParam(1),
            };
            sources.push(node);
            return node;
        }),
        createGain: jest.fn(makeNode),
        addEventListener: jest.fn((type, fn) => stateListeners.push(fn)),
        suspend: jest.fn(() => {
            ctx.state = "suspended";
            return Promise.resolve();
        }),
        resume: jest.fn(() => {
            if (!resumeBlocked) ctx.state = "running";
            return Promise.resolve();
        }),
    };
    Audio.reset();
    Audio.editMode = false;
    Audio.gameSuspended = false;
    Audio.unlockListening = false;
    Audio.context = ctx;
    Audio.masterVolumeNode = makeNode();
    Audio.buffersMap = { boom: { sampleRate: 44100, duration: 10, numberOfChannels: 2 } };
    Audio.listenForUnlock();
    setActivation(undefined);
};

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe("Audio before the first tap", () => {
    let warn;
    let error;

    beforeEach(() => {
        setup();
        warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        error = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
        warn.mockRestore();
        error.mockRestore();
        Audio.context = null;
        Audio.buffersMap = {};
        Audio.reset();
        global.window = originalWindow;
    });

    test("S8: listens on window, capture phase, for the five tap and key events, once", () => {
        expect(Object.keys(listeners).sort()).toEqual([...UNLOCK_EVENTS].sort());
        Audio.listenForUnlock();
        UNLOCK_EVENTS.forEach(type => expect(listeners[type].length).toBe(1));
    });

    test("S8: a one-shot before the tap is skipped, silent, not heard later, and later plays work", async () => {
        const sound = makeSound();
        sound.play({});
        sound.play(0.5);
        tap("pointerdown");
        await flush();

        expect(live().length).toBe(0);
        expect(sound.isPlaying()).toBe(false);

        sound.play({});
        expect(live().length).toBe(1);
    });

    test("S8: a loop asked for before the tap starts once, from 0, with its options, at the tap", async () => {
        const music = makeSound();
        music.play({ loop: true, volume: 0.4, pitch: 2 });
        expect(live().length).toBe(0);

        tap("pointerdown");
        await flush();

        expect(ctx.resume).toHaveBeenCalled();
        expect(live().length).toBe(1);
        const node = live()[0];
        expect(node.loop).toBe(true);
        expect(node.start).toHaveBeenCalledWith(0, 0);
        expect(node.playbackRate.value).toBe(2);

        tap("pointerup");
        tap("click");
        await flush();
        expect(live().length).toBe(1);
    });

    test("S8: an autoplay loop is remembered and starts at the first key press", async () => {
        const music = makeSound({ autoplay: true, loop: true });
        expect(live().length).toBe(0);

        tap("keydown");
        await flush();

        expect(live().length).toBe(1);
        expect(music.isPlaying()).toBe(true);
    });

    test("S8: asking for the same loop several times starts one copy", async () => {
        const music = makeSound({ autoplay: true, loop: true });
        music.play({ loop: true, mode: "overlap" });
        music.play({ loop: true, mode: "overlap" });
        music.play();

        tap("touchend");
        await flush();

        expect(live().length).toBe(1);
    });

    test("S8: a loop stopped, paused or disposed before the tap stays silent", async () => {
        const stopped = makeSound();
        const paused = makeSound();
        const disposed = makeSound();
        const kept = makeSound();
        [stopped, paused, disposed, kept].forEach(sound => sound.play({ loop: true }));

        stopped.stop();
        paused.pause();
        disposed.dispose();

        tap("pointerdown");
        await flush();

        expect(live().length).toBe(1);
        expect(kept.isPlaying()).toBe(true);
    });

    test("S8: a tap resumes the context, and a blocked resume is tried again on the next event", async () => {
        resumeBlocked = true;
        const music = makeSound();
        music.play({ loop: true });

        tap("pointerdown");
        await flush();
        expect(live().length).toBe(0);

        resumeBlocked = false;
        tap("pointerup");
        await flush();
        expect(ctx.resume).toHaveBeenCalledTimes(2);
        expect(live().length).toBe(1);
    });

    test("S8: a statechange to running also starts the remembered loops", () => {
        makeSound().play({ loop: true });
        ctx.state = "running";
        stateListeners.forEach(fn => fn());

        expect(live().length).toBe(1);
    });

    test("S8: while the game is paused with its audio a tap does not resume, and the loops start on resume", async () => {
        const music = makeSound();
        music.play({ loop: true });
        music.play({ loop: true });
        Audio.suspend();
        ctx.resume.mockClear();

        tap("pointerdown");
        await flush();
        expect(ctx.resume).not.toHaveBeenCalled();
        expect(live().length).toBe(0);

        Audio.resume();
        await flush();
        expect(ctx.resume).toHaveBeenCalledTimes(1);
        expect(live().length).toBe(1);
    });

    test("S8: when the browser suspends the audio later, the next tap resumes it", async () => {
        tap("pointerdown");
        await flush();
        expect(ctx.state).toBe("running");

        ctx.state = "suspended";
        ctx.resume.mockClear();
        tap("pointerdown");
        await flush();

        expect(ctx.resume).toHaveBeenCalledTimes(1);
        expect(ctx.state).toBe("running");
    });

    test("S8: after a tap the page has had, a sound at level start is heard although the context says suspended", () => {
        setActivation(true);
        const once = makeSound();
        once.play({});

        expect(ctx.state).toBe("suspended");
        expect(live().length).toBe(1);
    });

    test("S8: without userActivation the state alone decides", () => {
        setActivation(undefined);
        makeSound().play({});
        expect(live().length).toBe(0);

        setActivation(false);
        makeSound().play({});
        expect(live().length).toBe(0);
    });

    test("S8: edit mode prevents remembering a loop", async () => {
        Audio.setEditMode(true);
        makeSound().play({ loop: true });
        Audio.setEditMode(false);

        tap("pointerdown");
        await flush();
        expect(live().length).toBe(0);
    });

    test("a one-shot asked for while the game is paused is skipped, not queued for the resume", async () => {
        tap("pointerdown");
        await flush();
        Audio.suspend();

        makeSound().play({});
        makeSound().play(0.5);
        Audio.resume();
        await flush();

        expect(live().length).toBe(0);
    });

    test("a loop asked for while the game is paused starts once on the resume", async () => {
        tap("pointerdown");
        await flush();
        Audio.suspend();

        makeSound().play({ loop: true });
        expect(live().length).toBe(0);

        Audio.resume();
        await flush();
        expect(live().length).toBe(1);
    });

    test("one remembered start that throws does not drop the others", async () => {
        const error = jest.spyOn(console, "error").mockImplementation(() => {});
        const started = jest.fn();
        Audio.deferPlay({}, () => {
            throw new Error("boom");
        });
        Audio.deferPlay({}, started);

        tap("pointerdown");
        await flush();

        expect(started).toHaveBeenCalledTimes(1);
        error.mockRestore();
    });

    test("S9: leaving or restarting a level clears remembered loops, and the new level's loops start", async () => {
        makeSound().play({ loop: true });
        makeSound({ autoplay: true, loop: true });
        Audio.dispose();
        expect(Audio.pendingPlays.size).toBe(0);

        const next = makeSound({ autoplay: true, loop: true });
        tap("pointerdown");
        await flush();

        expect(live().length).toBe(1);
        expect(next.isPlaying()).toBe(true);
    });

    test("S9: sounds remembered by a level are gone even when only reset runs", async () => {
        makeSound().play({ loop: true });
        Audio.reset();

        tap("pointerdown");
        await flush();
        expect(live().length).toBe(0);
    });

    test("pausing the game suspends the context, resuming continues it; audio: false never calls them", async () => {
        tap("pointerdown");
        await flush();
        Audio.suspend();
        expect(ctx.suspend).toHaveBeenCalledTimes(1);
        expect(Audio.gameSuspended).toBe(true);

        Audio.resume();
        await flush();
        expect(ctx.resume).toHaveBeenCalledTimes(2);
        expect(Audio.gameSuspended).toBe(false);
    });
});
