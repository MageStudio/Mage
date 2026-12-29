import BloomPass from "../BloomPass";

const makeRenderer = (autoClear = true) => {
    const seen = [];
    const renderer = {
        autoClear,
        state: { buffers: { stencil: { setTest: jest.fn() } } },
        setRenderTarget: jest.fn(),
        clear: jest.fn(),
        render: jest.fn(() => seen.push(renderer.autoClear)),
    };
    renderer.seen = seen;
    return renderer;
};

const buffer = () => ({ texture: {} });

describe("BloomPass.render autoClear", () => {
    it.each([true, false])("leaves autoClear=%s as it was after the pass", initial => {
        const renderer = makeRenderer(initial);
        new BloomPass({}).render(renderer, buffer(), buffer());
        expect(renderer.autoClear).toBe(initial);
    });

    it("draws the final additive blur into the read buffer without auto clearing", () => {
        const renderer = makeRenderer(true);
        new BloomPass({}).render(renderer, buffer(), buffer());
        // last fullscreen draw is the additive copy onto the scene picture
        expect(renderer.seen[renderer.seen.length - 1]).toBe(false);
    });

    it("restores autoClear when rendering throws", () => {
        const renderer = makeRenderer(true);
        renderer.render.mockImplementation(() => {
            throw new Error("boom");
        });
        expect(() => new BloomPass({}).render(renderer, buffer(), buffer())).toThrow("boom");
        expect(renderer.autoClear).toBe(true);
    });
});
