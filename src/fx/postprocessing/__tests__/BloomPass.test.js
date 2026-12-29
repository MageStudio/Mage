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

describe("BloomPass.render to screen", () => {
    const run = renderToScreen => {
        const renderer = makeRenderer(true);
        const pass = new BloomPass({ renderToScreen });
        const draws = [];
        let target;
        renderer.setRenderTarget = jest.fn(t => {
            target = t;
        });
        renderer.render = jest.fn(() => {
            draws.push({
                target,
                material: pass.fsQuad.material,
                tDiffuse: pass.fsQuad.material.uniforms.tDiffuse.value,
            });
        });
        const read = buffer();
        pass.render(renderer, buffer(), read);
        return { pass, draws, read };
    };

    it("draws the scene and then the additive blur into the canvas when it is the last pass", () => {
        const { pass, draws, read } = run(true);
        const screen = draws.filter(d => d.target === null);
        expect(screen).toHaveLength(2);
        // first the scene picture, replacing whatever the canvas holds
        expect(screen[0].tDiffuse).toBe(read.texture);
        expect(screen[0].material.blending).not.toBe(pass.materialCopy.blending);
        // then the blur added on top
        expect(screen[1].material).toBe(pass.materialCopy);
        expect(screen[1].tDiffuse).toBe(pass.renderTargetY.texture);
    });

    it("does not draw into the canvas when it is not the last pass", () => {
        const { draws, read } = run(false);
        expect(draws.some(d => d.target === null)).toBe(false);
        expect(draws[draws.length - 1].target).toBe(read);
    });
});
