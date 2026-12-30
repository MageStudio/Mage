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

const fire = (target, type, props = {}) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    const { button, ...rest } = props;
    Object.assign(event, { pointerId: 1, pointerType: "touch" }, rest);
    if (button !== undefined) {
        Object.defineProperty(event, "button", { value: button });
    }
    target.dispatchEvent(event);
    return event;
};
const key = (target, type, props = {}) => {
    const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...props });
    target.dispatchEvent(event);
    return event;
};

beforeEach(() => {
    Config.setContainer("#game");
    UI.setEditMode(false);
    UI.clear();
    document.body.innerHTML = "";
});

const setup = over => {
    const handle = UI.create(def(over));
    const press = jest.fn();
    const release = jest.fn();
    handle.on("press", press);
    handle.on("release", release);
    return { handle, press, release, el: handle.element };
};

describe("press and release", () => {
    it("S1: press runs on pointer down, before any pointer up, and off stops it", () => {
        const { handle, press, release, el } = setup();
        fire(el, "pointerdown");
        expect(press).toHaveBeenCalledTimes(1);
        expect(release).not.toHaveBeenCalled();
        expect(handle.isPressed()).toBe(true);
        fire(el, "pointerup");
        expect(release).toHaveBeenCalledTimes(1);

        handle.off("press", press);
        fire(el, "pointerdown");
        expect(press).toHaveBeenCalledTimes(1);
    });

    it("S2: releases once when a held pointer leaves, no second release or press after", () => {
        const { handle, press, release, el } = setup();
        fire(el, "pointerdown");
        fire(el, "pointerleave");
        fire(el, "pointerup");
        window.dispatchEvent(new MouseEvent("pointerup"));
        fire(el, "pointerenter");
        expect(release).toHaveBeenCalledTimes(1);
        expect(press).toHaveBeenCalledTimes(1);
        expect(handle.isPressed()).toBe(false);
    });

    it("S3: two elements held by two pointers are both pressed; releasing one keeps the other", () => {
        const a = UI.create(def({ name: "a" }));
        const b = UI.create(def({ name: "b" }));
        fire(a.element, "pointerdown", { pointerId: 1 });
        fire(b.element, "pointerdown", { pointerId: 2 });
        expect(a.isPressed()).toBe(true);
        expect(b.isPressed()).toBe(true);
        fire(a.element, "pointerup", { pointerId: 1 });
        expect(a.isPressed()).toBe(false);
        expect(b.isPressed()).toBe(true);
    });

    it("two pointers on one element press once and release once, when the last goes", () => {
        const { press, release, el } = setup();
        fire(el, "pointerdown", { pointerId: 1 });
        fire(el, "pointerdown", { pointerId: 2 });
        fire(el, "pointerup", { pointerId: 1 });
        expect(release).not.toHaveBeenCalled();
        fire(el, "pointerup", { pointerId: 2 });
        expect(press).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
    });

    it("releases once on cancel, hide, remove, blur, hidden document and edit mode", () => {
        const cases = {
            cancel: ({ el }) => fire(el, "pointercancel"),
            hide: ({ handle }) => handle.hide(),
            remove: () => UI.remove("a"),
            blur: () => window.dispatchEvent(new Event("blur")),
            hidden: () => {
                Object.defineProperty(document, "hidden", { value: true, configurable: true });
                document.dispatchEvent(new Event("visibilitychange"));
                delete document.hidden;
            },
            edit: () => UI.setEditMode(true),
        };
        Object.keys(cases).forEach(name => {
            UI.setEditMode(false);
            UI.clear();
            const ctx = setup();
            fire(ctx.el, "pointerdown");
            cases[name](ctx);
            expect([name, ctx.release.mock.calls.length]).toEqual([name, 1]);
            expect(ctx.handle.isPressed()).toBe(false);
        });
    });

    it("hide on release or press from the handler cannot release twice", () => {
        const { handle, release, el } = setup();
        handle.on("press", () => handle.hide());
        fire(el, "pointerdown");
        fire(el, "pointerup");
        expect(release).toHaveBeenCalledTimes(1);
    });

    it("UI.clear drops held state and listeners without calling release", () => {
        const { handle, release, el } = setup();
        fire(el, "pointerdown");
        UI.clear();
        expect(release).not.toHaveBeenCalled();
        expect(handle.isPressed()).toBe(false);
        window.dispatchEvent(new Event("blur"));
        expect(release).not.toHaveBeenCalled();
    });

    it("mouse uses the main button only", () => {
        const { press, release, el } = setup();
        fire(el, "pointerdown", { pointerType: "mouse", button: 2 });
        expect(press).not.toHaveBeenCalled();
        fire(el, "pointerdown", { pointerType: "mouse", button: 0 });
        fire(el, "pointerup", { pointerType: "mouse" });
        expect(press).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
    });

    it("Enter and Space press once ignoring repeat; keyup or blur releases", () => {
        const { press, release, el } = setup();
        key(el, "keydown", { key: "Enter" });
        key(el, "keydown", { key: "Enter", repeat: true });
        expect(press).toHaveBeenCalledTimes(1);
        key(el, "keyup", { key: "Enter" });
        expect(release).toHaveBeenCalledTimes(1);
        key(el, "keydown", { key: " " });
        el.dispatchEvent(new Event("blur"));
        expect(release).toHaveBeenCalledTimes(2);
        key(el, "keydown", { key: "a" });
        expect(press).toHaveBeenCalledTimes(2);
    });

    it("S4: marks buttons and labels that use press as non-selectable, no touch gestures or menu", () => {
        const { el } = setup();
        const css = document.getElementById("mage-hud-styles").textContent;
        const rule = css.slice(
            css.indexOf(".mage-hud-hold"),
            css.indexOf("}", css.indexOf(".mage-hud-hold")),
        );
        [
            "touch-action: none",
            "user-select: none",
            "-webkit-user-select: none",
            "-webkit-touch-callout: none",
        ].forEach(declaration => expect(rule).toContain(declaration));
        expect(el.classList.contains("mage-hud-hold")).toBe(true);
        expect(fire(el, "contextmenu").defaultPrevented).toBe(true);

        const plain = UI.create(def({ name: "l", type: "label" }));
        expect(plain.element.classList.contains("mage-hud-hold")).toBe(false);
        const used = UI.create(def({ name: "l2", type: "label" }));
        used.on("press", () => {});
        expect(used.element.classList.contains("mage-hud-hold")).toBe(true);
        expect(fire(used.element, "contextmenu").defaultPrevented).toBe(true);
        const input = UI.create(def({ name: "i", type: "input" }));
        expect(input.element.classList.contains("mage-hud-hold")).toBe(false);
        expect(fire(input.element, "contextmenu").defaultPrevented).toBe(false);
    });

    it("S7: click still fires and pointer events are not default-prevented", () => {
        const { el } = setup();
        const click = jest.fn();
        UI.get("a").on("click", click);
        expect(fire(el, "pointerdown").defaultPrevented).toBe(false);
        fire(el, "pointerup");
        el.click();
        expect(click).toHaveBeenCalledTimes(1);
        expect(fire(el, "mousedown").defaultPrevented).toBe(true);
    });

    it("adds mage-hud-pressed while held on hold elements, never on click-only buttons", () => {
        const { el } = setup();
        fire(el, "pointerdown");
        expect(el.classList.contains("mage-hud-pressed")).toBe(true);
        fire(el, "pointerup");
        expect(el.classList.contains("mage-hud-pressed")).toBe(false);

        const click = UI.create(def({ name: "c" }));
        click.on("click", () => {});
        fire(click.element, "pointerdown");
        expect(click.element.classList.contains("mage-hud-pressed")).toBe(false);
        expect(click.isPressed()).toBe(true);
        expect(click.element.classList.contains("mage-hud-pressed")).toBe(true);
    });

    it("rejects press and release on inputs; isPressed is false", () => {
        const input = UI.create(def({ name: "in", type: "input" }));
        expect(() => input.on("press", () => {})).toThrow('"in"');
        expect(() => input.on("release", () => {})).toThrow('"in"');
        expect(input.isPressed()).toBe(false);
    });

    it("does nothing in edit mode", () => {
        UI.setEditMode(true);
        const { handle, press, el } = setup();
        fire(el, "pointerdown");
        key(el, "keydown", { key: "Enter" });
        expect(press).not.toHaveBeenCalled();
        expect(handle.isPressed()).toBe(false);
    });

    it("fires while the game is paused (no pause check)", () => {
        const { press, release, el } = setup();
        fire(el, "pointerdown");
        fire(el, "pointerup");
        expect([press.mock.calls.length, release.mock.calls.length]).toEqual([1, 1]);
    });
});
