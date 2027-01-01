// Pure maths for the sun's shadow square (no three import).

export type Vec3 = { x: number; y: number; z: number };

export const SHADOW_FOLLOW = {
    NONE: "none",
    CAMERA: "camera",
    ENTITY: "entity",
} as const;

export type ShadowFollowMode = (typeof SHADOW_FOLLOW)[keyof typeof SHADOW_FOLLOW];

// Softness 1 blurs over this many shadow pixels (three's shadow radius).
const MAX_SHADOW_RADIUS = 4;

export const normalizeShadowMode = (mode: unknown): ShadowFollowMode =>
    mode === SHADOW_FOLLOW.CAMERA || mode === SHADOW_FOLLOW.ENTITY ? mode : SHADOW_FOLLOW.NONE;

// A non-finite or non-positive area is invalid: undefined.
export const normalizeShadowArea = (area: unknown): number | undefined =>
    typeof area === "number" && Number.isFinite(area) && area > 0 ? area : undefined;

// Clamped to 0..1; not a number is invalid: undefined.
export const normalizeShadowSoftness = (softness: unknown): number | undefined =>
    typeof softness === "number" && !Number.isNaN(softness)
        ? Math.min(1, Math.max(0, softness))
        : undefined;

export const getShadowRadius = (softness: number): number => softness * MAX_SHADOW_RADIUS;

// Pushes the shadow along the surface normal by one shadow pixel (widened by the blur) to stop
// stripes on lit surfaces. Kept in one place so it can be tuned.
export const getShadowNormalBias = (area: number, mapSize: number, radius: number): number =>
    (area / mapSize) * Math.max(1, radius);

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

const cross = (a: Vec3, b: Vec3): Vec3 => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
});

const normalize = (v: Vec3): Vec3 | null => {
    const length = Math.hypot(v.x, v.y, v.z);
    return length > 0 && Number.isFinite(length)
        ? { x: v.x / length, y: v.y / length, z: v.z / length }
        : null;
};

export type ShadowBasis = { right: Vec3; up: Vec3; back: Vec3 };

/**
 * Orientation of the shadow camera from the direction pointing at the sun. Depends only on that
 * direction, and a sun straight overhead has a fixed answer (no degenerate lookAt).
 */
export const getShadowBasis = (toSun: Vec3): ShadowBasis => {
    const back = normalize(toSun) ?? { x: 0, y: 1, z: 0 };
    const right = normalize(cross({ x: 0, y: 1, z: 0 }, back)) ?? { x: 1, y: 0, z: 0 };
    const up = cross(back, right);

    return { right, up, back };
};

// Snaps the centre to whole shadow pixels along the basis' own axes.
export const snapToShadowPixels = (center: Vec3, basis: ShadowBasis, pixel: number): Vec3 => {
    const snap = (axis: Vec3): number => Math.round(dot(center, axis) / pixel) * pixel;
    const r = snap(basis.right);
    const u = snap(basis.up);
    const b = snap(basis.back);
    const { right, up, back } = basis;

    return {
        x: right.x * r + up.x * u + back.x * b,
        y: right.y * r + up.y * u + back.y * b,
        z: right.z * r + up.z * u + back.z * b,
    };
};

// Half an area in front of the camera.
export const getCameraShadowCenter = (position: Vec3, forward: Vec3, area: number): Vec3 => {
    const f = normalize(forward) ?? { x: 0, y: 0, z: -1 };
    return {
        x: position.x + (f.x * area) / 2,
        y: position.y + (f.y * area) / 2,
        z: position.z + (f.z * area) / 2,
    };
};

export const isVec3 = (v: any): v is Vec3 =>
    !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

// Below this |y| of the ray direction a horizontal projection stretches without end.
const MIN_RAY_SLOPE = 0.2;

const along = (origin: Vec3, axis: Vec3, amount: number): Vec3 => ({
    x: origin.x + axis.x * amount,
    y: origin.y + axis.y * amount,
    z: origin.z + axis.z * amount,
});

/**
 * Corners of the covered square, in order around it. The square through `center` (facing the sun)
 * is slid along the sun's rays onto the horizontal plane through `center`. A sun too close to the
 * horizon (|y| of its direction under 0.2) has no usable ground footprint, so the square facing the
 * sun is returned as it is.
 */
export const getShadowOutlineCorners = (
    center: Vec3,
    basis: ShadowBasis,
    halfSize: number,
): Vec3[] => {
    const { right, up, back } = basis;
    const flat = Math.abs(back.y) < MIN_RAY_SLOPE;

    return [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ].map(([r, u]) => {
        const corner = along(along(center, right, r * halfSize), up, u * halfSize);
        // Rays run along back: corner + t * back reaches the plane y = center.y at t = -offset / back.y
        return flat ? corner : along(corner, back, (center.y - corner.y) / back.y);
    });
};

export type ShadowVolume = {
    // The shadow camera's position
    origin: Vec3;
    basis: ShadowBasis;
    halfSize: number;
    near: number;
    far: number;
};

/**
 * False only when the box (min, max) is entirely outside the covered volume: the square across
 * the sun's rays, between near and far in front of the shadow camera. The test runs on the box's
 * bounds in the shadow camera's axes, so a box that is outside only across a corner counts as inside.
 */
export const isBoxInShadowVolume = (min: Vec3, max: Vec3, volume: ShadowVolume): boolean => {
    const { origin, basis, halfSize, near, far } = volume;
    const axes = [
        { axis: basis.right, low: -halfSize, high: halfSize },
        { axis: basis.up, low: -halfSize, high: halfSize },
        // The camera looks along -back
        { axis: basis.back, low: -far, high: -near },
    ];

    return axes.every(({ axis, low, high }) => {
        let lo = Infinity;
        let hi = -Infinity;
        for (const x of [min.x, max.x]) {
            for (const y of [min.y, max.y]) {
                for (const z of [min.z, max.z]) {
                    const d = dot({ x: x - origin.x, y: y - origin.y, z: z - origin.z }, axis);
                    lo = Math.min(lo, d);
                    hi = Math.max(hi, d);
                }
            }
        }
        return hi >= low && lo <= high;
    });
};
