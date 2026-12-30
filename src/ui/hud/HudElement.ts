import { applyAnchor, isValidAnchor } from "./anchors";
import { isShownOn, normalizeShowOn } from "./device";
import type { HudShowOn } from "./device";
import { HUD_HIDDEN_CLASS, HUD_HOLD_CLASS, HUD_PRESSED_CLASS } from "./styles";

export const TYPES = {
    label: "div",
    button: "button",
    input: "input",
};

const EVENTS = ["click", "change", "submit", "press", "release"];
const HOLD_EVENTS = ["press", "release"];
const KEYBOARD_SOURCE = "keyboard";
const isActivationKey = (key: string): boolean => key === "Enter" || key === " ";

export type HudElementType = keyof typeof TYPES;

export type HudEventName = "click" | "change" | "submit" | "press" | "release";

export type HudEventHandler = (value?: any) => void;

export interface HudOffset {
    x?: number;
    y?: number;
}

export interface HudDefinition {
    id?: string;
    name?: string;
    type?: string;
    text?: string;
    value?: string;
    placeholder?: string;
    anchor?: string;
    offset?: HudOffset;
    visible?: boolean;
    showOn?: HudShowOn;
    style?: Record<string, string>;
}

export interface HudOptions {
    editMode?: boolean;
}

interface ListenerEntry {
    domEvent: string | null;
    handler: (event: any) => void;
}

export const isValidType = (type: string): boolean =>
    Object.prototype.hasOwnProperty.call(TYPES, type);

export class HudElement {
    declare id: string | undefined;
    declare name: string;
    declare type: string;
    declare editMode: boolean;
    declare visible: boolean;
    declare showOn: HudShowOn;
    declare listeners: Record<HudEventName, Map<HudEventHandler, ListenerEntry>>;
    declare element: any;
    declare anchor: string;
    declare offset: { x: number; y: number };
    declare pressSources: Set<string | number>;
    declare usesHold: boolean;
    declare globalListening: boolean;
    declare holdCleanup: Array<() => void>;

    constructor(definition: HudDefinition = {}, { editMode = false }: HudOptions = {}) {
        const { id, name, type, text, value, placeholder, anchor, offset, visible, showOn, style } =
            definition;

        if (!isValidType(type)) {
            throw new Error(`UI element "${name}" has unknown type "${type}"`);
        }
        if (!isValidAnchor(anchor)) {
            throw new Error(`UI element "${name}" has unknown anchor "${anchor}"`);
        }

        this.id = id;
        this.name = name;
        this.type = type;
        this.editMode = editMode;
        this.visible = visible !== false;
        this.showOn = normalizeShowOn(showOn, name);
        this.listeners = {
            click: new Map(),
            change: new Map(),
            submit: new Map(),
            press: new Map(),
            release: new Map(),
        };
        this.pressSources = new Set();
        this.usesHold = false;
        this.globalListening = false;
        this.holdCleanup = [];

        const element: any = document.createElement(TYPES[type]);
        element.style.position = "absolute";
        element.style.pointerEvents = "auto";
        this.element = element;

        if (type === "input") {
            element.type = "text";
            element.value = value || "";
            element.placeholder = placeholder || "";
            element.setAttribute("aria-label", placeholder || name);
        } else {
            element.textContent = text || "";
        }

        this.setStyle(style || {});
        this.setAnchor(anchor, offset);
        this.applyVisibility();
        this.applyEditMode();

        if (type !== "input") {
            this.attachPressTracking();
            if (type === "button") {
                this.applyHoldStyles();
            }
        }
    }

    isInput(): boolean {
        return this.type === "input";
    }

    setText(text: unknown): void {
        if (this.isInput()) {
            throw new Error(`UI element "${this.name}" is an input; use setValue`);
        }
        this.element.textContent = String(text);
    }

    getText(): string | null {
        if (this.isInput()) {
            throw new Error(`UI element "${this.name}" is an input; use getValue`);
        }
        return this.element.textContent;
    }

    setValue(value: unknown): void {
        if (!this.isInput()) {
            throw new Error(`UI element "${this.name}" is not an input; use setText`);
        }
        this.element.value = String(value);
    }

    getValue(): string {
        if (!this.isInput()) {
            throw new Error(`UI element "${this.name}" is not an input; use getText`);
        }
        return this.element.value;
    }

    setStyle(map: Record<string, string> = {}): void {
        Object.keys(map).forEach(property => {
            this.element.style.setProperty(property, map[property]);
        });
    }

    setAnchor(anchor: string, offset?: HudOffset): void {
        if (!isValidAnchor(anchor)) {
            throw new Error(`UI element "${this.name}" has unknown anchor "${anchor}"`);
        }
        this.anchor = anchor;
        this.offset = { x: offset?.x || 0, y: offset?.y || 0 };
        applyAnchor(this.element, this.anchor, this.offset);
    }

    show(): void {
        this.visible = true;
        this.applyVisibility();
    }

    hide(): void {
        this.releaseAll();
        this.visible = false;
        this.applyVisibility();
    }

    isVisible(): boolean {
        return this.editMode ? this.visible : this.visible && isShownOn(this.showOn);
    }

    applyVisibility(): void {
        const { element, visible, editMode } = this;
        const shown = visible && isShownOn(this.showOn);

        if (editMode) {
            element.style.removeProperty("display");
            element.classList.toggle(HUD_HIDDEN_CLASS, !visible);
        } else {
            element.classList.remove(HUD_HIDDEN_CLASS);
            if (shown) {
                element.style.removeProperty("display");
            } else {
                element.style.setProperty("display", "none");
            }
        }
    }

    setEditMode(editMode: boolean): void {
        if (editMode) {
            this.releaseAll();
        }
        this.editMode = Boolean(editMode);
        this.applyEditMode();
        this.applyVisibility();
    }

    applyEditMode(): void {
        if (this.editMode) {
            this.element.setAttribute("tabindex", "-1");
        } else {
            this.element.removeAttribute("tabindex");
        }
        if (this.isInput()) {
            this.element.readOnly = this.editMode;
        }
    }

    on(event: string, fn: HudEventHandler): void {
        if (!EVENTS.includes(event)) {
            throw new Error(`UI element "${this.name}": unknown event "${event}"`);
        }
        if (HOLD_EVENTS.includes(event) && this.isInput()) {
            throw new Error(`UI element "${this.name}": "${event}" is not available on inputs`);
        }
        if (event !== "click" && !HOLD_EVENTS.includes(event) && !this.isInput()) {
            throw new Error(`UI element "${this.name}": "${event}" is only available on inputs`);
        }
        if (this.listeners[event].has(fn)) {
            return;
        }

        if (HOLD_EVENTS.includes(event)) {
            this.listeners[event].set(fn, { domEvent: null, handler: fn });
            this.markHold();
            return;
        }

        let domEvent = "click";
        let handler = fn;

        if (event === "change") {
            domEvent = "input";
            handler = () => fn(this.element.value);
        } else if (event === "submit") {
            domEvent = "keydown";
            handler = (e: KeyboardEvent) => {
                if (e.key === "Enter") {
                    fn(this.element.value);
                }
            };
        }

        this.listeners[event].set(fn, { domEvent, handler });
        this.element.addEventListener(domEvent, handler);
    }

    off(event: string, fn: HudEventHandler): void {
        const entry = this.listeners[event]?.get(fn);
        if (!entry) {
            return;
        }
        if (entry.domEvent) {
            this.element.removeEventListener(entry.domEvent, entry.handler);
        }
        this.listeners[event].delete(fn);
    }

    isPressed(): boolean {
        if (this.isInput()) {
            return false;
        }
        this.markHold();
        return this.pressSources.size > 0;
    }

    markHold(): void {
        this.usesHold = true;
        this.applyHoldStyles();
        this.element.classList.toggle(HUD_PRESSED_CLASS, this.pressSources.size > 0);
    }

    applyHoldStyles(): void {
        this.element.classList.add(HUD_HOLD_CLASS);
    }

    attachPressTracking(): void {
        const { element } = this;
        const listen = (target: any, event: string, handler: (e: any) => void) => {
            target.addEventListener(event, handler);
            this.holdCleanup.push(() => target.removeEventListener(event, handler));
        };

        listen(element, "pointerdown", (e: any) => {
            if (this.editMode || (e.button !== undefined && e.button !== 0)) {
                return;
            }
            const id = e.pointerId ?? "mouse";
            // Touch pointers are captured by the element they start on: let go so that
            // pointerleave fires when the finger slides off.
            if (
                typeof element.hasPointerCapture === "function" &&
                typeof element.releasePointerCapture === "function" &&
                element.hasPointerCapture(id)
            ) {
                element.releasePointerCapture(id);
            }
            this.addSource(id);
        });
        const end = (e: any) => this.removeSource(e.pointerId ?? "mouse");
        listen(element, "pointerup", end);
        listen(element, "pointercancel", end);
        listen(element, "pointerleave", end);

        // Keeps a mouse click from focusing the button, so a later Space does not press it.
        listen(element, "mousedown", (e: any) => {
            if (this.usesHold && !this.editMode) {
                e.preventDefault();
            }
        });
        listen(element, "contextmenu", (e: any) => {
            if (this.type === "button" || this.usesHold) {
                e.preventDefault();
            }
        });

        listen(element, "keydown", (e: any) => {
            if (!this.editMode && !e.repeat && isActivationKey(e.key)) {
                this.addSource(KEYBOARD_SOURCE);
            }
        });
        listen(element, "keyup", (e: any) => {
            if (isActivationKey(e.key)) {
                this.removeSource(KEYBOARD_SOURCE);
            }
        });
        listen(element, "blur", () => this.removeSource(KEYBOARD_SOURCE));
    }

    onWindowPointerEnd = (e: any): void => this.removeSource(e.pointerId ?? "mouse");

    onWindowBlur = (): void => this.releaseAll();

    onVisibilityChange = (): void => {
        if (document.hidden) {
            this.releaseAll();
        }
    };

    setGlobalListening(on: boolean): void {
        if (on === this.globalListening) {
            return;
        }
        this.globalListening = on;
        const method = on ? "addEventListener" : "removeEventListener";
        window[method]("pointerup", this.onWindowPointerEnd);
        window[method]("pointercancel", this.onWindowPointerEnd);
        window[method]("blur", this.onWindowBlur);
        document[method]("visibilitychange", this.onVisibilityChange);
    }

    fire(event: "press" | "release"): void {
        Array.from(this.listeners[event].keys()).forEach((fn: HudEventHandler) => fn());
    }

    addSource(source: string | number): void {
        if (this.pressSources.has(source)) {
            return;
        }
        const wasPressed = this.pressSources.size > 0;
        this.pressSources.add(source);
        if (wasPressed) {
            return;
        }
        this.setGlobalListening(true);
        if (this.usesHold) {
            this.element.classList.add(HUD_PRESSED_CLASS);
        }
        this.fire("press");
    }

    removeSource(source: string | number): void {
        if (!this.pressSources.delete(source) || this.pressSources.size > 0) {
            return;
        }
        this.finishPress();
    }

    releaseAll(): void {
        if (this.pressSources.size === 0) {
            return;
        }
        this.pressSources.clear();
        this.finishPress();
    }

    finishPress(): void {
        this.setGlobalListening(false);
        this.element.classList.remove(HUD_PRESSED_CLASS);
        this.fire("release");
    }

    dispose({ release = true }: { release?: boolean } = {}): void {
        if (release) {
            this.releaseAll();
        } else {
            this.pressSources.clear();
        }
        this.setGlobalListening(false);
        this.holdCleanup.forEach(cleanup => cleanup());
        this.holdCleanup = [];
        EVENTS.forEach(event => {
            Array.from(this.listeners[event].keys()).forEach((fn: HudEventHandler) =>
                this.off(event, fn),
            );
        });
        this.element.remove();
    }
}

export default HudElement;
