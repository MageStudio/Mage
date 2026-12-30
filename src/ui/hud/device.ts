export type HudShowOn = "all" | "touch" | "no-touch";

export const SHOW_ON_VALUES: HudShowOn[] = ["all", "touch", "no-touch"];

// Read when asked, never at import: `matchMedia` is missing outside a browser.
export const isTouchDevice = (): boolean => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return false;
    }

    return Boolean(window.matchMedia("(pointer: coarse)")?.matches);
};

export const normalizeShowOn = (showOn?: unknown, name?: string): HudShowOn => {
    if (showOn === undefined || showOn === null) {
        return "all";
    }
    if (SHOW_ON_VALUES.includes(showOn as HudShowOn)) {
        return showOn as HudShowOn;
    }
    console.warn(`UI element "${name}" has unknown showOn "${String(showOn)}"; using "all"`);

    return "all";
};

export const isShownOn = (showOn: HudShowOn): boolean => {
    if (showOn === "touch") {
        return isTouchDevice();
    }
    if (showOn === "no-touch") {
        return !isTouchDevice();
    }

    return true;
};
