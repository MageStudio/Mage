import { installFakeAmmo } from "./fakeAmmo";

jest.mock("../world", () => ({
    __esModule: true,
    default: { addRigidBody: jest.fn(), addElement: jest.fn(), getElement: jest.fn() },
}));
jest.mock("../lib/dispatcher", () => ({ __esModule: true, default: {} }));

import world from "../world";
import { setPosition } from "../elements";

describe("setPosition", () => {
    it("moves the body's own transform, so the rotation is kept", () => {
        installFakeAmmo();
        const ownTransform = { setOrigin: jest.fn() };
        const body = {
            isStaticObject: () => false,
            getWorldTransform: () => ownTransform,
            setWorldTransform: jest.fn(),
            getMotionState: () => ({ setWorldTransform: jest.fn() }),
        };
        world.getElement.mockReturnValue({ body });

        setPosition({ uuid: "a", position: { x: 1, y: 2, z: 3 } });

        expect(ownTransform.setOrigin).toHaveBeenCalledTimes(1);
        expect(body.setWorldTransform).toHaveBeenCalledWith(ownTransform);
    });
});
