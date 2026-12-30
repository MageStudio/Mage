import { installFakeAmmo } from "./fakeAmmo";

jest.mock("../world", () => ({
    __esModule: true,
    default: {
        addRigidBody: jest.fn(),
        addElement: jest.fn(),
        // No contacts: the player update reads the dispatcher's manifolds
        getDynamicsWorld: () => ({
            getDispatcher: () => ({ getNumManifolds: () => 0 }),
        }),
    },
}));
jest.mock("../lib/dispatcher", () => ({
    __esModule: true,
    default: { sendBodyUpdate: jest.fn() },
}));

import { addPlayer, handlePlayerUpdate } from "../player";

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

// A player body whose velocity is tracked: impulses add to it, setLinearVelocity replaces it.
const makeBody = (velocity, mass = 1) => {
    const v = { ...velocity };
    return {
        v,
        _mass: mass,
        getMotionState: () => ({ setWorldTransform: jest.fn() }),
        getWorldTransform: () => ({
            setRotation: jest.fn(),
            getOrigin: () => ({ x: () => 0, y: () => 0, z: () => 0 }),
            getRotation: () => ({ x: () => 0, y: () => 0, z: () => 0, w: () => 1 }),
        }),
        setAngularVelocity: jest.fn(),
        setWorldTransform: jest.fn(),
        applyCentralImpulse: jest.fn(i => {
            v.y += i.__args[1] / mass;
        }),
        getLinearVelocity: () => ({ x: () => v.x, y: () => v.y, z: () => v.z }),
        setLinearVelocity: jest.fn(n => {
            [v.x, v.y, v.z] = n.__args;
        }),
    };
};

const update = (body, state) => {
    handlePlayerUpdate({ body, uuid: "player", state }, 0.016);
    return body.v;
};

describe("handlePlayerUpdate jumpCut", () => {
    let Ammo;
    beforeEach(() => {
        Ammo = installFakeAmmo();
    });

    it("S6 cuts a rising player to jumpCut of its vertical speed, keeping horizontal movement, once", () => {
        const body = makeBody({ x: 1, y: 6, z: 2 });
        const state = { jumpCut: 0.45 };

        const v = update(body, state);
        expect(v.y).toBeCloseTo(2.7);
        // horizontal velocity is untouched by the cut; only the usual idle damping (0.85) applies
        expect(v.x).toBeCloseTo(0.85);
        expect(v.z).toBeCloseTo(1.7);
        expect(state.jumpCut).toBeFalsy();

        update(body, state);
        expect(body.v.y).toBeCloseTo(2.7);
    });

    it("S6 cuts while moving and keeps the movement", () => {
        const body = makeBody({ x: 0, y: 6, z: 0 });
        const state = {
            jumpCut: 0.5,
            speed: 4,
            movement: { forward: true },
            cameraDirection: { x: 1, y: 0, z: 0 },
        };

        const v = update(body, state);
        expect(v.y).toBeCloseTo(3);
        expect(v.x).toBeCloseTo(4);
    });

    it.each([-3, 0])("S6 ignores jumpCut when vertical speed is %s and drops the request", y => {
        const body = makeBody({ x: 0, y, z: 0 });
        const state = { jumpCut: 0.45 };

        expect(update(body, state).y).toBe(y);
        expect(state.jumpCut).toBeFalsy();

        body.v.y = 6;
        expect(update(body, state).y).toBe(6);
    });

    it("S6 applies the jump first and then cuts it when both arrive together", () => {
        const body = makeBody({ x: 0, y: 0, z: 0 }, 2);
        const state = { jump: true, jumpSpeed: 10, jumpCut: 0.5 };

        expect(update(body, state).y).toBeCloseTo(5);
        expect(state.jump).toBe(false);
    });

    it("clears jump after processing even without a jumpSpeed", () => {
        const state = { jump: true };
        update(makeBody({ x: 0, y: 0, z: 0 }), state);
        expect(state.jump).toBe(false);
    });

    it("behaves as before without jumpCut", () => {
        const body = makeBody({ x: 0, y: 6, z: 0 });
        expect(update(body, {}).y).toBe(6);
        expect(body.setLinearVelocity).not.toHaveBeenCalled();
    });

    it("frees every Ammo object it creates", () => {
        update(makeBody({ x: 1, y: 6, z: 0 }), { jump: true, jumpSpeed: 1, jumpCut: 0.5 });
        expect(Ammo.live.size).toBe(0);
        expect(Ammo.doubleDestroyed).toHaveLength(0);
    });
});
