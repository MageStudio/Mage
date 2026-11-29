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
    repeat?: number;
}

export const tweenTo = (origin: any, target: any, options: TweenOptions = {}): Promise<any> =>
    new Promise(resolve => {
        const {
            time,
            easing = FUNCTIONS.Linear.None,
            loop = LOOPING.NONE,
            onUpdate = f => f,
            repeat = undefined,
        } = options;

        const tween = new between(origin, target)
            .time(time)
            .easing(easing)
            .on(EASING_EVENTS.UPDATE, onUpdate);

        const infinite = loop && !repeat;
        // TODO(ts): resolve() takes one argument, the extra `infinite` is ignored
        // @ts-expect-error: known type error, see the TODO above
        const onComplete = () => resolve(tween, infinite);

        liveTweens.add(tween);

        if (tweensPaused) {
            tween.pause();
        }

        if (loop) {
            tween.loop(loop, repeat);
        }

        if (infinite) {
            const timeToCompleteLoop = time * 2;
            setTimeout(onComplete, timeToCompleteLoop);
        } else {
            tween.on(EASING_EVENTS.COMPLETE, () => {
                liveTweens.delete(tween);
                onComplete();
            });
        }
    });
