import { installFakeAmmo } from "./fakeAmmo";

jest.mock("../world", () => ({
    __esModule: true,
    default: { addRigidBody: jest.fn(), addElement: jest.fn() },
}));
jest.mock("../lib/dispatcher", () => ({
    __esModule: true,
    default: { sendBodyUpdate: jest.fn() },
}));

import { addPlayer } from "../player";

// A Bullet capsule is `cylinderHeight` plus a cap of `radius` at each end.
const capsuleFor = ({ width, height }) => {
    const Ammo = installFakeAmmo();
    addPlayer({ uuid: "player", width, height, position: { x: 0, y: 0, z: 0 }, mass: 1 });
    const [radius, cylinderHeight] = [...Ammo.live].find(
        ({ __type }) => __type === "btCapsuleShape",
    ).__args;
    return { radius, totalHeight: cylinderHeight + 2 * radius };
};

describe("addPlayer", () => {
    it("makes a capsule as tall and as wide as the player", () => {
        const { radius, totalHeight } = capsuleFor({ width: 0.8, height: 1.8 });

        expect(radius).toBeCloseTo(0.4);
        expect(totalHeight).toBeCloseTo(1.8);
    });

    it("never makes the capsule taller than a player that is wider than it is tall", () => {
        const { radius, totalHeight } = capsuleFor({ width: 2, height: 1 });

        expect(radius).toBeCloseTo(0.5);
        expect(totalHeight).toBeCloseTo(1);
    });
});
