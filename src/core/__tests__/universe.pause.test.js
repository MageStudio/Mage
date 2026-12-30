import { Universe } from "../universe";

describe("Universe pause hooks", () => {
    test("onPause and onResume walk every element in reality", () => {
        const universe = new Universe();
        const a = { onPause: jest.fn(), onResume: jest.fn() };
        const b = { onPause: jest.fn(), onResume: jest.fn() };
        universe.reality = { a, b };

        universe.onPause();
        universe.onResume();

        expect(a.onPause).toHaveBeenCalledTimes(1);
        expect(b.onPause).toHaveBeenCalledTimes(1);
        expect(a.onResume).toHaveBeenCalledTimes(1);
        expect(b.onResume).toHaveBeenCalledTimes(1);
    });
});

describe("Universe passes when an element is disposed mid-pass", () => {
    test.each(["update", "onPhysicsUpdate", "onPause", "onResume"])(
        "%s skips an entity removed by an earlier script",
        method => {
            const universe = new Universe();
            const b = { [method]: jest.fn() };
            const a = {
                [method]: jest.fn(() => universe.remove("b")),
            };
            universe.reality = { a, b };

            expect(() => universe[method](16)).not.toThrow();
            expect(a[method]).toHaveBeenCalledTimes(1);
            expect(b[method]).not.toHaveBeenCalled();
        },
    );
});
