// Pure maths behind the camera follow. Works on plain { x, y, z } values and never imports three.

export interface FollowVector {
    x: number;
    y: number;
    z: number;
}

export interface FollowTarget {
    uuid: string;
    name?: string;
}

export interface FollowSettings {
    target: FollowTarget | null;
    // camera position relative to the target; null means "wherever the camera is now"
    offset: FollowVector | null;
    lookAtHeight: number;
    speedSideways: number;
    speedUpDown: number;
    lookAhead: number;
    // width in units to keep visible at the look-at point; 0 turns it off
    keepWidth: number;
    nearest: number;
    farthest: number;
}

export interface FollowLens {
    // vertical field of view, in degrees
    fov: number;
    aspect: number;
}

export interface FollowPose {
    position: FollowVector;
    lookAt: FollowVector;
}

export interface FollowState {
    // eased point the camera is following
    focus: FollowVector;
    // sideways direction the target last moved in: 1 right, -1 left, 0 not moved yet
    side: number;
    // point the travel in a new direction is measured from
    anchor: FollowVector;
}

export const FOLLOW_DEFAULTS: FollowSettings = {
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

// Smallest accepted value of each setting that has one.
export const FOLLOW_LIMITS = {
    speedSideways: 0.1,
    speedUpDown: 0.1,
    lookAhead: 0,
    keepWidth: 0,
    nearest: 1,
    farthest: 1,
};

const DEFAULT_OFFSET: FollowVector = { x: 0, y: 3.45, z: 11.5 };
const MIN_OFFSET_DISTANCE = 1;
// Travel needed before the look-ahead changes side, so physics noise doesn't flip it.
const SIDE_TRAVEL = 0.05;
const EPSILON = 1e-6;

const copy = ({ x, y, z }: FollowVector): FollowVector => ({ x, y, z });
const lengthOf = ({ x, y, z }: FollowVector): number => Math.hypot(x, y, z);

const normaliseTarget = (target: any): FollowTarget | null =>
    target && typeof target.uuid === "string" && target.uuid
        ? { uuid: target.uuid, name: target.name }
        : null;

const normaliseOffset = (offset: any): FollowVector | null =>
    offset && [offset.x, offset.y, offset.z].every(Number.isFinite) ? copy(offset) : null;

export const normaliseFollow = (settings: Partial<FollowSettings> = {}): FollowSettings => {
    const number = (key: "lookAtHeight" | keyof typeof FOLLOW_LIMITS): number => {
        const value = Number.isFinite(settings[key]) ? settings[key] : FOLLOW_DEFAULTS[key];
        return key === "lookAtHeight" ? value : Math.max(FOLLOW_LIMITS[key], value);
    };

    return {
        target: normaliseTarget(settings.target),
        offset: normaliseOffset(settings.offset),
        lookAtHeight: number("lookAtHeight"),
        speedSideways: number("speedSideways"),
        speedUpDown: number("speedUpDown"),
        lookAhead: number("lookAhead"),
        keepWidth: number("keepWidth"),
        nearest: number("nearest"),
        farthest: number("farthest"),
    };
};

/**
 * Offset that keeps the camera where it is relative to the target, or the default one when the two
 * are too close together to give a usable direction.
 */
export const getFollowOffset = (
    cameraPosition: FollowVector,
    targetPosition: FollowVector,
): FollowVector => {
    const offset = {
        x: cameraPosition.x - targetPosition.x,
        y: cameraPosition.y - targetPosition.y,
        z: cameraPosition.z - targetPosition.z,
    };

    return lengthOf(offset) < MIN_OFFSET_DISTANCE ? copy(DEFAULT_OFFSET) : offset;
};

export const getFollowDistance = (
    { offset, keepWidth, nearest, farthest }: FollowSettings,
    { fov, aspect }: FollowLens,
): number => {
    const offsetDistance = lengthOf(offset ?? DEFAULT_OFFSET);
    const widthPerUnit = 2 * Math.tan((fov * Math.PI) / 360) * aspect;

    if (keepWidth <= 0 || !(widthPerUnit > 0)) return offsetDistance;

    return Math.min(farthest, Math.max(nearest, offsetDistance, keepWidth / widthPerUnit));
};

export const getFollowPose = (
    focus: FollowVector,
    settings: FollowSettings,
    lens: FollowLens,
): FollowPose => {
    const { lookAtHeight } = settings;
    const offset = settings.offset ?? DEFAULT_OFFSET;
    const lookAt = { x: focus.x, y: focus.y + lookAtHeight, z: focus.z };

    let arm = { x: offset.x, y: offset.y - lookAtHeight, z: offset.z };
    // The camera sits on the look-at point: there is no direction to scale, so use the default.
    if (lengthOf(arm) < EPSILON) arm = DEFAULT_OFFSET;
    const scale = getFollowDistance(settings, lens) / lengthOf(arm);

    return {
        position: {
            x: lookAt.x + arm.x * scale,
            y: lookAt.y + arm.y * scale,
            z: lookAt.z + arm.z * scale,
        },
        lookAt,
    };
};

export const createFollowState = (targetPosition: FollowVector): FollowState => ({
    focus: copy(targetPosition),
    side: 0,
    anchor: copy(targetPosition),
});

// Horizontal right of a camera that looks from the offset towards the target.
const getRight = (offset: FollowVector | null): { x: number; z: number } => {
    const { x, z } = offset ?? DEFAULT_OFFSET;
    const length = Math.hypot(x, z);

    return length < EPSILON ? { x: 1, z: 0 } : { x: z / length, z: -x / length };
};

/**
 * Moves the state towards the target by `dt` seconds. The easing is exponential, so the result
 * doesn't depend on the frame rate.
 */
export const advanceFollow = (
    state: FollowState,
    settings: FollowSettings,
    targetPosition: FollowVector,
    dt: number,
): void => {
    if (!(dt > 0)) return;

    const { focus, anchor } = state;
    const right = getRight(settings.offset);
    const travel =
        (targetPosition.x - anchor.x) * right.x + (targetPosition.z - anchor.z) * right.z;

    if (Math.abs(travel) > SIDE_TRAVEL) state.side = Math.sign(travel);
    // Moving further in the current direction drags the anchor along.
    if (travel * state.side > 0) state.anchor = copy(targetPosition);

    const ahead = settings.lookAhead * state.side;
    const sideways = 1 - Math.exp(-settings.speedSideways * dt);
    const upDown = 1 - Math.exp(-settings.speedUpDown * dt);

    focus.x += (targetPosition.x + right.x * ahead - focus.x) * sideways;
    focus.y += (targetPosition.y - focus.y) * upDown;
    focus.z += (targetPosition.z + right.z * ahead - focus.z) * sideways;
};
