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
jest.mock("../../../core/Scene", () => {
    const children = new Set();
    const scene = {
        add: jest.fn(o => children.add(o)),
        remove: jest.fn(o => children.delete(o)),
    };
    return {
        __children: children,
        add: jest.fn(),
        remove: jest.fn(),
        getScene: jest.fn(() => scene),
    };
});

import { Object3D } from "three";
import Scene from "../../../core/Scene";
import { isLoadingScreenVisible } from "../../../ui/index";
import { Particles, PARTICLES } from "../Particles";
import Burst from "../Burst";
import { ENTITY_TYPES } from "../../../entities/constants";

const POS = { x: 5, y: 6, z: 7 };

const makeParticles = () => {
    const particles = new Particles();
    particles.proton = { update: jest.fn(), destroy: jest.fn() };
    return particles;
};

const meshOf = burst => burst.mesh;
const matrixOf = (burst, i) => {
    const e = burst.mesh.instanceMatrix.array;
    return { x: e[i * 16 + 12], y: e[i * 16 + 13], z: e[i * 16 + 14], scale: e[i * 16] };
};

beforeEach(() => {
    Scene.__children.clear();
    isLoadingScreenVisible.mockReturnValue(false);
});

describe("Burst setup", () => {
    test("is registered as the burst preset with its subtype and defaults", () => {
        const particles = makeParticles();
        const burst = particles.add("burst");

        expect(PARTICLES.BURST).toBe("burst");
        expect(burst).toBeInstanceOf(Burst);
        expect(burst.getEntitySubtype()).toBe(ENTITY_TYPES.PARTICLE.SUBTYPES.BURST);
        expect(burst.getPreset()).toBe("burst");
        expect(burst.getParticleConfig()).toEqual({
            color: "#ffd166",
            amount: 12,
            force: 6,
            fall: 16,
            lifetime: 0.5,
            size: 0.16,
            autoEmit: false,
        });
        expect(burst.getEmitMode()).toBe("burst");
        expect(burst.isProtonEmitter()).toBe(false);
    });

    test("limits settings and falls back to defaults for non-numbers", () => {
        const burst = new Burst({ amount: 500, force: -1, fall: "x", lifetime: 0, size: 99 });
        expect(burst.getAmount()).toBe(100);
        expect(burst.getForce()).toBe(0);
        expect(burst.getFall()).toBe(16);
        expect(burst.getLifetime()).toBe(0.1);
        expect(burst.getSize()).toBe(10);
        burst.setAmount(2.4);
        expect(burst.getAmount()).toBe(2);
        burst.setForce(null);
        expect(burst.getForce()).toBe(6);
    });

    test("toJSON has the preset and the seven config keys, and loads back to the same effect", () => {
        const burst = new Burst({ color: "#00ff00", amount: 20, force: 9, autoEmit: true });
        burst.play();
        const json = burst.toJSON(true);

        expect(json.preset).toBe("burst");
        expect(Object.keys(json.options).sort()).toEqual(
            ["amount", "autoEmit", "color", "fall", "force", "lifetime", "size"].sort(),
        );
        expect(JSON.stringify(json)).not.toMatch(/InstancedMesh/);

        const loaded = makeParticles().add(json.preset, json.options);
        expect(loaded.getParticleConfig()).toEqual(burst.getParticleConfig());
    });

    test("S4: every setting has a setter and a getter", () => {
        const burst = new Burst();
        burst.setColor("#123456");
        burst.setForce(10);
        burst.setFall(3);
        burst.setLifetime(2);
        burst.setSize(0.5);
        burst.setAutoEmit(true);
        expect([
            burst.getColor(),
            burst.getForce(),
            burst.getFall(),
            burst.getLifetime(),
            burst.getSize(),
            burst.getAutoEmit(),
        ]).toEqual(["#123456", 10, 3, 2, 0.5, true]);
    });
});

describe("playing", () => {
    test("S1: play() and emit() each show one burst of amount pieces at the world position", () => {
        const burst = new Burst({ amount: 7 });
        burst.setPosition({ x: 1, y: 2, z: 3 });

        burst.play();
        expect(meshOf(burst).count).toBe(7);
        expect(matrixOf(burst, 0)).toMatchObject({ x: 1, y: 2, z: 3 });

        expect(burst.emit()).toBe(burst);
        expect(meshOf(burst).count).toBe(14);
    });

    test("S2: play({ position }) shows it there without moving the effect; moving it later leaves live pieces", () => {
        const burst = new Burst();
        burst.play({ position: POS });

        expect(matrixOf(burst, 0)).toMatchObject(POS);
        expect(burst.getPosition()).toMatchObject({ x: 0, y: 0, z: 0 });

        burst.setPosition({ x: 50, y: 50, z: 50 });
        burst.step(0);
        expect(matrixOf(burst, 0)).toMatchObject(POS);
    });

    test("uses the world position when the effect has a parent", () => {
        const burst = new Burst();
        const parent = new Object3D();
        parent.position.set(10, 0, 0);
        parent.add(burst.getBody());
        parent.updateMatrixWorld(true);

        burst.play();
        expect(matrixOf(burst, 0).x).toBe(10);
    });

    test("an unusable position plays at the placed position", () => {
        const burst = new Burst();
        burst.setPosition({ x: 1, y: 1, z: 1 });
        burst.play({ position: { x: 1, y: NaN, z: 1 } });
        expect(matrixOf(burst, 0)).toMatchObject({ x: 1, y: 1, z: 1 });
    });

    test("S3: three plays in the same frame give three full bursts", () => {
        const burst = new Burst({ amount: 12 });
        burst.play();
        burst.play();
        burst.play();
        expect(meshOf(burst).count).toBe(36);
    });

    test("S3: three plays within 0.3 s give three full bursts", () => {
        const burst = new Burst({ amount: 12, lifetime: 0.5 });
        burst.play();
        burst.step(0.15);
        burst.play();
        burst.step(0.15);
        burst.play();
        expect(burst.getLivePieces()).toBe(36);
    });

    test("S3: up to 10 live at once; the 11th removes the oldest", () => {
        const burst = new Burst({ amount: 3 });
        for (let i = 0; i < 10; i++) burst.play({ position: { x: i, y: 0, z: 0 } });
        expect(meshOf(burst).count).toBe(30);
        burst.play({ position: { x: 100, y: 0, z: 0 } });
        expect(meshOf(burst).count).toBe(30);
        expect(matrixOf(burst, 0).x).toBe(1);
        expect(matrixOf(burst, 29).x).toBe(100);
    });

    test("S4: changing Amount, Force and Colour changes the next burst", () => {
        const burst = new Burst({ amount: 4, force: 0, fall: 0 });
        burst.play();
        burst.setAmount(9);
        burst.setForce(50);
        burst.setColor("#ff0000");
        burst.play();
        burst.step(0.1);

        expect(burst.mesh.instanceMatrix.count).toBe(90);
        expect(burst.getLivePieces()).toBe(13);
        const c = burst.mesh.instanceColor.array;
        // the first burst keeps the default yellow, the next one is red
        expect(c[0]).toBeCloseTo(1);
        expect(c[1]).toBeCloseTo(0.82, 1);
        expect(c[2]).toBeCloseTo(0.4, 1);
        expect([c[12], c[13], c[14]]).toEqual([1, 0, 0]);
    });
});

describe("drawing", () => {
    test("one InstancedMesh with one material draws everything and sits in the scene", () => {
        const burst = new Burst({ amount: 100 });
        for (let i = 0; i < 10; i++) burst.play();

        const scene = Scene.getScene();
        expect(scene.add).toHaveBeenCalledWith(burst.mesh);
        expect(Scene.__children.size).toBe(1);
        expect(burst.mesh.isInstancedMesh).toBe(true);
        expect(burst.mesh.count).toBe(1000);
        expect(burst.mesh.instanceMatrix.count).toBe(1000);
        expect(Array.isArray(burst.mesh.material)).toBe(false);
        expect(burst.mesh.frustumCulled).toBe(false);
        expect(burst.mesh.parent).toBeNull();
        expect(burst.mesh.raycast()).toBeUndefined();
    });

    test("with no live pieces nothing is drawn", () => {
        const burst = new Burst();
        expect(burst.mesh.visible).toBe(false);
        expect(burst.mesh.count).toBe(0);

        burst.play();
        expect(burst.mesh.visible).toBe(true);
        burst.step(10);
        expect(burst.mesh.visible).toBe(false);
        expect(burst.mesh.count).toBe(0);
    });

    test("pieces shrink to nothing and are gone after the lifetime", () => {
        const burst = new Burst({ lifetime: 1, size: 1, amount: 1 });
        burst.play();
        burst.step(0.5);
        expect(matrixOf(burst, 0).scale).toBeCloseTo(0.5);
        burst.step(0.6);
        expect(burst.getLivePieces()).toBe(0);
    });

    test("changing Amount recreates the mesh with room for ten bursts", () => {
        const burst = new Burst({ amount: 5 });
        const old = burst.mesh;
        burst.setAmount(8);

        expect(burst.mesh).not.toBe(old);
        expect(burst.mesh.instanceMatrix.count).toBe(80);
        expect(Scene.__children.has(old)).toBe(false);
        expect(Scene.__children.has(burst.mesh)).toBe(true);
    });
});

describe("stepping", () => {
    test("pieces move only through Particles.update, once per frame, not through update()", () => {
        const particles = makeParticles();
        const burst = particles.add("burst", { lifetime: 1, size: 1, amount: 1 });
        burst.play();

        burst.update(0.5);
        burst.update(0.5);
        expect(burst.getLivePieces()).toBe(1);
        expect(matrixOf(burst, 0).scale).toBe(1);

        particles.update(0.5);
        expect(matrixOf(burst, 0).scale).toBeCloseTo(0.5);
    });

    test("pieces freeze while the game is paused (Particles.update is not called)", () => {
        const particles = makeParticles();
        const burst = particles.add("burst", { lifetime: 1, size: 1, amount: 1 });
        burst.play();
        particles.update(0.25);
        const before = matrixOf(burst, 0);
        burst.update(5);
        expect(matrixOf(burst, 0)).toEqual(before);
    });

    test("the effect is never removed for being finished, and stop() lets pieces finish", () => {
        const particles = makeParticles();
        const burst = particles.add("burst", { lifetime: 1 });
        burst.play();
        burst.stop();
        expect(burst.getLivePieces()).toBe(12);
        particles.update(5);
        particles.update(5);
        expect(particles.emitters.size).toBe(1);
        expect(burst.getLivePieces()).toBe(0);
    });
});

describe("auto emit", () => {
    test("plays one burst on the first step, at the position set after construction", () => {
        const particles = makeParticles();
        const burst = particles.add("burst", { autoEmit: true });
        burst.setPosition({ x: 4, y: 5, z: 6 });
        expect(burst.getLivePieces()).toBe(0);

        particles.update(0);
        expect(burst.getLivePieces()).toBe(12);
        expect(matrixOf(burst, 0)).toMatchObject({ x: 4, y: 5, z: 6 });
        particles.update(0.01);
        expect(burst.getLivePieces()).toBe(12);
    });

    test("waits while the loading screen is visible", () => {
        const particles = makeParticles();
        const burst = particles.add("burst", { autoEmit: true });
        isLoadingScreenVisible.mockReturnValue(true);
        particles.update(0.1);
        particles.update(0.1);
        expect(burst.getLivePieces()).toBe(0);

        isLoadingScreenVisible.mockReturnValue(false);
        particles.update(0.1);
        expect(burst.getLivePieces()).toBe(12);
    });

    test("does nothing when Auto Emit is off", () => {
        const particles = makeParticles();
        const burst = particles.add("burst");
        particles.update(0.1);
        expect(burst.getLivePieces()).toBe(0);
    });
});

describe("dispose", () => {
    test("removes the pieces from the scene and frees geometry and material", () => {
        const particles = makeParticles();
        const burst = particles.add("burst");
        burst.play();
        const { geometry, material, mesh } = burst;
        const geometryDispose = jest.spyOn(geometry, "dispose");
        const materialDispose = jest.spyOn(material, "dispose");

        burst.dispose();

        expect(Scene.__children.has(mesh)).toBe(false);
        expect(geometryDispose).toHaveBeenCalledTimes(1);
        expect(materialDispose).toHaveBeenCalledTimes(1);
        expect(burst.mesh).toBeNull();
    });

    test("playing, stepping and changing settings afterwards do nothing and do not throw", () => {
        const burst = new Burst();
        burst.dispose();

        expect(() => {
            burst.play({ position: POS });
            burst.emit();
            burst.step(0.1);
            burst.setAmount(30);
            burst.dispose();
        }).not.toThrow();
        expect(burst.getLivePieces()).toBe(0);
        expect(Scene.__children.size).toBe(0);
    });

    test("is removed from Particles by its key even after the uuid changed", () => {
        const particles = makeParticles();
        const burst = particles.add("burst");
        const key = [...particles.emitters.keys()][0];
        burst.setUuid("changed");
        expect(burst.uuid()).toBe("changed");

        burst.dispose();

        expect(particles.emitters.has(key)).toBe(false);
        expect(particles.emitters.size).toBe(0);
    });

    test("Particles.dispose frees every burst", () => {
        const particles = makeParticles();
        const a = particles.add("burst");
        const b = particles.add("burst");
        particles.dispose();

        expect(a.mesh).toBeNull();
        expect(b.mesh).toBeNull();
        expect(Scene.__children.size).toBe(0);
        expect(() => a.play()).not.toThrow();
    });
});
