jest.mock("../lib/dispatcher", () => ({
    __esModule: true,
    default: { sendPhysicsUpdate: jest.fn() },
}));
jest.mock("../elements", () => ({ handleElementUpdate: jest.fn() }));
jest.mock("../player", () => ({ handlePlayerUpdate: jest.fn() }));
jest.mock("../vehicles", () => ({ handleVehicleUpdate: jest.fn() }));

import { TYPES } from "../../constants";

let World;

beforeAll(() => {
    global.self = global;
    global.requestAnimationFrame = () => 1;
    World = require("../world").World;
});

describe("World.updateBodyState pending one-shots", () => {
    let world;

    beforeEach(() => {
        world = new World();
        world.elements = {
            player: { type: TYPES.PLAYER, state: { speed: 5 } },
            vehicle: { type: TYPES.VEHICLE, state: {} },
        };
    });

    const send = (uuid, state) => world.updateBodyState({ uuid, state });

    it("S6 keeps a jump when a state with jump: false follows before the next step", () => {
        send("player", { jump: true, jumpSpeed: 8 });
        send("player", { jump: false, speed: 6 });

        expect(world.elements.player.state).toMatchObject({ jump: true, jumpSpeed: 8, speed: 6 });
    });

    it("S6 keeps a jumpCut when a state without it follows", () => {
        send("player", { jumpCut: 0.45 });
        send("player", { speed: 6 });

        expect(world.elements.player.state.jumpCut).toBe(0.45);
        expect(world.elements.player.state.speed).toBe(6);
    });

    it("lets a newer jumpCut replace the pending one", () => {
        send("player", { jumpCut: 0.45 });
        send("player", { jumpCut: 0.3 });

        expect(world.elements.player.state.jumpCut).toBe(0.3);
    });

    it("does not keep one-shots for vehicles", () => {
        send("vehicle", { jump: true });
        send("vehicle", { jump: false });

        expect(world.elements.vehicle.state.jump).toBe(false);
    });

    it("ignores unknown elements", () => {
        expect(() => send("nope", { jump: true })).not.toThrow();
    });
});
