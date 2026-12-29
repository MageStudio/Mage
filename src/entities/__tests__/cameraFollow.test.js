import {
    FOLLOW_DEFAULTS,
    FOLLOW_LIMITS,
    advanceFollow,
    createFollowState,
    getFollowDistance,
    getFollowOffset,
    getFollowPose,
    normaliseFollow,
} from "../cameraFollow";

const FRAME = 1 / 60;
const LENS = { fov: 60, aspect: 16 / 9 };
const OFFSET = { x: 0, y: 3.45, z: 11.5 };
const at = (x = 0, y = 0, z = 0) => ({ x, y, z });
const settingsWith = (settings = {}) => normaliseFollow({ offset: OFFSET, ...settings });

// Runs `path(time)` for `seconds` and returns the state and the camera pose of every frame.
const run = (settings, path, seconds, fps = 60) => {
    const state = createFollowState(path(0));
    const frames = [];
    for (let i = 1; i <= Math.round(seconds * fps); i++) {
        const target = path(i / fps);
        advanceFollow(state, settings, target, 1 / fps);
        const pose = getFollowPose(state.focus, settings, LENS);
        frames.push({ target, focus: { ...state.focus }, side: state.side, ...pose });
    }
    return { state, frames };
};

describe("normaliseFollow", () => {
    test("fills in the documented defaults", () => {
        const expected = {
            target: null,
            offset: null,
            lookAtHeight: 0,
            speedSideways: 5,
            speedUpDown: 3,
            lookAhead: 2,
            keepWidth: 0,
            nearest: 11.5,
            farthest: 22,
        };
        expect(FOLLOW_DEFAULTS).toEqual(expected);
        expect(normaliseFollow({})).toEqual(expected);
    });

    test("raises values below the minimum to the minimum", () => {
        const low = {
            speedSideways: 0,
            speedUpDown: -1,
            lookAhead: -2,
            keepWidth: -3,
            nearest: 0,
            farthest: 0.5,
        };
        const minimums = {
            speedSideways: 0.1,
            speedUpDown: 0.1,
            lookAhead: 0,
            keepWidth: 0,
            nearest: 1,
            farthest: 1,
        };
        expect(FOLLOW_LIMITS).toEqual(minimums);
        expect(normaliseFollow(low)).toMatchObject(minimums);
    });

    test.each([NaN, Infinity, -Infinity, null, "fast"])("turns %p into the default", value => {
        const broken = Object.fromEntries(Object.keys(FOLLOW_DEFAULTS).map(k => [k, value]));
        expect(normaliseFollow(broken)).toEqual(FOLLOW_DEFAULTS);
    });

    test("an offset with a non-finite part becomes the default", () => {
        expect(normaliseFollow({ offset: { x: 0, y: NaN, z: 3 } }).offset).toBeNull();
    });

    test("copies target and offset, and allows a negative look-at height", () => {
        const input = { target: { uuid: "a", name: "A" }, offset: at(1, 2, 3), lookAtHeight: -1 };
        const result = normaliseFollow(input);
        expect(result).toMatchObject(input);
        expect(result.target).not.toBe(input.target);
        expect(result.offset).not.toBe(input.offset);
    });
});

describe("getFollowOffset", () => {
    test("is camera minus target", () => {
        expect(getFollowOffset(at(1, 5, 9), at(1, 2, 3))).toEqual(at(0, 3, 6));
    });

    test("is the reference offset when they are less than 1 unit apart", () => {
        expect(getFollowOffset(at(0.5, 0, 0), at())).toEqual(at(0, 3.45, 11.5));
        expect(getFollowOffset(at(1, 0, 0), at())).toEqual(at(1, 0, 0));
    });
});

describe("getFollowDistance", () => {
    const distance = Math.hypot(3.45, 11.5);

    test("is exactly the offset distance when keepWidth is 0", () => {
        const settings = settingsWith({ nearest: 50, farthest: 1 });
        expect(getFollowDistance(settings, LENS)).toBe(distance);
    });

    test("is the offset distance when that already shows the width", () => {
        expect(getFollowDistance(settingsWith({ keepWidth: 1 }), LENS)).toBe(distance);
    });

    test("is raised to nearest and capped at farthest", () => {
        const near = settingsWith({ keepWidth: 1, nearest: 15 });
        const far = settingsWith({ keepWidth: 1000 });
        expect(getFollowDistance(near, LENS)).toBe(15);
        expect(getFollowDistance(far, LENS)).toBe(22);
    });

    test("farthest wins when nearest is larger", () => {
        const settings = settingsWith({ keepWidth: 1, nearest: 30, farthest: 20 });
        expect(getFollowDistance(settings, LENS)).toBe(20);
    });

    test.each([0, NaN, undefined])("ignores an unusable aspect (%p)", aspect => {
        const settings = settingsWith({ keepWidth: 10 });
        expect(getFollowDistance(settings, { fov: 60, aspect })).toBe(distance);
    });
});

describe("getFollowPose", () => {
    test("without a look-at height sits at focus plus offset", () => {
        const { position, lookAt } = getFollowPose(at(1, 2, 3), settingsWith(), LENS);
        expect(lookAt).toEqual(at(1, 2, 3));
        expect(position.x).toBeCloseTo(1);
        expect(position.y).toBeCloseTo(5.45);
        expect(position.z).toBeCloseTo(14.5);
    });

    test("raises the look-at point and keeps the direction towards the offset", () => {
        const settings = settingsWith({ offset: at(0, 5, 4), lookAtHeight: 2 });
        const { position, lookAt } = getFollowPose(at(), settings, LENS);
        const scale = Math.hypot(5, 4) / 5;
        expect(lookAt).toEqual(at(0, 2, 0));
        expect(position.y).toBeCloseTo(2 + 3 * scale);
        expect(position.z).toBeCloseTo(4 * scale);
    });

    test("stays finite when the offset is the look-at point", () => {
        const settings = settingsWith({ offset: at(0, 2, 0), lookAtHeight: 2 });
        const { position, lookAt } = getFollowPose(at(), settings, LENS);
        const { x, y, z } = position;
        expect(Math.hypot(x - lookAt.x, y - lookAt.y, z - lookAt.z)).toBeCloseTo(2);
    });

    test("S3: at least 10 units are visible at 390x844 with a 60 degree camera", () => {
        const lens = { fov: 60, aspect: 390 / 844 };
        const settings = settingsWith({ keepWidth: 10, farthest: 40 });
        const { position: p, lookAt: l } = getFollowPose(at(4, 1, 0), settings, lens);
        const distance = Math.hypot(p.x - l.x, p.y - l.y, p.z - l.z);
        const width = 2 * distance * Math.tan(Math.PI / 6) * lens.aspect;
        expect(width).toBeGreaterThanOrEqual(10 - 1e-9);
        expect(width).toBeLessThan(10.01);
    });
});

describe("advanceFollow", () => {
    test("S1: tracks a runner closely and never steps back", () => {
        const { frames } = run(settingsWith(), t => at(5 * t), 3);
        let previous = 0;
        frames.forEach(({ target, focus, position }) => {
            expect(Math.abs(target.x - focus.x)).toBeLessThanOrEqual(2.5);
            expect(position.x).toBeGreaterThan(previous);
            previous = position.x;
        });
    });

    test("S2: turning round eases the focus to the other side", () => {
        const settings = settingsWith({ lookAhead: 2 });
        const { state } = run(settings, t => at(5 * t), 2);
        let x = 10;
        let framesToCross = 0;
        for (let i = 0; i < 120; i++) {
            x -= 5 * FRAME;
            const before = state.focus.x;
            advanceFollow(state, settings, at(x), FRAME);
            const gap = Math.abs(x + 2 * state.side - before);
            expect(Math.abs(state.focus.x - before)).toBeLessThanOrEqual(gap * 0.15);
            if (state.focus.x > x) framesToCross++;
        }
        expect(state.side).toBe(-1);
        expect(framesToCross).toBeGreaterThan(5);
        expect(state.focus.x).toBeLessThan(x);
    });

    test("S2: the side stays the same while the target stands still, noise included", () => {
        const settings = settingsWith();
        const { state } = run(settings, t => at(5 * t), 1);
        for (let i = 0; i < 300; i++) {
            advanceFollow(state, settings, at(5 + (i % 2 ? 0.02 : -0.02)), FRAME);
            expect(state.side).toBe(1);
        }
        expect(state.focus.x).toBeCloseTo(7, 1);
    });

    test("side is 0 until the target moves, and slow movement still counts", () => {
        const settings = settingsWith();
        const state = createFollowState(at());
        advanceFollow(state, settings, at(), FRAME);
        expect(state.side).toBe(0);
        for (let i = 1; i <= 10; i++) advanceFollow(state, settings, at(-0.01 * i), FRAME);
        expect(state.side).toBe(-1);
    });

    test.each([
        ["after the target moved", 0],
        ["before the target moves, as Level.render does", 1],
    ])("S4: ends at the same place at 30, 60 and 120 fps, following %s", (_name, late) => {
        const ends = [30, 60, 120].map(fps => {
            const path = t => at(5 * Math.max(0, t - late / fps));
            return run(settingsWith(), path, 1, fps).frames.pop().position;
        });
        ends.forEach(a =>
            ends.forEach(b => {
                expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThanOrEqual(0.1);
            }),
        );
    });

    test("uses speedSideways for x and z and speedUpDown for y", () => {
        const settings = settingsWith({ lookAhead: 0 });
        const state = createFollowState(at());
        advanceFollow(state, settings, at(1, 1, 1), 0.1);
        expect(state.focus.x).toBeCloseTo(1 - Math.exp(-0.5));
        expect(state.focus.y).toBeCloseTo(1 - Math.exp(-0.3));
        expect(state.focus.z).toBeCloseTo(1 - Math.exp(-0.5));
    });

    test("looks ahead along the camera's right, not world x", () => {
        // Camera on the +x side looking towards -x: its right is -z.
        const settings = settingsWith({ offset: at(10, 3, 0) });
        const { state } = run(settings, t => at(0, 0, -5 * t), 3);
        expect(state.side).toBe(1);
        expect(state.focus.x).toBeCloseTo(0);
        expect(state.focus.z).toBeLessThan(-15);
    });

    test("uses +x as right when the offset is straight up", () => {
        const { state } = run(settingsWith({ offset: at(0, 10, 0) }), t => at(5 * t), 3);
        expect(state.side).toBe(1);
        expect(state.focus.x).toBeGreaterThan(15);
    });

    test("does not advance with a dt of 0", () => {
        const state = createFollowState(at());
        advanceFollow(state, settingsWith(), at(3, 3, 3), 0);
        expect(state).toEqual(createFollowState(at()));
    });
});
