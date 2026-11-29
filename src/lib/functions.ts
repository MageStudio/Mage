export const debounce = (
    func: (...args: any[]) => any,
    wait?: number,
    immediate?: boolean,
    context: any = this,
) => {
    let timeout: ReturnType<typeof setTimeout> | null | undefined;
    return function () {
        // eslint-disable-next-line prefer-rest-params
        const args = arguments;
        const later = function () {
            timeout = null;
            if (!immediate) func.apply(context, args);
        };
        const callNow = immediate && !timeout;
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
        if (callNow) func.apply(context, args);
    };
};

export const NOOP = <T>(f: T): T => f;
