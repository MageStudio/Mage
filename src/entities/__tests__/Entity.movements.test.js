// Movements (goTo, rotateTo, scaleTo, fadeTo) run on the real easing module with a fake
// between.js, so each test drives updates and completion by hand.
jest.mock("three", () => jest.requireActual("three"));
jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({
        start: jest.fn(),
        stop: jest.fn(),
        send: jest.fn(),
        onTransition: jest.fn(),
    })),
}));
jest.mock("between.js", () => {
    const created = [];
    class FakeTween {
        constructor(start, dest) {
            this.start = start;
            this.dest = dest;
            this.paused = false;
            this.listeners = {};
            this.durations = [];
            this.easings = [];
            created.push(this);
        }
        time(t) {
            this.duration = t;
            return this;
        }
        easing(e) {
            this.ease = e;
            return this;
        }
        loop() {
            return this;
        }
        on(event, cb) {
            this.listeners[event] = cb;
            return this;
        }
        pause() {
            this.paused = true;
            return this;
        }
        play() {
            this.paused = false;
            return this;
        }
        // What a running between.js tween does on its last frame.
        finish() {
            if (this.paused) return;
            this.listeners.update(this.dest);
            this.listeners.complete();
        }
        tick(value) {
            if (!this.paused) this.listeners.update(value);
        }
    }
    FakeTween.Easing = { Linear: { None: k => k } };
    FakeTween.created = created;
    return { __esModule: true, default: FakeTween };
});

import * as THREE from "three";
import Between from "between.js";
import Element from "../Element";
import Entity from "../Entity";
import Physics from "../../physics";
import Scene from "../../core/Scene";
import { clearAllTweens, resumeAllTweens, pauseAllTweens } from "../../lib/easing";

const make = name => new Element({ body: new THREE.Object3D(), name });
const last = () => Between.created[Between.created.length - 1];

beforeEach(() => {
    Scene.createScene("movements-test");
    Between.created.length = 0;
    clearAllTweens();
    jest.spyOn(Physics, "hasElement").mockReturnValue(false);
    jest.spyOn(Physics, "disposeElement").mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe("movement onComplete (S6)", () => {
    it.each([
        ["goTo", { x: 5 }, "getPosition"],
        ["rotateTo", { x: 1 }, "getRotation"],
        ["scaleTo", { x: 3, y: 3, z: 3 }, "getScale"],
    ])(
        "S6: %s calls onComplete once, after the last update set the target",
        (method, target, getter) => {
            const e = make("a");
            let seenAtComplete;
            const onComplete = jest.fn(() => {
                seenAtComplete = e[getter]().x;
            });

            e[method](target, 100, { onComplete });
            expect(onComplete).not.toHaveBeenCalled();
            last().finish();

            expect(onComplete).toHaveBeenCalledTimes(1);
            expect(seenAtComplete).toBe(target.x);
        },
    );

    it("S6: fadeTo calls onComplete once, after the opacity reached the target", () => {
        const e = make("a");
        let seen;
        const onComplete = jest.fn(() => {
            seen = e.opacity;
        });

        e.fadeTo(0.25, 100, { onComplete });
        last().finish();

        expect(onComplete).toHaveBeenCalledTimes(1);
        expect(seen).toBe(0.25);
    });

    it("resolves the promise of a finished movement", async () => {
        const e = make("a");
        const promise = e.goTo({ x: 1 }, 100);
        last().finish();
        await expect(promise).resolves.toBeDefined();
    });
});

describe("movement easing (S7)", () => {
    const fn = k => k * k;

    it.each([
        ["goTo", { x: 1 }],
        ["rotateTo", { x: 1 }],
        ["scaleTo", { x: 2 }],
        ["fadeTo", 0.5],
    ])(
        "S7: %s passes the easing option to the tween and stays linear without it",
        (method, arg) => {
            const e = make("a");

            e[method](arg, 100, { easing: fn });
            expect(last().ease).toBe(fn);

            e[method](arg, 100);
            expect(last().ease(0.5)).toBe(0.5);
        },
    );
});

describe("movements of the same kind", () => {
    it("a newer movement stops the older one: no updates, no onComplete", () => {
        const e = make("a");
        const first = jest.fn();
        e.goTo({ x: 10 }, 100, { onComplete: first });
        const firstTween = last();
        e.goTo({ x: 20 }, 100);
        const spy = jest.spyOn(e, "setPosition");

        firstTween.tick({ x: 5, y: 0, z: 0 });
        firstTween.finish();

        expect(spy).not.toHaveBeenCalled();
        expect(first).not.toHaveBeenCalled();
    });

    it("resolves the promise of a stopped movement", async () => {
        const e = make("a");
        const promise = e.scaleTo({ x: 2 }, 100);
        e.scaleTo({ x: 3 }, 100);
        await expect(promise).resolves.toBeDefined();
    });

    it("different kinds run together", () => {
        const e = make("a");
        const a = jest.fn();
        const b = jest.fn();
        e.goTo({ x: 1 }, 100, { onComplete: a });
        const goTween = last();
        e.scaleTo({ x: 2 }, 100, { onComplete: b });
        const scaleTween = last();

        goTween.finish();
        scaleTween.finish();

        expect(a).toHaveBeenCalledTimes(1);
        expect(b).toHaveBeenCalledTimes(1);
    });

    it("two entities don't affect each other", () => {
        const one = make("one");
        const two = make("two");
        const done = jest.fn();
        one.goTo({ x: 1 }, 100, { onComplete: done });
        const oneTween = last();
        two.goTo({ x: 2 }, 100);

        oneTween.finish();

        expect(done).toHaveBeenCalledTimes(1);
    });

    it("a stopped tween is not started again by resumeAllTweens", () => {
        const e = make("a");
        e.goTo({ x: 1 }, 100);
        const old = last();
        pauseAllTweens();
        e.goTo({ x: 2 }, 100);
        resumeAllTweens();

        expect(old.paused).toBe(true);
        expect(last().paused).toBe(false);
    });

    it("a new movement of the same kind can start from onComplete", () => {
        const e = make("a");
        const next = jest.fn();
        e.goTo({ x: 1 }, 100, {
            onComplete: () => e.goTo({ x: 2 }, 100, { onComplete: next }),
        });
        last().finish();
        const chained = last();
        expect(e.movements.position).toBeDefined();

        chained.finish();

        expect(next).toHaveBeenCalledTimes(1);
        expect(e.getPosition().x).toBe(2);
        expect(e.movements.position).toBeUndefined();
    });
});

describe("dispose", () => {
    it("stops the movements so onComplete never runs", async () => {
        const e = make("a");
        const done = jest.fn();
        const promise = e.goTo({ x: 1 }, 100, { onComplete: done });
        e.fadeTo(0, 100, { onComplete: done });
        const tweens = [...Between.created];

        e.dispose();
        tweens.forEach(t => t.finish());

        expect(done).not.toHaveBeenCalled();
        await expect(promise).resolves.toBeDefined();
    });
});

describe("invalid durations", () => {
    it.each([0, -5, NaN, Infinity])("time %p becomes a positive 1 ms tween", time => {
        const e = make("a");
        const done = jest.fn();
        e.scaleTo({ x: 2 }, time, { onComplete: done });

        expect(last().duration).toBe(1);
        last().finish();

        expect(e.getScale().x).toBe(2);
        expect(done).toHaveBeenCalledTimes(1);
    });
});

describe("Entity base class", () => {
    it("exposes empty movements", () => {
        expect(new Entity().movements).toEqual({});
    });
});
