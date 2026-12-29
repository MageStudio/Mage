import EffectComposer from "../passes/EffectComposer";
import ShaderPass from "../passes/ShaderPass";
import CopyShader from "../shaders/CopyShader";
import Pass from "../passes/Pass";
import BloomPass from "../BloomPass";

const makeRenderer = () => {
    const renderer = {
        autoClear: true,
        target: undefined,
        draws: [],
        state: { buffers: { stencil: { setTest: jest.fn() } } },
        getSize: v => Object.assign(v, { width: 64, height: 64 }),
        getPixelRatio: () => 1,
        getRenderTarget: () => null,
        getContext: () => ({}),
        setRenderTarget: t => {
            renderer.target = t;
        },
        clear: jest.fn(),
        render: scene => {
            renderer.draws.push({ target: renderer.target, material: scene.material });
        },
    };
    return renderer;
};

// Stands in for a scene pass: leaves the picture in readBuffer without swapping.
class ScenePass extends Pass {
    constructor() {
        super();
        this.needsSwap = false;
    }
    render(renderer, writeBuffer, readBuffer) {
        renderer.setRenderTarget(readBuffer);
        renderer.draws.push({ target: readBuffer, material: "scene" });
    }
}

const setup = build => {
    const renderer = makeRenderer();
    const composer = new EffectComposer(renderer);
    const bloom = new BloomPass({});
    build(composer, bloom);
    composer.render(0.016);
    return { renderer, composer, bloom };
};

const lastDraw = renderer => renderer.draws[renderer.draws.length - 1];

describe("BloomPass inside EffectComposer", () => {
    it("alone: the final draw goes to the screen", () => {
        const { renderer } = setup((c, b) => c.addPass(b));
        expect(lastDraw(renderer).target).toBeNull();
    });

    it("last, after a scene pass: the final draw goes to the screen", () => {
        const { renderer } = setup((c, b) => {
            c.addPass(new ScenePass());
            c.addPass(b);
        });
        expect(lastDraw(renderer).target).toBeNull();
    });

    it("last, with a disabled pass after it: the final draw goes to the screen", () => {
        const { renderer } = setup((c, b) => {
            c.addPass(new ScenePass());
            c.addPass(b);
            const off = new ShaderPass(CopyShader);
            off.enabled = false;
            c.addPass(off);
        });
        expect(lastDraw(renderer).target).toBeNull();
    });

    it("screen draw shows the picture with the blur added, not only the blur", () => {
        const { renderer, composer, bloom } = setup((c, b) => {
            c.addPass(new ScenePass());
            c.addPass(b);
        });
        const screen = renderer.draws.filter(d => d.target === null);
        // plain copy of the blended read buffer; the blur was added into it earlier
        expect(screen).toHaveLength(1);
        expect(screen[0].material.blending).not.toBe(bloom.materialCopy.blending);
        expect(screen[0].material.uniforms.tDiffuse.value).toBe(composer.readBuffer.texture);
        const blurIntoBuffer = renderer.draws.filter(
            d => d.material === bloom.materialCopy && d.target === composer.readBuffer,
        );
        expect(blurIntoBuffer).toHaveLength(1);
    });

    it("first, followed by another pass: draws into the buffer and does not touch the screen", () => {
        const { renderer, bloom } = setup((c, b) => {
            c.addPass(b);
            c.addPass(new ShaderPass(CopyShader));
        });
        const bloomDraws = renderer.draws.filter(
            d => d.material === bloom.materialCopy && d.target !== null,
        );
        expect(bloomDraws).toHaveLength(1);
        // only the trailing pass reaches the screen
        expect(renderer.draws.filter(d => d.target === null)).toHaveLength(1);
        expect(lastDraw(renderer).target).toBeNull();
    });

    it("not last: nothing is drawn to the screen by Bloom", () => {
        const { renderer } = setup((c, b) => {
            c.addPass(b);
            c.addPass(new ScenePass());
        });
        expect(renderer.draws.filter(d => d.target === null)).toHaveLength(0);
    });
});
