/** @jest-environment jsdom */
import UI from "../index";
import Config from "../../../core/config";

const FONT = '"Fredoka", sans-serif';

const root = () => document.querySelector(".mage-hud");
const rootFont = () => root().style.getPropertyValue("--mage-hud-font");
const css = () => document.getElementById("mage-hud-styles").textContent;

beforeEach(() => {
    Config.setContainer("#game");
    UI.setEditMode(false);
    UI.clear();
    document.body.innerHTML = "";
    document.head.innerHTML = "";
});

describe("S6: level font", () => {
    it("puts the font class and variable on the root, as given", () => {
        UI.loadHUD({ font: FONT, elements: [{ name: "a", type: "button", anchor: "center" }] });

        expect(root().classList.contains("mage-hud-font")).toBe(true);
        expect(rootFont()).toBe(FONT);
    });

    it("has rules reaching buttons, inputs and entity labels", () => {
        UI.loadHUD({ font: FONT, elements: [{ name: "a", type: "button", anchor: "center" }] });

        const rules = css();
        expect(rules).toMatch(/\.mage-hud-font button/);
        expect(rules).toMatch(/\.mage-hud-font input/);
        expect(rules).toMatch(/\.mage-hud-font \.mage-label/);
        expect(rules).toMatch(/font-family: var\(--mage-hud-font\)/);
    });

    it("lets an element's own font-family win", () => {
        UI.loadHUD({
            font: FONT,
            elements: [
                {
                    name: "a",
                    type: "label",
                    text: "x",
                    anchor: "center",
                    style: { "font-family": "Courier" },
                },
            ],
        });

        const el = UI.get("a").element;
        expect(el.style.fontFamily).toContain("Courier");
    });

    it("changes the font when loadHUD runs again with another one", () => {
        UI.loadHUD({ font: FONT, elements: [] });
        UI.create({ name: "a", type: "button", anchor: "center" });
        UI.loadHUD({ font: "Pacifico, cursive", elements: [] });

        expect(rootFont()).toBe("Pacifico, cursive");
        expect(root().classList.contains("mage-hud-font")).toBe(true);
    });

    it("removes the font when loadHUD runs with none", () => {
        UI.loadHUD({ font: FONT, elements: [] });
        UI.create({ name: "a", type: "button", anchor: "center" });
        UI.loadHUD({ elements: [] });

        expect(root().classList.contains("mage-hud-font")).toBe(false);
        expect(rootFont()).toBe("");
    });

    it("removes the font on loadHUD(null)", () => {
        UI.loadHUD({ font: FONT });
        UI.create({ name: "a", type: "button", anchor: "center" });
        UI.loadHUD(null);

        expect(root().classList.contains("mage-hud-font")).toBe(false);
    });

    it("survives the HUD root being recreated", () => {
        UI.loadHUD({ font: FONT, elements: [{ name: "a", type: "button", anchor: "center" }] });
        root().remove();
        Config.setContainer("#other");
        UI.setLabel({ getName: () => "e" }, { text: "hi" });

        expect(root().classList.contains("mage-hud-font")).toBe(true);
        expect(rootFont()).toBe(FONT);
    });

    it("applies to the next level's HUD after clear", () => {
        UI.loadHUD({ font: FONT });
        UI.clear();
        UI.loadHUD({ font: "Pacifico, cursive" });
        UI.create({ name: "a", type: "button", anchor: "center" });

        expect(rootFont()).toBe("Pacifico, cursive");
    });
});

describe("S10: without a font", () => {
    it("adds no class or inline font to the root", () => {
        UI.loadHUD({ elements: [{ name: "a", type: "button", anchor: "center" }] });

        expect(root().className).toBe("mage-hud");
        expect(root().style.fontFamily).toBe("");
        expect(rootFont()).toBe("");
    });

    it("does not create the root just because loadHUD ran", () => {
        UI.loadHUD({ font: FONT });
        UI.loadHUD({ elements: [] });

        expect(document.querySelector(".mage-hud")).toBeNull();
    });
});
