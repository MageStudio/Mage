// mage.analytics: creator events (`track`) and the automatic level events.
//
// The engine doesn't know where events go. The page running the game registers a receiver
// with `setReceiver`. With none registered nothing is sent or logged; up to the first
// MAX_HELD events are held and delivered, in order, when one registers.
//
// GameRunner calls the `_level*` hooks below; this module never imports GameRunner.

export type AnalyticsValue = number | string | boolean;
export type AnalyticsProperties = Record<string, AnalyticsValue>;

export interface AnalyticsEvent {
    name: string;
    properties: AnalyticsProperties;
    // Milliseconds since the epoch, when the event was sent.
    time: number;
    // Route path of the level the event happened in, such as "/" or "/Cave".
    path: string;
}

export type AnalyticsReceiver = (event: AnalyticsEvent) => void;

interface HeldEvent {
    event: AnalyticsEvent;
    dropped: boolean;
}

export const MAX_NAME_LENGTH = 50;
export const MAX_TEXT_LENGTH = 100;
export const MAX_PROPERTIES = 10;
export const MAX_HELD = 100;
const RESERVED_PREFIX = "mage.";

export const LEVEL_STARTED = "mage.level_started";
export const LEVEL_RESTARTED = "mage.level_restarted";
export const LEVEL_LEFT = "mage.level_left";

export class Analytics {
    declare receiver: AnalyticsReceiver | null;
    declare held: HeldEvent[];
    declare warned: boolean;
    declare path: string;
    declare previousPath: string | null;
    // Play clock of the current level: time counted so far, and when it last started running.
    declare levelActive: boolean;
    declare paused: boolean;
    declare hidden: boolean;
    declare playedMs: number;
    declare runningSince: number | null;

    constructor() {
        this.receiver = null;
        this.held = [];
        this.warned = false;
        this.path = "/";
        this.previousPath = null;
        this.levelActive = false;
        this.paused = false;
        this.hidden = false;
        this.playedMs = 0;
        this.runningSince = null;

        if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
            this.hidden = document.visibilityState === "hidden";
            document.addEventListener("visibilitychange", () => {
                this._setHidden(document.visibilityState === "hidden");
            });
        }
    }

    setReceiver = (receiver: AnalyticsReceiver | null): void => {
        this.receiver = typeof receiver === "function" ? receiver : null;

        if (!this.receiver || !this.held.length) {
            return;
        }

        const held = this.held;
        this.held = [];
        held.forEach(({ event, dropped }) => this.deliver(event, dropped));
    };

    track = (name?: unknown, properties?: unknown): void => {
        try {
            if (
                typeof name !== "string" ||
                !name.trim() ||
                name.length > MAX_NAME_LENGTH ||
                name.startsWith(RESERVED_PREFIX)
            ) {
                return;
            }

            this.emit(name, properties);
        } catch {
            // track never throws.
        }
    };

    private emit(name: string, properties: unknown): void {
        const { values, dropped } = Analytics.clean(properties);
        const event: AnalyticsEvent = {
            name,
            properties: values,
            time: Date.now(),
            path: this.path,
        };

        if (this.receiver) {
            this.deliver(event, dropped);
        } else if (this.held.length < MAX_HELD) {
            this.held.push({ event, dropped });
        }
    }

    private deliver(event: AnalyticsEvent, dropped: boolean): void {
        if (dropped && !this.warned) {
            this.warned = true;
            console.warn(
                "mage.analytics: some property values were dropped. Only numbers, text and true/false are kept.",
            );
        }

        try {
            this.receiver?.(event);
        } catch {
            // A receiver that throws must not break the game.
        }
    }

    private static clean(properties: unknown): { values: AnalyticsProperties; dropped: boolean } {
        const values: AnalyticsProperties = {};
        let dropped = false;

        if (!properties || typeof properties !== "object" || Array.isArray(properties)) {
            return { values, dropped };
        }

        let count = 0;
        for (const key of Object.keys(properties)) {
            if (key.length > MAX_NAME_LENGTH) {
                continue;
            }

            const value = (properties as Record<string, unknown>)[key];
            if (typeof value === "number" && Number.isFinite(value)) {
                // fall through to keep
            } else if (typeof value !== "string" && typeof value !== "boolean") {
                dropped = true;
                continue;
            }

            if (count >= MAX_PROPERTIES) {
                break;
            }

            values[key] = typeof value === "string" ? value.slice(0, MAX_TEXT_LENGTH) : value;
            count++;
        }

        return { values, dropped };
    }

    // Hooks for GameRunner. Not public API.

    _setPath = (path: string): void => {
        this.path = path;
    };

    private isClockRunning(): boolean {
        return this.levelActive && !this.paused && !this.hidden;
    }

    private settleClock(change: () => void): void {
        const now = Date.now();
        if (this.runningSince !== null) {
            this.playedMs += now - this.runningSince;
            this.runningSince = null;
        }
        change();
        if (this.isClockRunning()) {
            this.runningSince = now;
        }
    }

    private seconds(): number {
        const now = Date.now();
        const total = this.playedMs + (this.runningSince !== null ? now - this.runningSince : 0);
        return Math.round(total / 100) / 10;
    }

    _setPaused = (paused: boolean): void => {
        this.settleClock(() => {
            this.paused = paused;
        });
    };

    _setHidden = (hidden: boolean): void => {
        this.settleClock(() => {
            this.hidden = hidden;
        });
    };

    // A level is ready (after start or restart).
    _levelReady = (path: string): void => {
        this.path = path;
        this.settleClock(() => {
            this.playedMs = 0;
            this.levelActive = true;
        });

        const properties: AnalyticsProperties = {};
        if (this.previousPath !== null) {
            properties.previous_level = this.previousPath;
        }
        this.previousPath = path;
        this.emit(LEVEL_STARTED, properties);
    };

    // The running level restarts. Sent before it is disposed.
    _levelRestarted = (): void => {
        if (!this.levelActive) {
            return;
        }
        const seconds = this.seconds();
        this.settleClock(() => {
            this.levelActive = false;
        });
        this.emit(LEVEL_RESTARTED, { seconds });
    };

    // The running level is left for another one. Sent before the new level is created.
    _levelLeft = (nextPath: string): void => {
        if (!this.levelActive) {
            return;
        }
        const seconds = this.seconds();
        this.settleClock(() => {
            this.levelActive = false;
        });
        this.emit(LEVEL_LEFT, { next_level: nextPath, seconds });
    };
}

export default new Analytics();
