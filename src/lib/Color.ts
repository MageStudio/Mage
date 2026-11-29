import { Color as THREEColor } from "three";

export default class Color {
    declare color: THREEColor;

    static randomColor(asNumber = false): string | number {
        const letters = "0123456789ABCDEF".split("");
        let color = "";
        for (let i = 0; i < 6; i++) {
            color += letters[Math.floor(Math.random() * 16)];
        }
        return asNumber ? Number(`0x${color}`) : `#${color}`;
    }

    static componentToHex(c: number): string {
        const hex = c.toString(16);
        return hex.length == 1 ? "0" + hex : hex;
    }

    static gbToHex(r: number, g: number, b: number): string {
        return "0x" + Color.componentToHex(r) + Color.componentToHex(g) + Color.componentToHex(b);
    }

    static getIntValueFromHex(hex: string): number {
        return parseInt(hex, 16);
    }

    constructor(color?: THREEColor | string | number) {
        // TODO: rename this property to be `value`
        this.color = new THREEColor(color);
    }

    getColor(): THREEColor {
        return this.color;
    }
}
