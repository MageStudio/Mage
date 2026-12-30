import between from "between.js";

export const LOOPING = {
    BOUNCE: "bounce",
    REPEAT: "repeat",
    NONE: false,
};

export const EASING_EVENTS = {
    UPDATE: "update",
    COMPLETE: "complete",
};

export const FUNCTIONS = {
    ...between.Easing,
};

// between.js ships typings that do not match its default export, so tweens are `any`.
const liveTweens = new Set<any>();
let tweensPaused = false;

export const pauseAllTweens = () => {
    tweensPaused = true;
    liveTweens.forEach(tween => tween.pause());
};

export const resumeAllTweens = () => {
    tweensPaused = false;
    liveTweens.forEach(tween => tween.play());
};

export const clearAllTweens = () => {
    liveTweens.clear();
    tweensPaused = false;
};

export interface TweenOptions {
    time?: number;
    easing?: (k: number) => number;
    loop?: string | false;
    onUpdate?: (...args: any[]) => any;
    onComplete?: () => void;
    repeat?: number;
}

export interface TweenHandle {
    promise: Promise<any>;
    stop: () => void;
}

// between.js emits NaN for a duration of 0 and never finishes for NaN or negative ones,
// so anything that is not a positive finite number becomes a 1 ms tween.
const MIN_TIME = 1;
const sanitizeTime = (time: unknown): number =>
    typeof time === "number" && Number.isFinite(time) && time > 0 ? time : MIN_TIME;

export const startTween = (origin: any, target: any, options: TweenOptions = {}): TweenHandle => {
    const {
        easing = FUNCTIONS.Linear.None,
        loop = LOOPING.NONE,
        onUpdate = f => f,
        onComplete,
        repeat = undefined,
    } = options;
    const time = sanitizeTime(options.time);

    let finished = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let resolvePromise: (value?: any) => void = () => {};

    const tween = new between(origin, target)
        .time(time)
        .easing(easing)
        .on(EASING_EVENTS.UPDATE, onUpdate);

    const promise = new Promise<any>(resolve => {
        resolvePromise = () => resolve(tween);
    });

    const infinite = loop && !repeat;

    liveTweens.add(tween);

    if (tweensPaused) {
        tween.pause();
    }

    if (loop) {
        tween.loop(loop, repeat);
    }

    const stop = () => {
        if (finished) return;
        finished = true;
        liveTweens.delete(tween);
        clearTimeout(timeoutId);
        tween.pause();
        resolvePromise();
    };

    if (infinite) {
        // Looping forever never "completes": it only resolves the promise, as before.
        timeoutId = setTimeout(() => {
            if (!finished) resolvePromise();
        }, time * 2);
    } else {
        tween.on(EASING_EVENTS.COMPLETE, () => {
            if (finished) return;
            finished = true;
            liveTweens.delete(tween);
            resolvePromise();
            if (onComplete) onComplete();
        });
    }

    return { promise, stop };
};

export const tweenTo = (origin: any, target: any, options: TweenOptions = {}): Promise<any> =>
    startTween(origin, target, options).promise;
