import { Analytics } from "../index";

const makeReceiver = () => {
    const events = [];
    const receiver = jest.fn(e => events.push(e));
    return { events, receiver };
};

describe("analytics.track", () => {
    let analytics;
    let warn;

    beforeEach(() => {
        analytics = new Analytics();
        warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        warn.mockRestore();
    });

    it("gives the receiver name, properties, time and path", () => {
        const { events, receiver } = makeReceiver();
        analytics.setReceiver(receiver);
        analytics._setPath("/Cave");
        jest.spyOn(Date, "now").mockReturnValue(1234);

        analytics.track("boss_defeated", { hp: 3, name: "x", won: true });

        expect(events).toEqual([
            {
                name: "boss_defeated",
                properties: { hp: 3, name: "x", won: true },
                time: 1234,
                path: "/Cave",
            },
        ]);
        Date.now.mockRestore();
    });

    it("sends an event with no properties as an empty object", () => {
        const { events, receiver } = makeReceiver();
        analytics.setReceiver(receiver);
        analytics.track("a");
        expect(events[0].properties).toEqual({});
    });

    it("never throws", () => {
        const { receiver } = makeReceiver();
        analytics.setReceiver(receiver);
        const bad = {
            get boom() {
                throw new Error("nope");
            },
        };
        expect(() => analytics.track()).not.toThrow();
        expect(() => analytics.track(undefined, { a: 1 })).not.toThrow();
        expect(() => analytics.track("ok", bad)).not.toThrow();
        expect(() =>
            analytics.track(
                "ok",
                new Proxy(
                    {},
                    {
                        ownKeys: () => {
                            throw new Error("x");
                        },
                    },
                ),
            ),
        ).not.toThrow();
        expect(receiver).not.toHaveBeenCalled();

        analytics.setReceiver(() => {
            throw new Error("receiver");
        });
        expect(() => analytics.track("ok")).not.toThrow();
    });

    it("keeps delivering after a receiver throws", () => {
        let calls = 0;
        analytics.setReceiver(() => {
            calls++;
            throw new Error("receiver");
        });
        analytics.track("a");
        analytics.track("b");
        expect(calls).toBe(2);
    });

    it("sends nothing for an empty name, a long name or a mage. name", () => {
        const { receiver } = makeReceiver();
        analytics.setReceiver(receiver);
        analytics.track("");
        analytics.track("   ");
        analytics.track("a".repeat(51));
        analytics.track("mage.level_left");
        analytics.track(5);
        expect(receiver).not.toHaveBeenCalled();
        analytics.track("a".repeat(50));
        expect(receiver).toHaveBeenCalledTimes(1);
    });

    it("drops values that are not finite numbers, text or booleans, with one warning", () => {
        const { events, receiver } = makeReceiver();
        analytics.setReceiver(receiver);
        analytics.track("a", {
            ok: 1,
            nan: NaN,
            inf: Infinity,
            obj: {},
            nul: null,
            und: undefined,
            fn: () => 1,
            arr: [1],
        });
        analytics.track("b", { obj: {} });
        expect(events[0].properties).toEqual({ ok: 1 });
        expect(events[1].properties).toEqual({});
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it("keeps at most 10 properties, drops long names and cuts text to 100", () => {
        const { events, receiver } = makeReceiver();
        analytics.setReceiver(receiver);
        const props = { ["n".repeat(51)]: 1, long: "x".repeat(150) };
        for (let i = 0; i < 12; i++) props[`p${i}`] = i;
        analytics.track("a", props);
        const sent = events[0].properties;
        expect(Object.keys(sent)).toHaveLength(10);
        expect(sent["n".repeat(51)]).toBeUndefined();
        expect(sent.long).toHaveLength(100);
        expect(sent.p8).toBe(8);
        expect(sent.p9).toBeUndefined();
    });

    describe("with no receiver", () => {
        it("sends and logs nothing", () => {
            analytics.track("a", { bad: {} });
            expect(warn).not.toHaveBeenCalled();
        });

        it("holds the first 100 events and delivers them in order", () => {
            for (let i = 0; i < 105; i++) analytics.track("e", { i });
            const { events, receiver } = makeReceiver();
            analytics.setReceiver(receiver);
            expect(events).toHaveLength(100);
            expect(events.map(e => e.properties.i)).toEqual([...Array(100).keys()]);
            analytics.track("e", { i: 200 });
            expect(events).toHaveLength(101);
        });

        it("keeps the path and time from when the event was tracked", () => {
            jest.spyOn(Date, "now").mockReturnValue(10);
            analytics._setPath("/A");
            analytics.track("a");
            analytics._setPath("/B");
            const { events, receiver } = makeReceiver();
            analytics.setReceiver(receiver);
            expect(events[0]).toMatchObject({ path: "/A", time: 10 });
            Date.now.mockRestore();
        });

        it("warns about a dropped value only when the held event is delivered", () => {
            analytics.track("a", { bad: {} });
            expect(warn).not.toHaveBeenCalled();
            analytics.setReceiver(() => {});
            expect(warn).toHaveBeenCalledTimes(1);
        });

        it("holds nothing once setReceiver(null) was called before any event", () => {
            analytics.setReceiver(null);
            analytics.track("a");
            const { events, receiver } = makeReceiver();
            analytics.setReceiver(receiver);
            expect(events).toHaveLength(1);
        });
    });
});

describe("analytics level events", () => {
    let analytics;
    let now;
    let events;

    beforeEach(() => {
        now = 0;
        jest.spyOn(Date, "now").mockImplementation(() => now);
        analytics = new Analytics();
        const r = makeReceiver();
        events = r.events;
        analytics.setReceiver(r.receiver);
    });

    afterEach(() => {
        Date.now.mockRestore();
    });

    it("reports S1: one left for level 1, two restarts for level 2", () => {
        analytics._levelReady("/");
        now = 10000;
        analytics._levelLeft("/Two");
        analytics._levelReady("/Two");
        now = 15000;
        analytics._levelRestarted();
        analytics._levelReady("/Two");
        now = 18000;
        analytics._levelRestarted();
        analytics._levelReady("/Two");

        const names = events.map(e => [e.name, e.path]);
        expect(names).toEqual([
            ["mage.level_started", "/"],
            ["mage.level_left", "/"],
            ["mage.level_started", "/Two"],
            ["mage.level_restarted", "/Two"],
            ["mage.level_started", "/Two"],
            ["mage.level_restarted", "/Two"],
            ["mage.level_started", "/Two"],
        ]);
        expect(events[1].properties).toEqual({ next_level: "/Two", seconds: 10 });
        expect(events[3].properties).toEqual({ seconds: 5 });
        expect(events[5].properties).toEqual({ seconds: 3 });
    });

    it("sends level_started with the previous level only when there is one", () => {
        analytics._levelReady("/");
        analytics._levelLeft("/Cave");
        analytics._levelReady("/Cave");
        expect(events[0].properties).toEqual({});
        expect(events[2].properties).toEqual({ previous_level: "/" });
    });

    it("leaves paused time out of the seconds", () => {
        analytics._levelReady("/");
        now = 4000;
        analytics._setPaused(true);
        now = 100000;
        analytics._setPaused(false);
        now = 102000;
        analytics._levelRestarted();
        expect(events.at(-1).properties.seconds).toBe(6);
    });

    it("leaves hidden-tab time out of the seconds", () => {
        analytics._levelReady("/");
        now = 1000;
        analytics._setHidden(true);
        now = 50000;
        analytics._setHidden(false);
        now = 52000;
        analytics._levelRestarted();
        expect(events.at(-1).properties.seconds).toBe(3);
    });

    it("counts nothing while paused and hidden, until both end", () => {
        analytics._levelReady("/");
        analytics._setPaused(true);
        analytics._setHidden(true);
        now = 5000;
        analytics._setPaused(false);
        now = 9000;
        analytics._setHidden(false);
        now = 10000;
        analytics._levelRestarted();
        expect(events.at(-1).properties.seconds).toBe(1);
    });

    it("starts a level's clock stopped when the page is already hidden", () => {
        analytics._setHidden(true);
        analytics._levelReady("/");
        now = 5000;
        analytics._setHidden(false);
        now = 6000;
        analytics._levelRestarted();
        expect(events.at(-1).properties.seconds).toBe(1);
    });

    it("sends no left or restarted when no level is ready", () => {
        analytics._levelLeft("/x");
        analytics._levelRestarted();
        expect(events).toHaveLength(0);
    });

    it("never sends the play page's game events", () => {
        analytics._levelReady("/");
        analytics._levelLeft("/b");
        analytics._levelRestarted();
        const names = events.map(e => e.name);
        expect(names).not.toContain("mage.game_opened");
        expect(names).not.toContain("mage.game_started");
        expect(names).not.toContain("mage.game_ended");
    });

    it("sets the path for track calls made after _setPath", () => {
        analytics._levelReady("/");
        analytics._setPath("/Next");
        analytics.track("in_create");
        expect(events.at(-1).path).toBe("/Next");
    });
});
