// Three-free maths of the camera shake. Time only comes from the dt the caller passes in.

export interface ShakeState {
    strength: number;
    seconds: number;
    elapsed: number;
}

export interface ShakeOffset {
    right: number;
    up: number;
}

const HALF_SQRT2 = Math.SQRT1_2;

export const isValidShake = (strength: unknown, seconds: unknown): boolean =>
    typeof strength === "number" &&
    typeof seconds === "number" &&
    Number.isFinite(strength) &&
    Number.isFinite(seconds) &&
    strength > 0 &&
    seconds > 0;

export const createShake = (strength: number, seconds: number): ShakeState => ({
    strength,
    seconds,
    elapsed: 0,
});

export const isShakeDone = (shake: ShakeState): boolean => shake.elapsed >= shake.seconds;

// Strength still left at the current time, shrinking to 0 as the shake ends.
export const getShakeRemaining = (shake: ShakeState | null): number => {
    if (!shake || isShakeDone(shake)) return 0;
    const left = 1 - shake.elapsed / shake.seconds;
    return shake.strength * left * left;
};

/**
 * Displacement along the camera's right and up axes at the shake's current time. Each axis is a
 * sum of two sines in [-1, 1], scaled by 1/sqrt(2), so the whole displacement is never longer
 * than the remaining strength.
 */
export const getShakeOffset = (shake: ShakeState): ShakeOffset => {
    const amplitude = getShakeRemaining(shake);
    if (amplitude === 0) return { right: 0, up: 0 };

    const t = shake.elapsed;
    const right = 0.5 * Math.sin(t * 61 + 1.3) + 0.5 * Math.sin(t * 97 + 0.4);
    const up = 0.5 * Math.sin(t * 71 + 2.1) + 0.5 * Math.sin(t * 113 + 0.9);

    return {
        right: amplitude * HALF_SQRT2 * right,
        up: amplitude * HALF_SQRT2 * up,
    };
};
