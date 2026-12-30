/** @jest-environment jsdom */
import UI from "../index";
import Config from "../../../core/config";

const def = (over = {}) => ({
    name: "a",
    type: "button",
    text: "Go",
    anchor: "center",
    offset: { x: 0, y: 0 },
    ...over,
});

const stubPointer = coarse => {
    window.matchMedia = jest.fn(query => ({ matches: query === "(pointer: coarse)" && coarse }));
};

beforeEach(() => {
    Config.setContainer("#game");
    UI.setEditMode(false);
    UI.clear();
    document.body.innerHTML = "";
    delete window.matchMedia;
});

describe("UI.isTouchDevice", () => {
    it("is true when the main pointer is coarse", () => {
        stubPointer(true);
        expect(UI.isTouchDevice()).toBe(true);
        expect(window.matchMedia).toHaveBeenCalledWith("(pointer: coarse)");
    });

    it("is false when the main pointer is fine, even with a touchscreen", () => {
        stubPointer(false);
        window.ontouchstart = null;
        expect(UI.isTouchDevice()).toBe(false);
        delete window.ontouchstart;
    });

    it("is false when matchMedia is missing", () => {
        expect(UI.isTouchDevice()).toBe(false);
    });

    it("reads matchMedia each time it is asked", () => {
        stubPointer(false);
        expect(UI.isTouchDevice()).toBe(false);
        stubPointer(true);
        expect(UI.isTouchDevice()).toBe(true);
    });
});

describe("showOn", () => {
    const display = h => h.element.style.display;

    it("S5: shows a touch element only on a touch device", () => {
        stubPointer(false);
        expect(display(UI.create(def({ showOn: "touch" })))).toBe("none");
        UI.clear();
        stubPointer(true);
        expect(display(UI.create(def({ showOn: "touch" })))).toBe("");
    });

    it("S5: shows a no-touch element only on a non-touch device", () => {
        stubPointer(true);
        expect(display(UI.create(def({ showOn: "no-touch" })))).toBe("none");
        UI.clear();
        stubPointer(false);
        expect(display(UI.create(def({ showOn: "no-touch" })))).toBe("");
    });

    it("S7: treats missing and all as always shown", () => {
        stubPointer(false);
        expect(display(UI.create(def()))).toBe("");
        expect(display(UI.create(def({ name: "b", showOn: "all" })))).toBe("");
    });

    it("S7: treats an unknown value as all and warns", () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        stubPointer(false);
        const handle = UI.create(def({ showOn: "tv" }));
        expect(display(handle)).toBe("");
        expect(handle.isVisible()).toBe(true);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it("show() cannot reveal an element showOn rules out", () => {
        stubPointer(false);
        const handle = UI.create(def({ showOn: "touch" }));
        handle.show();
        expect(display(handle)).toBe("none");
        expect(handle.visible).toBe(true);
        expect(handle.isVisible()).toBe(false);
    });

    it("hide() still hides an allowed element", () => {
        stubPointer(true);
        const handle = UI.create(def({ showOn: "touch" }));
        handle.hide();
        expect(display(handle)).toBe("none");
        expect(handle.isVisible()).toBe(false);
        handle.show();
        expect(display(handle)).toBe("");
        expect(handle.isVisible()).toBe(true);
    });

    it("isVisible is false for an element hidden by definition", () => {
        stubPointer(true);
        expect(UI.create(def({ visible: false, showOn: "touch" })).isVisible()).toBe(false);
    });

    it("never hides or dims in edit mode, and applies on leaving it", () => {
        stubPointer(false);
        UI.setEditMode(true);
        const handle = UI.create(def({ showOn: "touch" }));
        expect(display(handle)).toBe("");
        expect(handle.element.classList.contains("mage-hud-hidden")).toBe(false);
        expect(handle.isVisible()).toBe(true);
        UI.setEditMode(false);
        expect(display(handle)).toBe("none");
        expect(handle.isVisible()).toBe(false);
    });

    it("in edit mode, isVisible returns visible alone", () => {
        stubPointer(false);
        UI.setEditMode(true);
        const handle = UI.create(def({ showOn: "touch", visible: false }));
        expect(handle.isVisible()).toBe(false);
        expect(handle.element.classList.contains("mage-hud-hidden")).toBe(true);
    });
});
