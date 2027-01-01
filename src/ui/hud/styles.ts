export const HUD_CLASS = "mage-hud";
export const HUD_HIDDEN_CLASS = "mage-hud-hidden";
export const HUD_HOLD_CLASS = "mage-hud-hold";
export const HUD_PRESSED_CLASS = "mage-hud-pressed";
export const HUD_FONT_CLASS = "mage-hud-font";
export const HUD_FONT_VARIABLE = "--mage-hud-font";
const STYLE_ID = "mage-hud-styles";

const CSS = `
.mage-labels {
    position: absolute;
    z-index: 0;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    pointer-events: none;
}
.mage-label {
    color: #ffffff;
    text-shadow: 0 1px 2px rgba(0,0,0,.85);
    font: 14px/1.2 sans-serif;
    white-space: nowrap;
    pointer-events: none;
}
.${HUD_FONT_CLASS},
.${HUD_FONT_CLASS} button,
.${HUD_FONT_CLASS} input,
.${HUD_FONT_CLASS} .mage-label {
    font-family: var(${HUD_FONT_VARIABLE});
}
.${HUD_HIDDEN_CLASS} {
    opacity: 0.4;
    outline: 1px dashed currentColor;
}
.${HUD_HOLD_CLASS} {
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
}
.${HUD_PRESSED_CLASS} {
    filter: brightness(0.85);
}
`;

// Injected lazily, once, so importing the module never touches `document`.
export const injectStyles = (): void => {
    if (typeof document === "undefined" || document.getElementById(STYLE_ID)) {
        return;
    }

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
};
