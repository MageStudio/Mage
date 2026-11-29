import { removeFirst } from "./strings";

export const isClassname = (word: string): boolean => word.startsWith(".");

export const isId = (word: string): boolean => word.startsWith("#");

export const DEFAULT_FULL_SIZE_STYLE = {
    position: "absolute",
    height: "100%",
    width: "100%",
    margin: "0",
};

export const getOrCreateElement = (
    selector: string,
    type?: string,
    style?: Record<string, string>,
): Element | HTMLElement =>
    document.querySelector(selector) || createElementFromSelector(selector, type, style);

export const removeElement = (selector: string): void => document.querySelector(selector).remove();

export const createElementFromSelector = (
    selector: string,
    type = "div",
    style: Record<string, string> = DEFAULT_FULL_SIZE_STYLE,
): HTMLElement => {
    const element = document.createElement(type);

    Object.keys(style).forEach(property => {
        element.style.setProperty(property, style[property]);
    });

    if (isClassname(selector)) {
        element.className = removeFirst(selector);
    } else if (isId(selector)) {
        element.id = removeFirst(selector);
    }

    return element;
};
