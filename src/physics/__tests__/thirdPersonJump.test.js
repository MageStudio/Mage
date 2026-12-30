jest.mock("three", () => {
    const three = require("../../../__mocks__/three");
    return { ...three, Raycaster: class Raycaster {} };
});
jest.mock("../../core/Scene", () => ({ getChildren: jest.fn(() => []) }));
jest.mock("worker:./worker", () => ({ __esModule: true, default: class {} }), { virtual: true });

import ThirdPersonControl from "../../controls/ThirdPersonControl";
import Physics from "../index";

const SPACE = { keyCode: 32 };

describe("ThirdPersonControl jumping with the grounded reading", () => {
    let control;
    let grounded;

    // One frame of the control as the engine runs it: physics reports, the control reads.
    const frame = state => {
        grounded = state.grounded;
        control.physicsUpdate();
    };
    const press = () => {
        control.onKeyDown(SPACE);
    };
    const release = () => {
        control.onKeyUp(SPACE);
    };

    beforeEach(() => {
        const character = {
            getPhysicsState: key => (key === "grounded" ? grounded : undefined),
            getBody: () => ({ quaternion: { set: jest.fn() }, updateMatrixWorld: jest.fn() }),
        };
        control = new ThirdPersonControl(
            {},
            { addEventListener: jest.fn() },
            {
                target: character,
                physicsEnabled: true,
                jumpSpeed: 13,
            },
        );
        jest.spyOn(control, "hasPhysicsEnabled").mockReturnValue(true);
        jest.spyOn(Physics, "hasElement").mockReturnValue(true);
        control.canJump = true;
    });

    afterEach(() => jest.restoreAllMocks());

    it("S4: allows one jump per press, and only after landing", () => {
        const jumps = [];
        const countJump = () => {
            jumps.push(control.wantsJump);
            control.wantsJump = false;
        };

        // Standing on the ground.
        frame({ grounded: true });
        press();
        countJump();
        // The jump is applied: the reading says the player has left the ground, also at the top.
        frame({ grounded: false });
        release();
        frame({ grounded: false });
        press();
        countJump();
        release();
        frame({ grounded: false });
        press();
        countJump();
        release();

        expect(jumps).toEqual([true, false, false]);

        // Landing allows the next jump, once per press.
        frame({ grounded: true });
        press();
        countJump();
        expect(jumps.at(-1)).toBe(true);
    });

    it("does not allow a jump while the key is still held after landing", () => {
        frame({ grounded: true });
        press();
        control.wantsJump = false;
        frame({ grounded: false });
        // Landed with the key held down.
        frame({ grounded: true });
        press();
        expect(control.wantsJump).toBe(false);
    });
});
