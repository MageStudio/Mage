// Ambient declarations for browser-specific and legacy globals used by the leaf modules.

declare const ActiveXObject: any;

interface Window {
    requestNextFrame?: (callback: FrameRequestCallback, element?: any) => any;
    webkitRequestAnimationFrame?: typeof requestAnimationFrame;
    mozRequestAnimationFrame?: typeof requestAnimationFrame;
    oRequestAnimationFrame?: typeof requestAnimationFrame;
    msRequestAnimationFrame?: typeof requestAnimationFrame;
    webkitAudioContext?: typeof AudioContext;
}

interface Navigator {
    webkitGetGamepads?: () => (Gamepad | null)[];
}

interface Performance {
    memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number; totalJSHeapSize?: number };
}
