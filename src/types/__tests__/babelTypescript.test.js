const babel = require("@babel/core");

const configFile = require.resolve("../../../babel.config.js");
const filename = require.resolve("../ambient.d.ts").replace(/ambient\.d\.ts$/, "snippet.ts");

const SNIPPET = `
import type { Foo } from "./foo";

interface Options { size: number }

export class Parent {
    constructor() {
        this.x = 42;
    }
}

export class Child extends Parent {
    declare x: number;

    double(factor: number): number {
        return (this.x as number) * factor;
    }
}

export const cast = (value: unknown): number => value as number;
export const generic = <T,>(value: T): T => value;
export const typeOnly: Foo | undefined = undefined;
`;

const compile = envName =>
    babel.transformSync(SNIPPET, {
        configFile,
        filename,
        envName,
        babelrc: false,
        // evaluate as CommonJS regardless of the environment's module settings
        plugins: ["@babel/plugin-transform-modules-commonjs"],
    }).code;

const evaluate = code => {
    const module = { exports: {} };
    new Function("module", "exports", "require", code)(module, module.exports, () => ({}));
    return module.exports;
};

describe.each(["test", "development"])("babel typescript support (%s env)", envName => {
    let code;

    beforeAll(() => {
        code = compile(envName);
    });

    it("S2: compiles import type, interfaces and as casts away", () => {
        expect(code).not.toMatch(/import type/);
        expect(code).not.toMatch(/\bas number\b/);
        expect(code).not.toMatch(/interface Options/);
    });

    it("S2: a declare field does not reset the value set by the parent constructor", () => {
        const { Child } = evaluate(code);
        const child = new Child();

        expect(child.x).toBe(42);
        expect(child.double(2)).toBe(84);
    });

    it("S2: as casts and generic arrow functions evaluate", () => {
        const { cast, generic } = evaluate(code);

        expect(cast(7)).toBe(7);
        expect(generic("a")).toBe("a");
    });
});
