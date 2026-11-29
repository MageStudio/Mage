// Ambient declarations for globals used by src/core.

// Set on window by lib/features (polyfilled requestAnimationFrame) and called as a bare global.
declare const requestNextFrame: (callback: FrameRequestCallback, element?: any) => number;
