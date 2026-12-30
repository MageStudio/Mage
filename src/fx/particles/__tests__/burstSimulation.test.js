import {
    BURST_DEFAULTS,
    BURST_LIMITS,
    MAX_LIVE_BURSTS,
    clampBurstSetting,
    createBurst,
    addBurst,
    advanceBursts,
    countPieces,
    pieceAt,
} from "../burstSimulation";

const seeded =
    (seed = 1) =>
    () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };

const origin = { x: 1, y: 2, z: 3 };
const make = (extra = {}, rand = seeded()) =>
    createBurst({ ...BURST_DEFAULTS, ...extra }, origin, rand);

describe("clampBurstSetting", () => {
    test("keeps values inside their limits", () => {
        expect(clampBurstSetting("amount", 0)).toBe(1);
        expect(clampBurstSetting("amount", 1000)).toBe(100);
        expect(clampBurstSetting("amount", 7.6)).toBe(8);
        expect(clampBurstSetting("force", -4)).toBe(0);
        expect(clampBurstSetting("force", 500)).toBe(100);
        expect(clampBurstSetting("fall", 101)).toBe(100);
        expect(clampBurstSetting("lifetime", 0)).toBe(0.1);
        expect(clampBurstSetting("lifetime", 99)).toBe(10);
        expect(clampBurstSetting("size", 0)).toBe(0.01);
        expect(clampBurstSetting("size", 50)).toBe(10);
    });

    test("falls back to the default for anything that is not a finite number", () => {
        [undefined, null, "3", NaN, Infinity, {}].forEach(value => {
            Object.keys(BURST_LIMITS).forEach(key => {
                expect(clampBurstSetting(key, value)).toBe(BURST_DEFAULTS[key]);
            });
        });
    });

    test("has the documented defaults", () => {
        expect(BURST_DEFAULTS).toMatchObject({
            color: "#ffd166",
            amount: 12,
            force: 6,
            fall: 16,
            lifetime: 0.5,
            size: 0.16,
        });
    });
});

describe("createBurst", () => {
    test("has one piece per amount and starts at the origin at full size", () => {
        const burst = make({ amount: 30 });
        expect(burst.count).toBe(30);
        const out = { x: 0, y: 0, z: 0, scale: 0 };
        for (let i = 0; i < 30; i++) {
            pieceAt(burst, i, out);
            expect(out).toEqual({ x: 1, y: 2, z: 3, scale: BURST_DEFAULTS.size });
        }
    });

    test("pieces start in random directions, most of them upwards", () => {
        const burst = make({ amount: 100, force: 10 });
        let up = 0;
        const directions = new Set();
        for (let i = 0; i < 100; i++) {
            const vy = burst.velocities[i * 3 + 1];
            if (vy > 0) up++;
            directions.add(
                `${burst.velocities[i * 3].toFixed(2)}|${burst.velocities[i * 3 + 2].toFixed(2)}`,
            );
        }
        expect(up).toBeGreaterThan(60);
        expect(up).toBeLessThan(100);
        expect(directions.size).toBeGreaterThan(80);
    });

    test("force 0 leaves the pieces where they start (they only fall)", () => {
        const burst = make({ force: 0, fall: 0, lifetime: 1 });
        advanceBursts([burst], 0.5);
        const out = { x: 0, y: 0, z: 0, scale: 0 };
        pieceAt(burst, 0, out);
        expect(out).toMatchObject({ x: 1, y: 2, z: 3 });
    });

    test("uses the injected random function", () => {
        const a = make({}, seeded(7));
        const b = make({}, seeded(7));
        const c = make({}, seeded(8));
        expect(Array.from(a.velocities)).toEqual(Array.from(b.velocities));
        expect(Array.from(a.velocities)).not.toEqual(Array.from(c.velocities));
    });

    test("keeps its own copy of the origin", () => {
        const o = { x: 0, y: 0, z: 0 };
        const burst = createBurst(BURST_DEFAULTS, o, seeded());
        o.x = 99;
        const out = { x: 0, y: 0, z: 0, scale: 0 };
        pieceAt(burst, 0, out);
        expect(out.x).toBe(0);
    });
});

describe("advanceBursts", () => {
    test("pieces fall with the fall value", () => {
        const burst = make({ force: 0, fall: 20, lifetime: 1, amount: 1 });
        advanceBursts([burst], 0.5);
        const out = { x: 0, y: 0, z: 0, scale: 0 };
        pieceAt(burst, 0, out);
        expect(out.y).toBeCloseTo(2 - 0.5 * 20 * 0.25);
    });

    test("pieces shrink steadily to nothing and are gone after the lifetime", () => {
        const burst = make({ lifetime: 1, size: 1, amount: 1 });
        const bursts = [burst];
        const out = { x: 0, y: 0, z: 0, scale: 0 };
        advanceBursts(bursts, 0.25);
        pieceAt(burst, 0, out);
        expect(out.scale).toBeCloseTo(0.75);
        advanceBursts(bursts, 0.25);
        pieceAt(burst, 0, out);
        expect(out.scale).toBeCloseTo(0.5);
        advanceBursts(bursts, 0.499);
        expect(bursts).toHaveLength(1);
        advanceBursts(bursts, 0.01);
        expect(bursts).toHaveLength(0);
    });

    test("bad time steps do not move anything", () => {
        const burst = make();
        const bursts = [burst];
        [NaN, -1, undefined, Infinity].forEach(dt => advanceBursts(bursts, dt));
        expect(burst.age).toBe(0);
        expect(bursts).toHaveLength(1);
    });
});

describe("addBurst", () => {
    test("keeps up to the maximum and removes the oldest for the next one", () => {
        const bursts = [];
        const all = [];
        for (let i = 0; i < MAX_LIVE_BURSTS + 1; i++) {
            const b = make();
            all.push(b);
            addBurst(bursts, b);
        }
        expect(MAX_LIVE_BURSTS).toBe(10);
        expect(bursts).toHaveLength(10);
        expect(bursts).not.toContain(all[0]);
        expect(bursts[9]).toBe(all[10]);
    });

    test("three adds in the same frame all show in full", () => {
        const bursts = [];
        for (let i = 0; i < 3; i++) addBurst(bursts, make({ amount: 12 }));
        expect(countPieces(bursts)).toBe(36);
    });
});
