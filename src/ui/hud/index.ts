import Config from "../../core/config";
import { HudElement, isValidType } from "./HudElement";
import type { HudDefinition } from "./HudElement";
import { isValidAnchor } from "./anchors";
import { isTouchDevice } from "./device";
import { HUD_CLASS, HUD_FONT_CLASS, HUD_FONT_VARIABLE, injectStyles } from "./styles";
import { LabelHandle, LABELS_CLASS, updateLabel, getContainerSize } from "./labels";
import type { LabelDefinition } from "./labels";

export { HudElement };

export interface HudConfig {
    // Ready CSS font-family value, e.g. `"Fredoka", sans-serif`, applied as is.
    font?: string;
    elements?: HudDefinition[];
}

class HudUI {
    declare root: HTMLElement | null;
    declare elements: Map<string, HudElement>;
    declare editMode: boolean;
    declare labels: Map<any, LabelHandle>;
    declare labelsLayer: HTMLElement | null;
    declare font: string | null;

    constructor() {
        this.root = null;
        this.elements = new Map();
        this.editMode = false;
        this.labels = new Map();
        this.labelsLayer = null;
        this.font = null;
    }

    getLabelsLayer(): HTMLElement {
        if (!this.labelsLayer) {
            const layer = document.createElement("div");
            layer.className = LABELS_CLASS;
            layer.style.position = "absolute";
            layer.style.top = "0";
            layer.style.right = "0";
            layer.style.bottom = "0";
            layer.style.left = "0";
            layer.style.pointerEvents = "none";
            // Own stacking context: label z-indexes stay inside it, below every HUD widget.
            layer.style.zIndex = "0";
            this.labelsLayer = layer;
        }

        return this.labelsLayer;
    }

    // Created lazily so importing the engine never touches `document`.
    getRoot(): HTMLElement {
        const container = Config.container();

        if (!this.root || this.root.parentNode !== container) {
            injectStyles();

            if (this.root) {
                this.root.remove();
            }

            // jsdom reports "" for an unpositioned element, browsers "static".
            const position = window.getComputedStyle(container).position;
            if (!position || position === "static") {
                container.style.position = "relative";
            }

            const root = document.createElement("div");
            root.className = HUD_CLASS;
            root.style.position = "absolute";
            root.style.inset = "0";
            root.style.top = "0";
            root.style.right = "0";
            root.style.bottom = "0";
            root.style.left = "0";
            root.style.pointerEvents = "none";
            // The labels layer goes first so every HUD widget draws above labels.
            root.appendChild(this.getLabelsLayer());
            container.appendChild(root);

            this.root = root;
            this.applyFont();
            this.elements.forEach(handle => root.appendChild(handle.element));
        }

        return this.root;
    }

    // Only touches the root when it exists: it is created lazily and a missing font adds nothing.
    applyFont(): void {
        if (!this.root) {
            return;
        }

        if (this.font) {
            this.root.classList.add(HUD_FONT_CLASS);
            this.root.style.setProperty(HUD_FONT_VARIABLE, this.font);
        } else {
            this.root.classList.remove(HUD_FONT_CLASS);
            this.root.style.removeProperty(HUD_FONT_VARIABLE);
        }
    }

    setFont(font?: string | null): void {
        this.font = typeof font === "string" && font.trim() ? font : null;
        this.applyFont();
    }

    loadHUD(hud?: HudConfig | null): void {
        this.clear();
        this.setFont(hud && hud.font);

        const elements = (hud && hud.elements) || [];
        elements.forEach(definition => this.create(definition));
    }

    create(definition: HudDefinition = {}): HudElement {
        const { name, type, anchor } = definition;

        if (this.elements.has(name)) {
            throw new Error(`UI element "${name}" already exists`);
        }
        if (!isValidType(type)) {
            throw new Error(`UI element "${name}" has unknown type "${type}"`);
        }
        if (!isValidAnchor(anchor)) {
            throw new Error(`UI element "${name}" has unknown anchor "${anchor}"`);
        }

        const handle = new HudElement(definition, { editMode: this.editMode });
        this.getRoot().appendChild(handle.element);
        this.elements.set(name, handle);

        return handle;
    }

    get(name: string): HudElement {
        const handle = this.elements.get(name);

        if (!handle) {
            throw new Error(`UI element "${name}" not found`);
        }

        return handle;
    }

    has(name: string): boolean {
        return this.elements.has(name);
    }

    getAll(): HudElement[] {
        return Array.from(this.elements.values());
    }

    remove(name: string): void {
        this.get(name).dispose();
        this.elements.delete(name);
    }

    clear(): void {
        // Level end: drop held state and listeners without calling release handlers.
        this.elements.forEach(handle => handle.dispose({ release: false }));
        this.elements.clear();
        this.setFont(null);
    }

    setEditMode(editMode: boolean): void {
        this.editMode = Boolean(editMode);
        this.elements.forEach(handle => handle.setEditMode(this.editMode));
        this.labels.forEach(handle => handle.setEditMode(this.editMode));
    }

    setLabel(entity: any, definition: LabelDefinition = {}): LabelHandle {
        this.removeLabel(entity, { silent: true });

        const handle = new LabelHandle(entity, definition, { editMode: this.editMode });
        this.getRoot();
        this.getLabelsLayer().appendChild(handle.element);
        this.labels.set(entity, handle);

        return handle;
    }

    hasLabel(entity: any): boolean {
        return this.labels.has(entity);
    }

    getLabel(entity: any): LabelHandle {
        const handle = this.labels.get(entity);

        if (!handle) {
            throw new Error(`Entity "${entity.getName()}" has no label`);
        }

        return handle;
    }

    removeLabel(entity: any, { silent = false }: { silent?: boolean } = {}): void {
        const handle = silent ? this.labels.get(entity) : this.getLabel(entity);

        if (handle) {
            handle.dispose();
            this.labels.delete(entity);
        }
    }

    updateLabels(camera?: any): void {
        if (!camera || this.labels.size === 0) {
            return;
        }

        // The camera may have moved since the renderer last refreshed its matrices.
        camera.updateMatrixWorld();

        const { width, height } = getContainerSize();
        const options = { width, height, editMode: this.editMode };

        this.labels.forEach(handle => updateLabel(handle, camera, options));
    }

    isTouchDevice(): boolean {
        return isTouchDevice();
    }

    isEditMode(): boolean {
        return this.editMode;
    }
}

export default new HudUI();
