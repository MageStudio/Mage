import {
    getCameraShadowCenter,
    getShadowBasis,
    getShadowNormalBias,
    getShadowRadius,
    normalizeShadowArea,
    normalizeShadowMode,
    normalizeShadowSoftness,
    snapToShadowPixels,
} from "../sunShadow";

describe("sunShadow maths", () => {
    test("normalisers", () => {
        expect(normalizeShadowMode("camera")).toBe("camera");
        expect(normalizeShadowMode("nope")).toBe("none");
        expect(normalizeShadowArea(-1)).toBeUndefined();
        expect(normalizeShadowArea(12)).toBe(12);
        expect(normalizeShadowSoftness(3)).toBe(1);
        expect(getShadowRadius(0.5)).toBe(2);
        expect(getShadowNormalBias(40, 1024, 0.5)).toBe(40 / 1024);
    });

    test("S3 the overhead basis is fixed and orthonormal", () => {
        const { right, up, back } = getShadowBasis({ x: 0, y: 1, z: 0 });
        expect(back).toEqual({ x: 0, y: 1, z: 0 });
        expect(Math.hypot(right.x, right.y, right.z)).toBeCloseTo(1);
        expect(right.x * up.x + right.y * up.y + right.z * up.z).toBeCloseTo(0);
    });

    test("S3 snapping lands on whole pixels along every axis", () => {
        const basis = getShadowBasis({ x: 3, y: 5, z: 2 });
        const s = snapToShadowPixels({ x: 1.234, y: -4.2, z: 9.9 }, basis, 0.25);
        [basis.right, basis.up, basis.back].forEach(a => {
            const d = (s.x * a.x + s.y * a.y + s.z * a.z) / 0.25;
            expect(Math.abs(d - Math.round(d))).toBeLessThan(1e-9);
        });
    });

    test("S1 the camera centre is half an area ahead", () => {
        expect(getCameraShadowCenter({ x: 1, y: 2, z: 3 }, { x: 0, y: 0, z: -2 }, 40)).toEqual({
            x: 1,
            y: 2,
            z: -17,
        });
    });
});
