import { Raycaster, Vector2 } from "three";
import { Pausable } from "./pausable";
import { DEFAULT_TAG } from "../../entities/constants";

import Config from "../config";
import Scene from "../Scene";
import Universe from "../universe";

export const MOUSE_DOWN = "mouseDown";
export const MOUSE_UP = "mouseUp";
export const MOUSE_MOVE = "mouseMove";
export const ELEMENT_CLICK = "elementClick";
export const ELEMENT_DESELECT = "elementDeselect";

export interface MouseOptions {
    recursiveSearch?: boolean;
    selectTags?: string[];
}

export interface MousePosition {
    x: number;
    y: number;
}

export interface ParsedMouseEvent extends MousePosition {
    normalized: { x: number; y: number };
}

export interface MouseIntersection {
    face: any;
    position: any;
    element: any;
}

export interface MouseEventPayload {
    type: string;
    mouse?: ParsedMouseEvent;
    elements?: MouseIntersection[];
}

const DEFAULT_OPTIONS: MouseOptions = {
    recursiveSearch: false,
    selectTags: [DEFAULT_TAG],
};

export default class Mouse extends Pausable() {
    declare enabled: boolean;
    declare mouseMoveIntersectionEnabled: boolean;
    declare mouse: Vector2;
    declare buttonsDown: Set<number>;
    declare options: MouseOptions;
    declare raycaster: Raycaster;
    declare mouseDownEvent: MouseEventPayload;
    declare mouseUpEvent: MouseEventPayload;
    declare mouseMoveEvent: MouseEventPayload;
    declare elementClickEvent: MouseEventPayload;
    declare elementDeselectEvent: MouseEventPayload;

    constructor() {
        super();

        this.enabled = false;
        this.mouseMoveIntersectionEnabled = false;
        this.mouse = new Vector2();
        this.buttonsDown = new Set();

        this.options = DEFAULT_OPTIONS;

        this.mouseDownEvent = { type: MOUSE_DOWN };
        this.mouseUpEvent = { type: MOUSE_UP };
        this.mouseMoveEvent = { type: MOUSE_MOVE };
        this.elementClickEvent = { type: ELEMENT_CLICK };
        this.elementDeselectEvent = { type: ELEMENT_DESELECT };
    }

    hasRaycaster(): boolean {
        return Boolean(this.raycaster);
    }

    createRayCaster(): void {
        if (!this.hasRaycaster()) {
            this.raycaster = new Raycaster();
            // Enable layer 1 so raycaster can pick editor-only objects (mirrors, etc.)
            this.raycaster.layers.enable(1);
            this.raycaster.setFromCamera(this.mouse, Scene.getCameraBody());
        }
    }

    enable(options: MouseOptions = {}): void {
        this.enabled = true;
        this.options = {
            ...DEFAULT_OPTIONS,
            ...options,
        };

        this.createRayCaster();

        Scene.getDOMElement().addEventListener("mousemove", this.onMouseMove);
        Scene.getDOMElement().addEventListener("mousedown", this.onMouseDown);
        document.addEventListener("mouseup", this.onMouseUp);
    }

    enableMouseMoveIntersection(): void {
        this.mouseMoveIntersectionEnabled = true;
    }

    disable(): void {
        this.enabled = false;
        this.mouseMoveIntersectionEnabled = false;
        this.options = DEFAULT_OPTIONS;
        this.buttonsDown.clear();

        document.removeEventListener("mouseup", this.onMouseUp);
        Scene.getDOMElement().removeEventListener("mousemove", this.onMouseMove);
        Scene.getDOMElement().removeEventListener("mousedown", this.onMouseDown);
    }

    getRelativeMousePosition(event: MouseEvent): MousePosition {
        const rect = Config.container().getBoundingClientRect();

        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;

        return { x, y };
    }

    normalizeMouse(x: number, y: number): void {
        const { w, h } = Config.screen();

        this.mouse.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
    }

    parseMouseEvent = (event: MouseEvent): ParsedMouseEvent => {
        const { x, y } = this.getRelativeMousePosition(event);
        this.normalizeMouse(x, y);

        return {
            x,
            y,
            normalized: { ...this.mouse },
        };
    };

    onMouseMove = (event: MouseEvent): void => {
        if (!this.enabled) return;
        event.preventDefault();

        this.mouseMoveEvent.mouse = this.parseMouseEvent(event);

        this.dispatchEvent(this.mouseMoveEvent);
    };

    onMouseUp = (event: MouseEvent): void => {
        if (!this.enabled) return;
        event.preventDefault();

        this.buttonsDown.delete(event.button);
        this.mouseUpEvent.mouse = this.parseMouseEvent(event);

        this.dispatchEvent(this.mouseUpEvent);
    };

    // isIntersectionAMeshOrSprite = (o) => !!o.object.isMesh || !!o.object.isSprite;
    parseIntersection = ({ object, face, point }: any): MouseIntersection => ({
        face,
        position: point,
        element: Universe.find(object),
    });

    elementExists = ({ element }: MouseIntersection): boolean => !!element;
    filterByTags =
        (tags: string[]) =>
        ({ element }: MouseIntersection): boolean =>
            tags.some(tag => element.hasTag(tag));

    getIntersections = (
        recursive = this.options.recursiveSearch,
        tags = this.options.selectTags,
    ): MouseIntersection[] => {
        if (this.hasRaycaster()) {
            this.raycaster.setFromCamera(this.mouse, Scene.getCameraBody());
            return this.raycaster
                .intersectObjects(Scene.getChildren(), recursive)
                .map(this.parseIntersection)
                .filter(this.elementExists)
                .filter(this.filterByTags(tags));
        }
    };

    onMouseDown = (event: MouseEvent): void => {
        if (!this.enabled) return;
        event.preventDefault();

        this.buttonsDown.add(event.button);

        const mouseEvent = this.parseMouseEvent(event);
        this.mouseDownEvent.mouse = mouseEvent;
        this.elementClickEvent.mouse = mouseEvent;

        this.dispatchEvent(this.mouseDownEvent);

        const elements = this.getIntersections();

        this.elementClickEvent.elements = elements;

        if (!elements.length) {
            this.dispatchEvent(this.elementDeselectEvent);
        } else {
            this.dispatchEvent(this.elementClickEvent);
        }
    };
}
