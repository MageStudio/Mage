import { applyAnchor, isValidAnchor } from "./anchors";
import { HUD_HIDDEN_CLASS } from "./styles";

export const TYPES = {
    label: "div",
    button: "button",
    input: "input",
};

const EVENTS = ["click", "change", "submit"];

export type HudElementType = keyof typeof TYPES;

export type HudEventName = "click" | "change" | "submit";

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
    style?: Record<string, string>;
}

export interface HudOptions {
    editMode?: boolean;
}

interface ListenerEntry {
    domEvent: string;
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
    declare listeners: Record<HudEventName, Map<HudEventHandler, ListenerEntry>>;
    declare element: any;
    declare anchor: string;
    declare offset: { x: number; y: number };

    constructor(definition: HudDefinition = {}, { editMode = false }: HudOptions = {}) {
        const { id, name, type, text, value, placeholder, anchor, offset, visible, style } =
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
        this.listeners = { click: new Map(), change: new Map(), submit: new Map() };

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
        this.visible = false;
        this.applyVisibility();
    }

    isVisible(): boolean {
        return this.visible;
    }

    applyVisibility(): void {
        const { element, visible, editMode } = this;

        if (editMode) {
            element.style.removeProperty("display");
            element.classList.toggle(HUD_HIDDEN_CLASS, !visible);
        } else {
            element.classList.remove(HUD_HIDDEN_CLASS);
            if (visible) {
                element.style.removeProperty("display");
            } else {
                element.style.setProperty("display", "none");
            }
        }
    }

    setEditMode(editMode: boolean): void {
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
        if (event !== "click" && !this.isInput()) {
            throw new Error(`UI element "${this.name}": "${event}" is only available on inputs`);
        }
        if (this.listeners[event].has(fn)) {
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
        this.element.removeEventListener(entry.domEvent, entry.handler);
        this.listeners[event].delete(fn);
    }

    dispose(): void {
        EVENTS.forEach(event => {
            Array.from(this.listeners[event].keys()).forEach((fn: HudEventHandler) =>
                this.off(event, fn),
            );
        });
        this.element.remove();
    }
}

export default HudElement;
