import { EventDispatcher } from "three";
import type { Event } from "three";

export type Constructor<T = object> = new (...args: any[]) => T;

export type EventListener = (event: Event) => void;

export interface PausableListenerOptions {
    whilePaused?: boolean;
}

/**
 * Wraps an EventDispatcher class so event delivery can be gated while paused.
 * Listeners registered with `{ whilePaused: true }` keep receiving events.
 */
export const Pausable = <TBase extends Constructor<EventDispatcher>>(
    Base: TBase = EventDispatcher as TBase,
) =>
    class extends Base {
        declare paused: boolean;
        declare whilePausedListeners: Set<EventListener>;

        constructor(...args: any[]) {
            super(...args);
            this.paused = false;
            this.whilePausedListeners = new Set();
        }

        addEventListener(
            type: string,
            listener: EventListener,
            options: PausableListenerOptions = {},
        ): void {
            super.addEventListener(type, listener);

            if (options && options.whilePaused === true) {
                this.whilePausedListeners.add(listener);
            }
        }

        removeEventListener(type: string, listener: EventListener): void {
            super.removeEventListener(type, listener);

            this.whilePausedListeners.delete(listener);
        }

        dispatchEvent(event: Event): void {
            if (!this.paused) {
                return super.dispatchEvent(event);
            }

            // _listeners is three's internal listener map, absent from its typings.
            const registry = (this as unknown as { _listeners?: Record<string, EventListener[]> })
                ._listeners;
            const listeners = registry && registry[event.type];

            if (!listeners) return;

            if (event.target === undefined || event.target === null) {
                event.target = this;
            }

            listeners
                .slice()
                .filter(listener => this.whilePausedListeners.has(listener))
                .forEach(listener => listener.call(this, event));
        }

        setPaused(flag: boolean): void {
            this.paused = Boolean(flag);
        }
    };

export default Pausable;
