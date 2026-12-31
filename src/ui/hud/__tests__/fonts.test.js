/** @jest-environment jsdom */
import Fonts from "../fonts";
import Config from "../../../core/config";

class FakeFontFace {
    static instances = [];

    constructor(family, source, descriptors) {
        this.family = family;
        this.source = source;
        this.descriptors = descriptors;
        this.settle = {};
        this.loadPromise = new Promise((resolve, reject) => {
            this.settle = { resolve: () => resolve(this), reject };
        });
        FakeFontFace.instances.push(this);
    }

    load() {
        return this.loadPromise;
    }
}

const setFonts = fonts => {
    Config.config.common.fonts = fonts;
};

beforeEach(() => {
    jest.useFakeTimers();
    FakeFontFace.instances = [];
    global.FontFace = FakeFontFace;
    document.fonts = { add: jest.fn() };
    Fonts.reset();
    setFonts(undefined);
    window.MAGE_ASSETS_BASE_URL = "";
});

beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    jest.useRealTimers();
    delete global.FontFace;
    delete document.fonts;
    jest.restoreAllMocks();
});

const flush = async () => {
    for (let i = 0; i < 5; i++) {
        await Promise.resolve();
    }
};

test("S10: with no config.fonts whenReady resolves at once and nothing is created", async () => {
    Fonts.start();

    await expect(Fonts.whenReady()).resolves.toBeUndefined();
    expect(FakeFontFace.instances).toHaveLength(0);
});

test("S10: whenReady resolves before start is called", async () => {
    await expect(Fonts.whenReady()).resolves.toBeUndefined();
});

test("S5: creates every FontFace with weight 1 1000 and loads it before adding", async () => {
    setFonts({ Fredoka: { path: "fonts/Fredoka.woff2" } });
    Fonts.start();

    const [face] = FakeFontFace.instances;
    expect(face.family).toBe("Fredoka");
    expect(face.descriptors).toEqual({ weight: "1 1000" });
    expect(document.fonts.add).not.toHaveBeenCalled();

    face.settle.resolve();
    await Fonts.whenReady();

    expect(document.fonts.add).toHaveBeenCalledWith(face);
});

test("S5: encodes each path segment and quotes the url", () => {
    setFonts({ A: { path: 'fonts/My font #1 "x".woff2' } });
    Fonts.start();

    expect(FakeFontFace.instances[0].source).toBe('url("fonts/My%20font%20%231%20%22x%22.woff2")');
});

test("S5: resolves against MAGE_ASSETS_BASE_URL", () => {
    window.MAGE_ASSETS_BASE_URL = "https://cdn.test/base";
    setFonts({ A: { path: "fonts/a b.woff2" } });
    Fonts.start();

    expect(FakeFontFace.instances[0].source).toBe('url("https://cdn.test/base/fonts/a%20b.woff2")');
});

test("S5: whenReady resolves 3000 ms after start when a font never settles", async () => {
    setFonts({ A: { path: "fonts/a.woff2" } });
    Fonts.start();

    let done = false;
    Fonts.whenReady().then(() => (done = true));

    jest.advanceTimersByTime(2999);
    await flush();
    expect(done).toBe(false);

    jest.advanceTimersByTime(1);
    await flush();
    expect(done).toBe(true);
});

test("S4: a font finishing after the limit is never added", async () => {
    setFonts({ A: { path: "fonts/a.woff2" } });
    Fonts.start();

    jest.advanceTimersByTime(3000);
    await Fonts.whenReady();

    FakeFontFace.instances[0].settle.resolve();
    await flush();

    expect(document.fonts.add).not.toHaveBeenCalled();
});

test("S5: a failing font is warned about and skipped, the others still apply", async () => {
    const warn = console.warn;
    warn.mockClear();
    setFonts({ Bad: { path: "fonts/bad.woff2" }, Good: { path: "fonts/good.woff2" } });
    Fonts.start();

    const [bad, good] = FakeFontFace.instances;
    bad.settle.reject(new Error("nope"));
    good.settle.resolve();

    await expect(Fonts.whenReady()).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("Bad");
    expect(document.fonts.add).toHaveBeenCalledTimes(1);
    expect(document.fonts.add).toHaveBeenCalledWith(good);
});

test("S5: does not throw where FontFace or document.fonts is missing", async () => {
    setFonts({ A: { path: "fonts/a.woff2" } });

    delete global.FontFace;
    expect(() => Fonts.start()).not.toThrow();
    await expect(Fonts.whenReady()).resolves.toBeUndefined();

    global.FontFace = FakeFontFace;
    delete document.fonts;
    Fonts.reset();
    expect(() => Fonts.start()).not.toThrow();
    await expect(Fonts.whenReady()).resolves.toBeUndefined();
});

test("S5: a font that fails after the limit warns only once", async () => {
    setFonts({ A: { path: "fonts/a.woff2" } });
    Fonts.start();

    jest.advanceTimersByTime(3000);
    await Fonts.whenReady();
    FakeFontFace.instances[0].settle.reject(new Error("late"));
    await flush();

    expect(console.warn).toHaveBeenCalledTimes(1);
});

test("S5: absolute and root-relative paths cannot break the quoted url", () => {
    setFonts({
        A: { path: '/fonts/a b#1"x".woff2' },
        B: { path: 'https://cdn.test/f/a b#1"x".woff2' },
    });
    Fonts.start();

    expect(FakeFontFace.instances[0].source).toBe('url("/fonts/a%20b%231%22x%22.woff2")');
    expect(FakeFontFace.instances[1].source).toBe(
        'url("https://cdn.test/f/a%20b%231%22x%22.woff2")',
    );
});
