import { Pausable } from "./pausable";
import Features, { FEATURES } from "../../lib/features";
import { GAMEPAD_BUTTON_MAPPINGS, STANDARD } from "./constants";

const WINDOW_GAMEPAD_CONNECTED_EVENT = "gamepadconnected";
const WINDOW_GAMEPAD_DISCONNECTED_EVENT = "gamepaddisconnected";

export const GAMEPAD_CONNECTED_EVENT = "gamepadConnected";
export const GAMEPAD_DISCONNECTED_EVENT = "gamepadDisconnected";

export const X_AXES_CHANGE_EVENT = "xAxesChange";
export const Y_AXES_CHANGE_EVENT = "yAxesChcange";
export const AXIS_CHANGE_EVENT = "axisChange";

export const BUTTON_PRESSED_EVENT = "gamepadButtonPressed";
export const BUTTON_RELEASED_EVENT = "gamepadButtonReleased";

export interface ParsedButton {
    pressed: boolean;
    value: number;
    index: number;
    key: string | null;
}

export interface PressedButton {
    gamepadIndex: string;
    buttonIndex: number;
    gamepad: any;
}

export const isValidGamepad = (gamepad: any): boolean => !!gamepad;

export const getConnectedGamepads = (): any[] => {
    // No navigator on Node < 21, in workers or during SSR.
    if (typeof navigator === "undefined") return [];

    const list = navigator.getGamepads
        ? navigator.getGamepads()
        : navigator.webkitGetGamepads
          ? navigator.webkitGetGamepads()
          : [];

    if (Array.isArray(list)) return list;

    const gamepads = [];
    for (const gamepad of navigator.getGamepads()) {
        if (isValidGamepad(gamepad)) {
            gamepads.push(gamepad);
        }
    }

    return gamepads;
};

export const mapButtonIndexToKey = (gamepad: any, index?: number): string | null =>
    (GAMEPAD_BUTTON_MAPPINGS[gamepad.id] || GAMEPAD_BUTTON_MAPPINGS[STANDARD])[index];

// TODO(ts): parseButton calls mapButtonIndexToKey(index) without the gamepad, so `key` is always undefined.
export const parseButton = (button: any, index: number): ParsedButton => {
    if (typeof button === "number") {
        return {
            pressed: button === 1.0,
            value: button,
            index,
            key: mapButtonIndexToKey(index),
        };
    }

    return {
        pressed: button.pressed,
        value: button.value,
        index,
        key: mapButtonIndexToKey(index),
    };
};

export default class Gamepad extends Pausable() {
    declare enabled: boolean;
    declare gamepads: Record<string, any>;

    constructor() {
        super();
        this.enabled = false;
        this.gamepads = {};
    }

    reset(): void {
        this.enabled = false;
        this.gamepads = {};
    }

    isEnabled(): boolean {
        return this.enabled;
    }

    enable(_options?: any): void {
        if (Features.isFeatureSupported(FEATURES.GAMEPADAPI)) {
            this.enabled = true;
            window.addEventListener(WINDOW_GAMEPAD_CONNECTED_EVENT, this.onGamepadConnected);
            window.addEventListener(WINDOW_GAMEPAD_DISCONNECTED_EVENT, this.onGamepadDisconnected);
        }
    }

    disable(): void {
        this.reset();
        window.removeEventListener(WINDOW_GAMEPAD_CONNECTED_EVENT, this.onGamepadConnected);
        window.removeEventListener(WINDOW_GAMEPAD_DISCONNECTED_EVENT, this.onGamepadDisconnected);
    }

    getConnectedGamepads(): Record<string, any> {
        return this.gamepads;
    }

    // Returns [{ gamepadIndex, buttonIndex, gamepad }] for every button currently pressed.
    getPressedButtons(): PressedButton[] {
        const pressed: PressedButton[] = [];

        Object.keys(this.gamepads).forEach(gamepadIndex => {
            const gamepad = this.gamepads[gamepadIndex];

            (gamepad.buttons || []).forEach((button, buttonIndex) => {
                if (parseButton(button, buttonIndex).pressed) {
                    pressed.push({ gamepadIndex, buttonIndex, gamepad });
                }
            });
        });

        return pressed;
    }

    // Dispatches BUTTON_RELEASED_EVENT for each snapshotted button that is no longer pressed.
    dispatchMissedReleases(snapshot: PressedButton[] = []): void {
        this.updateGamepads();

        snapshot.forEach(({ gamepadIndex, buttonIndex, gamepad: previousGamepad }) => {
            const gamepad = this.gamepads[gamepadIndex] || previousGamepad;
            const rawButton = this.gamepads[gamepadIndex]
                ? gamepad.buttons && gamepad.buttons[buttonIndex]
                : undefined;
            const button = parseButton(rawButton === undefined ? 0 : rawButton, buttonIndex);

            if (!button.pressed) {
                this.dispatchEvent({
                    type: BUTTON_RELEASED_EVENT,
                    button,
                    gamepad,
                });
            }
        });
    }

    transformGamepadsForEvent = (): Record<string, any> =>
        Object.keys(this.gamepads).reduce((acc, index) => {
            const { index: gamepadIndex, connected, timestamp, id, mapping } = this.gamepads[index];

            acc[index] = {
                index: gamepadIndex,
                connected,
                timestamp,
                id,
                mapping,
            };

            return acc;
        }, {});

    onGamepadConnected = (e: any): void => {
        this.addGamepad(e.gamepad);
        this.dispatchEvent({
            type: GAMEPAD_CONNECTED_EVENT,
            gamepad: e.gamepad,
        });
    };
    onGamepadDisconnected = (e: any): void => {
        this.removeGamepad(e.gamepad);
        this.dispatchEvent({
            type: GAMEPAD_DISCONNECTED_EVENT,
            gamepad: e.gamepad,
        });
    };

    addGamepad(gamepad: any): void {
        this.gamepads[gamepad.index] = gamepad;
    }
    removeGamepad(gamepad: any): void {
        delete this.gamepads[gamepad.index];
    }
    updateGamepadWithIndex(index: number | string, gamepad: any): void {
        this.gamepads[index] = gamepad;
    }
    hasGamepadWithIndex(index: number | string): boolean {
        return !!(index in this.gamepads);
    }

    evaluateGamepads = (previousGamepads: Record<string, any>): void => {
        Object.keys(this.gamepads).forEach(index => {
            const gamepad = this.gamepads[index];
            const { buttons: previousButtons } = previousGamepads[index];

            this.evaluateButtonsChange(previousButtons, gamepad);
            this.evaluateAxesChange(gamepad);
        });
    };

    evaluateButtonsChange = (previousButtons: any[], gamepad: any): void => {
        gamepad.buttons.forEach((button, index) => {
            const current = parseButton(button, index);
            const previous = parseButton(previousButtons[index], index);

            if (current.pressed) {
                this.dispatchEvent({
                    type: BUTTON_PRESSED_EVENT,
                    button: current,
                    gamepad,
                });
            } else if (previous.pressed) {
                this.dispatchEvent({
                    type: BUTTON_RELEASED_EVENT,
                    button: current,
                    gamepad,
                });
            }
        });
    };

    evaluateAxesChange = (gamepad: any): void => {
        const toFloat = (number: number, fixed: number): number =>
            parseFloat(number.toFixed(fixed));
        let joystick = 0;
        const axes = gamepad.axes;

        for (let i = 0; i < axes.length; i += 2) {
            const x = toFloat(axes[i], 2);
            const y = toFloat(axes[i + 1], 2);

            this.dispatchEvent({
                type: AXIS_CHANGE_EVENT,
                value: { x, y },
                gamepad,
                joystick,
            });

            joystick++;
        }
    };

    updateGamepads(): void {
        getConnectedGamepads()
            .filter(isValidGamepad)
            .forEach(gamepad => {
                if (!this.hasGamepadWithIndex(gamepad.index)) {
                    this.addGamepad(gamepad);
                } else {
                    this.updateGamepadWithIndex(gamepad.index, gamepad);
                }
            });
    }

    update(): void {
        if (this.enabled) {
            const previous = { ...this.gamepads };
            this.updateGamepads();
            this.evaluateGamepads(previous);
        }
    }
}
