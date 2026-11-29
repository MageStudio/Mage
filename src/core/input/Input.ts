import { Pausable } from "./pausable";

import type { Event } from "three";
import type { KeyboardOptions } from "./Keyboard";
import type { MouseOptions } from "./Mouse";
import type { PressedButton } from "./Gamepad";
import Keyboard, { KEY_COMBO, KEY_DOWN, KEY_PRESS, KEY_UP } from "./Keyboard";

import Mouse, { MOUSE_DOWN, MOUSE_UP, ELEMENT_CLICK, ELEMENT_DESELECT, MOUSE_MOVE } from "./Mouse";

import Gamepad, {
    GAMEPAD_DISCONNECTED_EVENT,
    GAMEPAD_CONNECTED_EVENT,
    BUTTON_PRESSED_EVENT,
    BUTTON_RELEASED_EVENT,
    AXIS_CHANGE_EVENT,
} from "./Gamepad";

export const INPUT_EVENTS_LIST = [
    KEY_PRESS,
    KEY_DOWN,
    KEY_UP,
    MOUSE_DOWN,
    MOUSE_UP,
    MOUSE_DOWN,
    ELEMENT_CLICK,
    ELEMENT_DESELECT,
    GAMEPAD_CONNECTED_EVENT,
    GAMEPAD_DISCONNECTED_EVENT,
    BUTTON_PRESSED_EVENT,
    BUTTON_RELEASED_EVENT,
    AXIS_CHANGE_EVENT,
];

export const INPUT_EVENTS = {
    KEY_DOWN,
    KEY_UP,
    KEY_COMBO,
    MOUSE_DOWN,
    MOUSE_UP,
    MOUSE_MOVE,
    ELEMENT_CLICK,
    ELEMENT_DESELECT,
    GAMEPAD_CONNECTED_EVENT,
    GAMEPAD_DISCONNECTED_EVENT,
    BUTTON_PRESSED_EVENT,
    BUTTON_RELEASED_EVENT,
    AXIS_CHANGE_EVENT,
};

export interface InputEnableOptions {
    gamepad?: any;
    keyboard?: KeyboardOptions;
    mouse?: MouseOptions;
}

export interface InputSnapshot {
    keys: Map<string, string>;
    mouseButtons: Set<number>;
    gamepadButtons: PressedButton[];
}

const DEFAULT_ENABLE_OPTIONS: InputEnableOptions = {};

export class Input extends Pausable() {
    declare enabled: boolean;
    declare mouse: Mouse;
    declare keyboard: Keyboard;
    declare gamepad: Gamepad;
    declare snapshot: InputSnapshot;
    declare enableOptions: InputEnableOptions;

    constructor() {
        super();
        this.enabled = false;
        this.mouse = new Mouse();
        this.keyboard = new Keyboard();
        this.gamepad = new Gamepad();
        this.snapshot = { keys: new Map(), mouseButtons: new Set(), gamepadButtons: [] };
    }

    setPaused(flag: boolean): void {
        const wasPaused = this.paused;
        super.setPaused(flag);

        [this.keyboard, this.mouse, this.gamepad].forEach(device => {
            if (device) device.setPaused(flag);
        });

        if (this.paused && !wasPaused) {
            this.snapshot = {
                keys: new Map(this.keyboard ? this.keyboard.keysDown : []),
                mouseButtons: new Set(this.mouse ? this.mouse.buttonsDown : []),
                gamepadButtons: this.gamepad ? this.gamepad.getPressedButtons() : [],
            };
        }
    }

    dispatchMissedReleases(): void {
        const { keys, mouseButtons, gamepadButtons } = this.snapshot;

        keys.forEach((key, code) => {
            if (!this.keyboard || !this.keyboard.keysDown.has(code)) {
                window.dispatchEvent(new KeyboardEvent("keyup", { key, code }));
            }
        });

        mouseButtons.forEach(button => {
            if (!this.mouse || !this.mouse.buttonsDown.has(button)) {
                document.dispatchEvent(new MouseEvent("mouseup", { button }));
            }
        });

        if (this.gamepad) {
            this.gamepad.dispatchMissedReleases(gamepadButtons);
        }

        this.snapshot = { keys: new Map(), mouseButtons: new Set(), gamepadButtons: [] };
    }

    get EVENTS(): typeof INPUT_EVENTS {
        return INPUT_EVENTS;
    }

    enable(options: InputEnableOptions = DEFAULT_ENABLE_OPTIONS): void {
        if (!this.enabled) {
            this.enableOptions = options;
            // disable* drops the devices; build fresh ones so a later enable works.
            this.keyboard = this.keyboard || new Keyboard();
            this.mouse = this.mouse || new Mouse();
            this.gamepad = this.gamepad || new Gamepad();
            [this.keyboard, this.mouse, this.gamepad].forEach(device =>
                device.setPaused(this.paused),
            );

            this.enableGamepad(options.gamepad);
            this.enableKeyboard(options.keyboard);
            this.enableMouse(options.mouse);
            this.enabled = true;
        }
    }

    disable(): void {
        if (this.enabled) {
            this.disableKeyboard();
            this.disableMouse();
            this.disableGamepad();
            this.enabled = false;
        }
    }

    isEnabled(): boolean {
        return this.enabled;
    }

    enableGamepad(options: any = {}): void {
        this.gamepad.enable(options);
        this.gamepad.addEventListener(GAMEPAD_CONNECTED_EVENT, this.propagate, {
            whilePaused: true,
        });
        this.gamepad.addEventListener(GAMEPAD_DISCONNECTED_EVENT, this.propagate, {
            whilePaused: true,
        });
        this.gamepad.addEventListener(BUTTON_RELEASED_EVENT, this.propagate, {
            whilePaused: true,
        });
        this.gamepad.addEventListener(BUTTON_PRESSED_EVENT, this.propagate, {
            whilePaused: true,
        });
        this.gamepad.addEventListener(AXIS_CHANGE_EVENT, this.propagate, {
            whilePaused: true,
        });
    }

    enableKeyboard(options: KeyboardOptions = {}): void {
        this.keyboard.enable(options);

        this.keyboard.addEventListener(KEY_DOWN, this.propagate, { whilePaused: true });
        this.keyboard.addEventListener(KEY_UP, this.propagate, { whilePaused: true });
        this.keyboard.addEventListener(KEY_COMBO, this.propagate, { whilePaused: true });
    }

    enableMouse(options: MouseOptions = {}): void {
        this.mouse.enable(options);
        this.mouse.addEventListener(MOUSE_DOWN, this.propagate, { whilePaused: true });
        this.mouse.addEventListener(MOUSE_UP, this.propagate, { whilePaused: true });
        this.mouse.addEventListener(MOUSE_MOVE, this.propagate, { whilePaused: true });
        this.mouse.addEventListener(ELEMENT_CLICK, this.propagate, {
            whilePaused: true,
        });
        this.mouse.addEventListener(ELEMENT_DESELECT, this.propagate, {
            whilePaused: true,
        });
    }

    propagate = (event: Event): void => {
        this.dispatchEvent(event);
    };

    disableKeyboard(): void {
        this.keyboard.disable();
        this.keyboard.removeEventListener(KEY_DOWN, this.propagate);
        this.keyboard.removeEventListener(KEY_UP, this.propagate);
        this.keyboard.removeEventListener(KEY_COMBO, this.propagate);

        this.keyboard = undefined;
    }

    disableMouse(): void {
        this.mouse.disable();
        this.mouse.removeEventListener(MOUSE_DOWN, this.propagate);
        this.mouse.removeEventListener(MOUSE_UP, this.propagate);
        this.mouse.removeEventListener(MOUSE_MOVE, this.propagate);
        this.mouse.removeEventListener(ELEMENT_CLICK, this.propagate);
        this.mouse.removeEventListener(ELEMENT_DESELECT, this.propagate);

        this.mouse = undefined;
    }

    disableGamepad(): void {
        this.gamepad.disable();
        this.gamepad.removeEventListener(GAMEPAD_CONNECTED_EVENT, this.propagate);
        this.gamepad.removeEventListener(GAMEPAD_DISCONNECTED_EVENT, this.propagate);
        this.gamepad.removeEventListener(BUTTON_PRESSED_EVENT, this.propagate);
        this.gamepad.removeEventListener(BUTTON_RELEASED_EVENT, this.propagate);
        this.gamepad.removeEventListener(AXIS_CHANGE_EVENT, this.propagate);

        this.gamepad = null;
    }

    update(_dt?: number): void {
        if (this.isEnabled() && this.gamepad.isEnabled()) {
            this.gamepad.update();
        }
    }
}

export default new Input();
