jest.mock("whatwg-fetch", () => ({ fetch: jest.fn() }));
// between.js (pulled in transitively via lib/easing) touches
// requestAnimationFrame at import time, which the node test env lacks.
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));
jest.mock("../../lib/location", () => ({
    getLocationHash: jest.fn(),
    setLocationHash: jest.fn(),
}));
jest.mock("../../runner/GameRunner", () => ({ register: jest.fn(() => true) }));

import RouterInstance from "../Router";
import { getLocationHash, setLocationHash } from "../../lib/location";

const Router = RouterInstance.constructor;

describe("Router.extractHashAndQuery", () => {
    beforeEach(() => {
        getLocationHash.mockReset();
        setLocationHash.mockReset();
        RouterInstance.routes = [];
    });

    test("decodes an encoded hash so it matches the raw registered route", () => {
        RouterInstance.on("/Sunny Meadow", class {});
        getLocationHash.mockReturnValue("#/Sunny%20Meadow");

        const { hash } = Router.extractHashAndQuery();

        expect(hash).toBe("/Sunny Meadow");
        expect(RouterInstance.isValidRoute(hash)).toBe(true);
    });

    test("still parses the query string from an encoded hash", () => {
        getLocationHash.mockReturnValue("#/Sunny%20Meadow?difficulty=hard&lives=3");

        const { hash, query } = Router.extractHashAndQuery();

        expect(hash).toBe("/Sunny Meadow");
        expect(query).toEqual({ difficulty: "hard", lives: "3" });
    });

    test("route decoding leaves the query string untouched (query decoding is unchanged)", () => {
        getLocationHash.mockReturnValue("#/Sunny%20Meadow?x=a%26b");

        const { hash, query } = Router.extractHashAndQuery();

        expect(hash).toBe("/Sunny Meadow");
        expect(query).toEqual({ x: "a%26b" });
    });

    test("leaves plain hashes untouched", () => {
        getLocationHash.mockReturnValue("#/");

        const { hash, query } = Router.extractHashAndQuery();

        expect(hash).toBe("/");
        expect(query).toEqual({});
    });

    test.each(["/Sunny Meadow", "/100% Done", "/Café", "/What?", "/Level #2"])(
        "round-trips %s through goTo and the browser's location.hash",
        route => {
            RouterInstance.goTo(route);
            const [writtenHash, writtenQuery] = setLocationHash.mock.calls[0];

            const url = new URL("http://x/");
            url.hash = `${writtenHash}${writtenQuery}`;
            getLocationHash.mockReturnValue(url.hash);

            expect(Router.extractHashAndQuery().hash).toBe(route);
        },
    );
});

describe("Router loading screen", () => {
    const GameRunner = require("../../runner/GameRunner");
    const Assets = require("../../core/Assets").default;
    const UI = require("../../ui");

    let resolveStart;

    beforeEach(() => {
        getLocationHash.mockReset();
        getLocationHash.mockReturnValue("#/home");
        RouterInstance.routes = ["/home"];
        const level = {};
        GameRunner.start = jest.fn(
            () =>
                new Promise(resolve => {
                    resolveStart = () => resolve(level);
                }),
        );
        jest.spyOn(Assets, "load").mockResolvedValue();
        jest.spyOn(Assets, "setCurrentLevel").mockImplementation(() => {});
        if (UI.isLoadingScreenVisible()) UI.removeLoadingScreen();
    });

    afterEach(() => jest.restoreAllMocks());

    test("is visible from handleHashChange until the level resolves, then hidden", async () => {
        expect(UI.isLoadingScreenVisible()).toBe(false);

        const pending = RouterInstance.handleHashChange();
        expect(UI.isLoadingScreenVisible()).toBe(true);

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        expect(GameRunner.start).toHaveBeenCalled();
        expect(UI.isLoadingScreenVisible()).toBe(true);

        resolveStart();
        await pending;
        expect(UI.isLoadingScreenVisible()).toBe(false);
    });
});

describe("Router fonts", () => {
    const GameRunner = require("../../runner/GameRunner");
    const Assets = require("../../core/Assets").default;
    const Fonts = require("../../ui/hud/fonts").default;
    const Config = require("../../core/config").default;
    const Features = require("../../lib/features").default;
    const UI = require("../../ui");

    const defer = () => {
        let resolve;
        const promise = new Promise(r => (resolve = r));
        return { promise, resolve };
    };
    const ticks = async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve();
    };

    beforeEach(() => {
        getLocationHash.mockReset();
        getLocationHash.mockReturnValue("#/home");
        RouterInstance.routes = ["/home"];
        GameRunner.start = jest.fn(() => Promise.resolve({}));
        jest.spyOn(Assets, "setCurrentLevel").mockImplementation(() => {});
        jest.spyOn(Assets, "setAssets").mockImplementation(() => {});
        jest.spyOn(Features, "setUpPolyfills").mockImplementation(() => {});
        jest.spyOn(Features, "checkSupportedFeatures").mockResolvedValue();
        jest.spyOn(UI, "mount").mockImplementation(() => {});
        if (UI.isLoadingScreenVisible()) UI.removeLoadingScreen();
    });

    afterEach(() => jest.restoreAllMocks());

    test("S4: GameRunner.start waits for both the assets and the fonts", async () => {
        const assets = defer();
        const fonts = defer();
        jest.spyOn(Assets, "load").mockReturnValue(assets.promise);
        jest.spyOn(Fonts, "whenReady").mockReturnValue(fonts.promise);

        const pending = RouterInstance.startLevel();

        assets.resolve();
        await ticks();
        expect(GameRunner.start).not.toHaveBeenCalled();

        fonts.resolve();
        await pending;
        expect(GameRunner.start).toHaveBeenCalledTimes(1);
    });

    test("S4: GameRunner.start waits for the assets when the fonts are already ready", async () => {
        const assets = defer();
        jest.spyOn(Assets, "load").mockReturnValue(assets.promise);
        jest.spyOn(Fonts, "whenReady").mockResolvedValue();

        const pending = RouterInstance.startLevel();
        await ticks();
        expect(GameRunner.start).not.toHaveBeenCalled();

        assets.resolve();
        await pending;
        expect(GameRunner.start).toHaveBeenCalledTimes(1);
    });

    test("S5: start begins loading the fonts synchronously, after the config is set", () => {
        const order = [];
        jest.spyOn(Config, "setConfig").mockImplementation(() => order.push("config"));
        jest.spyOn(Config, "setContainer").mockImplementation(() => {});
        jest.spyOn(RouterInstance, "setGlobalWindowEventsListeners").mockImplementation(() => {});
        jest.spyOn(Fonts, "start").mockImplementation(() => order.push("fonts"));
        jest.spyOn(Assets, "load").mockImplementation(() => {
            order.push("assets");
            return new Promise(() => {});
        });

        RouterInstance.start({});

        expect(order.slice(0, 2)).toEqual(["config", "fonts"]);
    });
});
