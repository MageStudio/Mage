// Pure maths behind the Burst effect. Works on plain numbers and never imports three.
// A burst is a batch of pieces thrown out at one moment; its pieces are worked out from the
// burst's age, so the result does not depend on how the time is split into frames.

export interface BurstSettings {
    color: string;
    amount: number;
    force: number;
    fall: number;
    lifetime: number;
    size: number;
}

export interface BurstOrigin {
    x: number;
    y: number;
    z: number;
}

export interface LiveBurst {
    origin: BurstOrigin;
    color: string;
    count: number;
    // x, y, z of each piece's start speed, three numbers per piece
    velocities: Float32Array;
    fall: number;
    lifetime: number;
    size: number;
    age: number;
}

export interface PieceState {
    x: number;
    y: number;
    z: number;
    scale: number;
}

export type RandomFn = () => number;

export const BURST_DEFAULTS: BurstSettings = {
    color: "#ffd166",
    amount: 12,
    force: 6,
    fall: 16,
    lifetime: 0.5,
    size: 0.16,
};

type NumericKey = "amount" | "force" | "fall" | "lifetime" | "size";

export const BURST_LIMITS: Record<NumericKey, { min: number; max: number; whole?: boolean }> = {
    amount: { min: 1, max: 100, whole: true },
    force: { min: 0, max: 100 },
    fall: { min: 0, max: 100 },
    lifetime: { min: 0.1, max: 10 },
    size: { min: 0.01, max: 10 },
};

// Up to this many bursts of one effect are alive at once; the next one removes the oldest.
export const MAX_LIVE_BURSTS = 10;

// Share of the sphere of directions that points down: 0.3 of a 1.3 tall range, so about 77%
// of the pieces go upwards.
const DOWN_SHARE = 0.3;
// A piece's speed is between this share of the force and the whole force.
const MIN_SPEED_SHARE = 0.5;

export const clampBurstSetting = (key: NumericKey, value: unknown): number => {
    if (typeof value !== "number" || !Number.isFinite(value)) return BURST_DEFAULTS[key];

    const { min, max, whole } = BURST_LIMITS[key];
    const limited = Math.min(max, Math.max(min, value));

    return whole ? Math.min(max, Math.max(min, Math.round(limited))) : limited;
};

export const createBurst = (
    settings: BurstSettings,
    origin: BurstOrigin,
    random: RandomFn = Math.random,
): LiveBurst => {
    const { color, amount, force, fall, lifetime, size } = settings;
    const velocities = new Float32Array(amount * 3);

    for (let i = 0; i < amount; i++) {
        const angle = random() * Math.PI * 2;
        const y = random() * (1 + DOWN_SHARE) - DOWN_SHARE;
        const sideways = Math.sqrt(Math.max(0, 1 - y * y));
        const speed = force * (MIN_SPEED_SHARE + (1 - MIN_SPEED_SHARE) * random());

        velocities[i * 3] = Math.cos(angle) * sideways * speed;
        velocities[i * 3 + 1] = y * speed;
        velocities[i * 3 + 2] = Math.sin(angle) * sideways * speed;
    }

    return {
        origin: { x: origin.x, y: origin.y, z: origin.z },
        color,
        count: amount,
        velocities,
        fall,
        lifetime,
        size,
        age: 0,
    };
};

export const addBurst = (
    bursts: LiveBurst[],
    burst: LiveBurst,
    max: number = MAX_LIVE_BURSTS,
): LiveBurst[] => {
    bursts.push(burst);
    while (bursts.length > max) bursts.shift();
    return bursts;
};

// Ages every burst in place and drops the finished ones.
export const advanceBursts = (bursts: LiveBurst[], dt: number): LiveBurst[] => {
    const step = typeof dt === "number" && Number.isFinite(dt) && dt > 0 ? dt : 0;
    let kept = 0;

    for (let i = 0; i < bursts.length; i++) {
        const burst = bursts[i];
        burst.age += step;
        if (burst.age < burst.lifetime) bursts[kept++] = burst;
    }
    bursts.length = kept;

    return bursts;
};

export const countPieces = (bursts: LiveBurst[]): number =>
    bursts.reduce((sum, burst) => sum + burst.count, 0);

export const pieceAt = (burst: LiveBurst, index: number, out: PieceState): PieceState => {
    const { origin, velocities, age, fall, lifetime, size } = burst;
    const i = index * 3;

    out.x = origin.x + velocities[i] * age;
    out.y = origin.y + velocities[i + 1] * age - 0.5 * fall * age * age;
    out.z = origin.z + velocities[i + 2] * age;
    out.scale = size * Math.max(0, 1 - age / lifetime);

    return out;
};
