jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({ start: jest.fn(), stop: jest.fn(), send: jest.fn() })),
}));
jest.mock("../../../scripts/Scripts", () => ({ get: jest.fn() }));
jest.mock("../../../lib/meshUtils", () => ({
    isScene: jest.fn(() => false),
    serializeQuaternion: jest.fn(q => q),
    serializeVector: jest.fn(v => v),
}));
jest.mock("../../../images/Images", () => ({ get: jest.fn() }));
jest.mock("../../../lib/easing", () => ({ tweenTo: jest.fn() }));
jest.mock("../../../ui/index", () => ({ isLoadingScreenVisible: jest.fn(() => false) }));
jest.mock("../../../core/Scene", () => ({
    add: jest.fn(),
    remove: jest.fn(),
    getScene: jest.fn(() => ({})),
}));

import Proton from "three.proton";
import { Object3D } from "three";
import { Particles, PARTICLES } from "../Particles";

const POS_A = { x: 5, y: 6, z: 7 };
const POS_B = { x: -3, y: 2, z: 9 };

const makeParticles = () => {
    const particles = new Particles();
    particles.proton = new Proton();
    return particles;
};

const members = effect => (effect.getType() === "GROUP" ? [...effect.system.values()] : [effect]);

// Records the emitter position at the moment each particle is created.
const trackCreations = effect => {
    const created = [];
    members(effect).forEach(member => {
        const system = member.getSystem();
        const original = system.createParticle.bind(system);
        system.createParticle = (...args) => {
            created.push({ x: system.p.x, y: system.p.y, z: system.p.z });
            return original(...args);
        };
    });
    return created;
};

const liveCount = effect =>
    members(effect).reduce((sum, member) => sum + member.getSystem().particles.length, 0);

const frame = (particles, dt = 0.05) => {
    particles.proton.update(dt);
    particles.emitters.forEach(emitter => emitter.update(dt));
};

const ALL = [
    PARTICLES.FIRE,
    PARTICLES.RAIN,
    PARTICLES.SNOW,
    PARTICLES.FOUNTAIN,
    PARTICLES.TRAIL,
    PARTICLES.EXPLOSION,
];

describe("play and stop on every effect", () => {
    test.each(ALL)("%s starts new particles at the given world position", name => {
        const particles = makeParticles();
        const effect = particles.add(name);
        const created = trackCreations(effect);
        const before = JSON.stringify(effect.toJSON(true));

        effect.play({ position: POS_A });
        for (let i = 0; i < 10; i++) frame(particles);

        expect(created.length).toBeGreaterThan(0);
        created.forEach(p => expect(p).toEqual(POS_A));
        expect(JSON.stringify(effect.toJSON(true))).toBe(before);
        expect(effect.getPosition().x).toBe(0);
    });

    test.each(ALL)("%s does not move when it has a parent", name => {
        const particles = makeParticles();
        const effect = particles.add(name);
        const parent = new Object3D();
        parent.position.set(10, 0, 0);
        parent.add(effect.getBody());
        parent.updateMatrixWorld(true);
        const created = trackCreations(effect);
        const local = { ...effect.getPosition() };

        effect.play({ position: POS_A });
        for (let i = 0; i < 5; i++) frame(particles);

        created.forEach(p => expect(p).toEqual(POS_A));
        expect(effect.getPosition()).toEqual(local);
    });

    test.each(ALL)("%s stops creating particles after stop() and can play again", name => {
        const particles = makeParticles();
        const effect = particles.add(name);
        const created = trackCreations(effect);
        effect.setEmitMode("continuous");

        effect.play();
        for (let i = 0; i < 15; i++) frame(particles);
        effect.stop();
        const count = created.length;
        for (let i = 0; i < 15; i++) frame(particles);
        expect(created.length).toBe(count);

        effect.play();
        for (let i = 0; i < 15; i++) frame(particles);
        expect(created.length).toBeGreaterThan(count);
    });
});

describe("emit modes", () => {
    test("continuous: playing again with a position moves the start and keeps live particles", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);
        const created = trackCreations(effect);

        effect.play({ position: POS_A });
        for (let i = 0; i < 5; i++) frame(particles);
        const live = liveCount(effect);
        expect(live).toBeGreaterThan(0);

        effect.play({ position: POS_B });
        expect(liveCount(effect)).toBe(live);
        created.length = 0;
        for (let i = 0; i < 5; i++) frame(particles);

        expect(created.length).toBeGreaterThan(0);
        created.forEach(p => expect(p).toEqual(POS_B));
    });

    test("continuous: play() without a position returns to the placed position without restarting", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);
        const system = effect.getSystem();
        const created = trackCreations(effect);

        effect.play({ position: POS_A });
        for (let i = 0; i < 3; i++) frame(particles);
        const elapsed = system.currentEmitTime;
        expect(elapsed).toBeGreaterThan(0);

        effect.play();
        expect(system.currentEmitTime).toBe(elapsed);
        created.length = 0;
        for (let i = 0; i < 5; i++) frame(particles);

        expect(created.length).toBeGreaterThan(0);
        created.forEach(p => expect(p).toEqual({ x: 0, y: 0, z: 0 }));
    });

    test("play() without a position on a stopped effect starts it at the placed position", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);
        effect.setPosition({ x: 1, y: 2, z: 3 });
        const created = trackCreations(effect);

        effect.play();
        for (let i = 0; i < 5; i++) frame(particles);

        expect(created.length).toBeGreaterThan(0);
        created.forEach(p => expect(p).toEqual({ x: 1, y: 2, z: 3 }));
    });

    test("timed: runs for its duration, and playing again moves it and restarts the time", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE, { emitMode: "timed", emitDuration: 0.5 });
        const system = effect.getSystem();
        const created = trackCreations(effect);

        effect.play({ position: POS_A });
        for (let i = 0; i < 20; i++) frame(particles);
        const count = created.length;
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < 5; i++) frame(particles);
        expect(created.length).toBe(count);

        effect.play({ position: POS_B });
        expect(system.currentEmitTime).toBe(0);
        for (let i = 0; i < 3; i++) frame(particles);
        const moved = created.slice(count);
        expect(moved.length).toBeGreaterThan(0);
        moved.forEach(p => expect(p).toEqual(POS_B));
    });

    test("timed: playing again while running at a position restarts the time", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE, { emitMode: "timed", emitDuration: 0.5 });
        const system = effect.getSystem();

        effect.play({ position: POS_A });
        for (let i = 0; i < 4; i++) frame(particles);
        expect(system.currentEmitTime).toBeGreaterThan(0);
        effect.play({ position: POS_B });
        expect(system.currentEmitTime).toBe(0);
    });

    test("burst: each play creates one full batch at once at its own position", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE, { emitMode: "burst" });
        const created = trackCreations(effect);

        effect.play({ position: POS_A });
        const first = created.length;
        expect(first).toBeGreaterThan(0);
        expect(liveCount(effect)).toBe(first);
        effect.play({ position: POS_B });

        expect(created.length).toBeGreaterThan(first);
        created.slice(0, first).forEach(p => expect(p).toEqual(POS_A));
        created.slice(first).forEach(p => expect(p).toEqual(POS_B));
        expect(effect.getSystem().totalEmitTimes).not.toBe("once");
    });

    test("burst: without a position plays at the placed position", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE, { emitMode: "burst" });
        effect.setPosition({ x: 4, y: 4, z: 4 });
        const created = trackCreations(effect);

        effect.play();

        expect(created.length).toBeGreaterThan(0);
        created.forEach(p => expect(p).toEqual({ x: 4, y: 4, z: 4 }));
    });

    test("burst: Explosion shows particles right away, in every member", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.EXPLOSION);
        const created = trackCreations(effect);

        effect.play({ position: POS_A });

        members(effect).forEach(member =>
            expect(member.getSystem().particles.length).toBeGreaterThan(0),
        );
        created.forEach(p => expect(p).toEqual(POS_A));
        frame(particles);
        expect(liveCount(effect)).toBeGreaterThan(0);
    });

    test("group: continuous mode, duration and position reach every member", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.EXPLOSION, {
            emitMode: "timed",
            emitDuration: 0.5,
        });

        effect.play({ position: POS_A });

        members(effect).forEach(member => {
            expect(member.getSystem().totalEmitTimes).toBe(0.5);
            expect(member.getSystem().p).toMatchObject(POS_A);
        });
    });
});

describe("positions that do not count", () => {
    test.each([
        ["missing x", { y: 1, z: 1 }],
        ["NaN y", { x: 1, y: NaN, z: 1 }],
        ["Infinity z", { x: 1, y: 1, z: Infinity }],
        ["string x", { x: "1", y: 1, z: 1 }],
        ["null", null],
    ])("%s plays at the placed position", (_label, position) => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);
        effect.setPosition({ x: 1, y: 1, z: 1 });
        const created = trackCreations(effect);

        effect.play({ position });
        for (let i = 0; i < 5; i++) frame(particles);

        expect(created.length).toBeGreaterThan(0);
        created.forEach(p => expect(p).toEqual({ x: 1, y: 1, z: 1 }));
    });
});

describe("stop", () => {
    test("live particles finish their life after stop()", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);

        effect.play();
        for (let i = 0; i < 5; i++) frame(particles);
        const live = liveCount(effect);
        expect(live).toBeGreaterThan(0);

        effect.stop();
        expect(liveCount(effect)).toBe(live);
        frame(particles, 0.01);
        expect(liveCount(effect)).toBeGreaterThan(0);
        for (let i = 0; i < 60; i++) frame(particles);
        expect(liveCount(effect)).toBe(0);
    });
});

describe("auto emit and config", () => {
    test("S6: autoEmit starts by itself and runs without end, whatever the saved mode", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.EXPLOSION, { autoEmit: true, emitMode: "burst" });

        members(effect).forEach(member => expect(member.getSystem().totalEmitTimes).toBe(Infinity));
        expect(effect.getEmitMode()).toBe("burst");
    });

    test("a one-off burst on a looping autoEmit effect leaves the loop and place alone", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE, { autoEmit: true, emitMode: "burst" });
        const system = effect.getSystem();
        frame(particles);
        const placed = { ...system.p };

        effect.play({ position: POS_A });

        expect(system.totalEmitTimes).toBe(Infinity);
        expect(system.p).toMatchObject(placed);
        frame(particles);
        expect(system.p).toMatchObject(placed);
    });

    test("emitMode and emitDuration given to Particles.add are kept in the config", () => {
        const particles = makeParticles();
        const single = particles.add(PARTICLES.FIRE, { emitMode: "timed", emitDuration: 2 });
        const group = particles.add(PARTICLES.EXPLOSION, { emitMode: "continuous" });

        expect(single.toJSON(true).options).toMatchObject({ emitMode: "timed", emitDuration: 2 });
        expect(group.toJSON(true).options.emitMode).toBe("continuous");
        expect(particles.add(PARTICLES.EXPLOSION).getEmitMode()).toBe("burst");
        expect(particles.add(PARTICLES.FIRE).toJSON(true).options.emitMode).toBeUndefined();
    });

    test("giving emitMode to Particles.add does not start the effect", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE, { emitMode: "timed", emitDuration: 2 });

        expect(effect.getSystem().totalEmitTimes).toBe(-1);
    });

    test("emit() behaves as before", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);
        const system = effect.getSystem();

        effect.emit();
        expect(system.totalEmitTimes).toBe(Infinity);
        effect.emit(3);
        expect(system.totalEmitTimes).toBe(3);
    });
});

describe("rebuild", () => {
    test("a running effect keeps running", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);
        effect.play();
        frame(particles);

        effect.setSize(10);

        expect(effect.getSystem().totalEmitTimes).toBe(Infinity);
    });

    test("an effect that is not running does not start", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);

        effect.setSize(10);
        expect(effect.getSystem().totalEmitTimes).toBe(-1);

        effect.play();
        effect.stop();
        effect.setSize(11);
        expect(effect.getSystem().totalEmitTimes).toBe(-1);
    });

    test("a group rebuild keeps each member's state", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.EXPLOSION);

        effect.setSize(2);
        members(effect).forEach(m => expect(m.getSystem().totalEmitTimes).toBe(-1));

        effect.setEmitMode("continuous");
        effect.play();
        effect.setSize(3);
        members(effect).forEach(m => expect(m.getSystem().totalEmitTimes).toBe(Infinity));
    });

    test("a timed effect keeps its position override across a rebuild", () => {
        const particles = makeParticles();
        const effect = particles.add(PARTICLES.FIRE);
        effect.play({ position: POS_A });
        effect.setSize(10);
        const created = trackCreations(effect);
        for (let i = 0; i < 3; i++) frame(particles);
        created.forEach(p => expect(p).toEqual(POS_A));
    });
});
