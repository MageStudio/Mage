import hotkeys from "hotkeys-js";
import { KEYBOARD_COMBO_IS_INVALID } from "../../lib/messages";

import { Pausable } from "./pausable";

const HOTKEYS_DEFAULT_OPTIONS = {
    keyup: true,
    keydown: true,
};

const COMBINATION_DIVIDER = ",";

export const KEY_PRESS = "keyPress";
export const KEY_DOWN = "keyDown";
export const KEY_UP = "keyUp";
export const KEY_COMBO = "keyCombo";
const FORM_TAGS = ["INPUT", "TEXTAREA", "SELECT"];

// Keys typed into form fields (for example HUD inputs) are not game input.
// jsdom has no `isContentEditable`, so look at the attribute instead.
export const isEditableTarget = (target: any): boolean => {
    if (!target || typeof target.closest !== "function") {
        return false;
    }
    if (FORM_TAGS.includes(target.tagName)) {
        return true;
    }

    const editable = target.closest("[contenteditable]");

    return Boolean(editable) && editable.getAttribute("contenteditable") !== "false";
};

export interface KeyboardOptions {
    combos?: string[];
}

export default class Keyboard extends Pausable() {
    declare combos: string[];
    declare pressedKeys: Set<string>;
    declare keysDown: Map<string, string>;
    declare enabled: boolean;

    constructor() {
        super();

        this.combos = [];
        this.pressedKeys = new Set();
        // event.code -> event.key, for every key currently held down
        this.keysDown = new Map();

        this.enabled = false;
    }

    listenTo(combos: string[] = []): void {
        if (this.enabled) {
            if (!(combos instanceof Array) || !combos.length) {
                console.warn(KEYBOARD_COMBO_IS_INVALID);
            }
            const parsedCombos = combos.join(COMBINATION_DIVIDER);

            hotkeys(parsedCombos, HOTKEYS_DEFAULT_OPTIONS, this.handleCombo);
        }
    }

    handleCombo = (event: KeyboardEvent): void => {
        this.dispatchEvent({
            type: KEY_COMBO,
            event,
        });
    };

    handleKeydown = (event: KeyboardEvent): void => {
        if (isEditableTarget(event.target)) {
            return;
        }

        this.pressedKeys.add(event.key.toLowerCase());
        this.keysDown.set(event.code, event.key);
        this.dispatchEvent({
            type: KEY_DOWN,
            event,
        });
    };

    handleKeyup = (event: KeyboardEvent): void => {
        if (isEditableTarget(event.target)) {
            return;
        }

        this.pressedKeys.delete(event.key.toLowerCase());
        this.keysDown.delete(event.code);
        this.dispatchEvent({
            type: KEY_UP,
            event,
        });
    };

    handleKeypress = (event: KeyboardEvent): void => {
        if (isEditableTarget(event.target)) {
            return;
        }

        this.dispatchEvent({
            type: KEY_PRESS,
            event,
        });
    };

    enable(options: KeyboardOptions = {}): void {
        this.enabled = true;

        if (options.combos) {
            this.listenTo(options.combos);
        }

        window.addEventListener(KEY_DOWN.toLowerCase(), this.handleKeydown);
        window.addEventListener(KEY_UP.toLowerCase(), this.handleKeyup);
        window.addEventListener(KEY_PRESS.toLowerCase(), this.handleKeypress);
    }

    disable(): void {
        this.enabled = false;
        this.pressedKeys.clear();
        this.keysDown.clear();

        hotkeys.unbind();
        window.removeEventListener(KEY_DOWN.toLowerCase(), this.handleKeydown);
        window.removeEventListener(KEY_UP.toLowerCase(), this.handleKeyup);
        window.removeEventListener(KEY_PRESS.toLowerCase(), this.handleKeypress);
    }

    isPressed(key: string): boolean {
        return this.pressedKeys.has(key.toLowerCase());
    }
}
