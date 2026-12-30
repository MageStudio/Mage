jest.mock("../world", () => ({
    __esModule: true,
    default: {
        addRigidBody: jest.fn(),
        addElement: jest.fn(),
        manifolds: [],
        fixedTimeStep: undefined,
        // A flat wall the rays can hit: { normal: [x, z] pointing to the player, offset } for the
        // plane normal . p = offset, optionally only between yMin and yMax, with the uuid of
        // the body it belongs to (none for a ghost collider).
        wall: null,
        getDynamicsWorld() {
            const { manifolds, wall } = this;
            return {
                rayTest: (from, to, callback) => {
                    if (!wall) return;
                    const [nx, nz] = wall.normal;
                    const startSide = nx * from.x() + nz * from.z() - wall.offset;
                    const endSide = nx * to.x() + nz * to.z() - wall.offset;
                    const y = from.y();
                    if (startSide * endSide > 0 || startSide <= 0) return;
                    if (y < (wall.yMin ?? -Infinity) || y > (wall.yMax ?? Infinity)) return;
                    // The face ends at zMin / zMax, across a push along +x.
                    const t = startSide / (startSide - endSide);
                    const z = from.z() + t * (to.z() - from.z());
                    if (z < (wall.zMin ?? -Infinity) || z > (wall.zMax ?? Infinity)) return;
                    callback.hit = {
                        normal: [nx, 0, nz],
                        fraction: startSide / (startSide - endSide),
                        uuid: wall.uuid,
                    };
                },
                getDispatcher: () => ({
                    getNumManifolds: () => manifolds.length,
                    getManifoldByIndexInternal: i => manifolds[i],
                }),
            };
        },
    },
}));
jest.mock("../lib/dispatcher", () => ({
    __esModule: true,
    default: { sendBodyUpdate: jest.fn() },
}));

import world from "../world";
import dispatcher from "../lib/dispatcher";
import { handlePlayerUpdate } from "../player";

class Vec {
    constructor(x = 0, y = 0, z = 0) {
        this.v = [x, y, z];
    }
    x = () => this.v[0];
    y = () => this.v[1];
    z = () => this.v[2];
    w = () => 1;
}

const makeBody = (vel = [0, 0, 0]) => {
    const body = {
        uuid: "player",
        _mass: 80,
        _originOffset: { x: 0, y: 0, z: 0 },
        vel: [...vel],
        getMotionState: () => ({ setWorldTransform: () => {} }),
        setAngularVelocity: () => {},
        setWorldTransform: () => {},
        getWorldTransform: () => ({
            setRotation: () => {},
            getOrigin: () => new Vec(),
            getRotation: () => new Vec(),
        }),
        getLinearVelocity: () => new Vec(...body.vel),
        setLinearVelocity: v => {
            body.vel = [v.x(), v.y(), v.z()];
        },
        applyCentralImpulse: v => {
            body.vel[1] += v.y() / body._mass;
        },
    };
    return body;
};

// A contact between the player and another body. `normal` points from the other
// body to the player; Bullet reports it from B to A, so it is flipped when the
// player is body B.
const contact = ({ normal, point, distance = 0, playerIsB = false }) => {
    const other = { uuid: "other" };
    const player = { uuid: "player" };
    const n = playerIsB ? normal.map(c => -c) : normal;
    return {
        getBody0: () => (playerIsB ? other : player),
        getBody1: () => (playerIsB ? player : other),
        getNumContacts: () => 1,
        getContactPoint: () => ({
            getDistance: () => distance,
            get_m_normalWorldOnB: () => new Vec(...n),
            get_m_positionWorldOnA: () => new Vec(...(point || [0, 0, 0])),
            get_m_positionWorldOnB: () => new Vec(...(point || [0, 0, 0])),
        }),
    };
};

const GROUND = [0, 1, 0];
const WALL_ON_PLUS_X = [-1, 0, 0]; // wall is at +x, so it pushes the player towards -x
// The player's centre is at the origin; contact points are on its surface.
const CAMERA = { x: 1, y: 0, z: 0 };
const RIGHT = { right: true };

const tick = (body, state, dt = 1 / 60) => {
    handlePlayerUpdate({ body, uuid: "player", state }, dt);
    return dispatcher.sendBodyUpdate.mock.calls.at(-1)[4];
};

beforeEach(() => {
    world.manifolds = [];
    world.wall = null;
    world.fixedTimeStep = undefined;
    dispatcher.sendBodyUpdate.mockClear();
    global.Ammo = {
        btVector3: Vec,
        btQuaternion: Vec,
        destroy: jest.fn(),
        castObject: o => o,
        ClosestRayResultCallback: class {
            hasHit = () => !!this.hit;
            get_m_hitNormalWorld = () => new Vec(...this.hit.normal);
            get_m_closestHitFraction = () => this.hit.fraction;
            get_m_collisionObject = () => ({ uuid: this.hit.uuid });
        },
        btRigidBody: {},
    };
});

describe("player grounded reading", () => {
    it("S4: is true with a ground contact, from either side of the manifold", () => {
        world.manifolds = [contact({ normal: GROUND })];
        expect(tick(makeBody(), {}).grounded).toBe(true);
        world.manifolds = [contact({ normal: GROUND, playerIsB: true })];
        expect(tick(makeBody(), {}).grounded).toBe(true);
    });

    it("S4: is false at the highest point of a jump, with no contact and a vertical speed of 0", () => {
        expect(tick(makeBody([0, 0, 0]), {}).grounded).toBe(false);
    });

    it("S4: is true for a contact under the player whose normal has the wrong sign", () => {
        world.manifolds = [contact({ normal: [0, -1, 0], point: [0, -0.9, 0] })];
        expect(tick(makeBody(), {}).grounded).toBe(true);
    });

    it("is false when the player only touches a wall", () => {
        world.manifolds = [contact({ normal: WALL_ON_PLUS_X })];
        expect(tick(makeBody(), {}).grounded).toBe(false);
    });

    it("is false for a contact that is not close enough", () => {
        world.manifolds = [contact({ normal: GROUND, distance: 0.1 })];
        expect(tick(makeBody(), {}).grounded).toBe(false);
    });

    it("is true on a lift that moves, whatever the vertical speed", () => {
        world.manifolds = [contact({ normal: GROUND })];
        expect(tick(makeBody([0, 2, 0]), {}).grounded).toBe(true);
        expect(tick(makeBody([0, -2, 0]), {}).grounded).toBe(true);
    });

    it("S4: is false from the tick a jump is applied, also while the old contact lingers", () => {
        world.manifolds = [contact({ normal: GROUND })];
        const body = makeBody();
        const state = { jump: true, jumpSpeed: 10 };
        expect(tick(body, state).grounded).toBe(false);
        // No sub-step ran: the contact from before the jump is still there.
        expect(tick(body, state).grounded).toBe(false);
        // The player has left the ground.
        world.manifolds = [];
        expect(tick(body, state).grounded).toBe(false);
        // A new contact after landing.
        world.manifolds = [contact({ normal: GROUND })];
        expect(tick(body, state).grounded).toBe(true);
    });
});

describe("player jump", () => {
    it("S9: without jumpSetsVelocity the jump adds an impulse", () => {
        const body = makeBody([0, -5, 0]);
        tick(body, { jump: true, jumpSpeed: 10 });
        expect(body.vel[1]).toBeCloseTo(5);
    });

    it("with jumpSetsVelocity the jump sets the vertical speed, also when falling", () => {
        const body = makeBody([0, -9, 0]);
        const state = { jump: true, jumpSpeed: 13, jumpSetsVelocity: true };
        tick(body, state);
        expect(body.vel[1]).toBeCloseTo(13);
        expect(state.jump).toBe(false);
    });

    it("S3: jumpCut multiplies a rising speed above the limit once, then is cleared", () => {
        const body = makeBody([0, 10, 0]);
        const state = { jumpCut: { above: 4, factor: 0.45 } };
        tick(body, state);
        expect(body.vel[1]).toBeCloseTo(4.5);
        expect(state.jumpCut).toBeFalsy();
        tick(body, state);
        expect(body.vel[1]).toBeCloseTo(4.5);
    });

    it("S3: jumpCut leaves a speed at or below the limit alone and is still cleared", () => {
        const body = makeBody([0, 3, 0]);
        const state = { jumpCut: { above: 4, factor: 0.45 } };
        tick(body, state);
        expect(body.vel[1]).toBeCloseTo(3);
        expect(state.jumpCut).toBeFalsy();
    });

    it("S3: sent with a jump, the jump is applied first", () => {
        const body = makeBody([0, 0, 0]);
        tick(body, {
            jump: true,
            jumpSpeed: 13,
            jumpSetsVelocity: true,
            jumpCut: { above: 4, factor: 0.5 },
        });
        expect(body.vel[1]).toBeCloseTo(6.5);
    });
});

describe("player stopAtWalls", () => {
    const run = (extra, manifolds) => {
        world.manifolds = manifolds;
        const body = makeBody([0, -3, 0]);
        // Moving +x with the camera looking along +x is "forward".
        tick(body, { movement: { forward: true }, cameraDirection: CAMERA, speed: 5, ...extra });
        return body.vel;
    };

    it("S5: drops the sideways speed that goes into the wall and keeps the fall", () => {
        const vel = run({ stopAtWalls: true }, [contact({ normal: WALL_ON_PLUS_X })]);
        expect(vel[0]).toBeCloseTo(0);
        expect(vel[1]).toBeCloseTo(-3);
    });

    it("S5: moving away from the wall works at once", () => {
        const vel = run({ stopAtWalls: true, cameraDirection: { x: -1, y: 0, z: 0 } }, [
            contact({ normal: WALL_ON_PLUS_X }),
        ]);
        expect(vel[0]).toBeCloseTo(-5);
    });

    it("S5: keeps the part of the speed that runs along the wall", () => {
        const vel = run({ stopAtWalls: true, cameraDirection: { x: 1, y: 0, z: 1 } }, [
            contact({ normal: WALL_ON_PLUS_X }),
        ]);
        expect(vel[0]).toBeCloseTo(0);
        expect(vel[2]).toBeCloseTo(5 * Math.SQRT1_2);
    });

    it("S9: without stopAtWalls the speed is set as before", () => {
        const vel = run({}, [contact({ normal: WALL_ON_PLUS_X })]);
        expect(vel[0]).toBeCloseTo(5);
    });

    it("S5: finds the wall from the contact point when the reported normal has the wrong sign", () => {
        // The contact is on the +x side of the player, but the normal says the opposite.
        const vel = run({ stopAtWalls: true }, [
            contact({ normal: [1, 0, 0], point: [0.4, 0, 0] }),
        ]);
        expect(vel[0]).toBeCloseTo(0);
    });

    // The player's capsule is 0.4 wide around the origin. A wall at x = 0.45 leaves a gap of
    // 0.05 m, which a 1/60 s step closes at 2.7 m/s ((0.05 - 0.005) / (1 / 60)).
    const ahead = (x, extra = {}) => ({
        normal: [-1, 0],
        offset: -x,
        uuid: "wall",
        ...extra,
    });

    it("S5: stops short of a wall ahead so the impact cannot hold the fall back", () => {
        world.wall = ahead(0.45);
        const vel = run({ stopAtWalls: true }, []);
        expect(vel[0]).toBeCloseTo(2.7);
    });

    it("S5: lets the player move on when the wall ahead is far", () => {
        world.wall = ahead(0.9);
        const vel = run({ stopAtWalls: true }, []);
        expect(vel[0]).toBeCloseTo(5);
    });

    it("S5: limits a push at 45 degrees into a wall it touches, keeping the part along it", () => {
        world.wall = ahead(0.4);
        const vel = run({ stopAtWalls: true, cameraDirection: { x: 1, y: 0, z: 1 } }, []);
        expect(vel[0]).toBeCloseTo(0);
        expect(vel[2]).toBeCloseTo(5 * Math.SQRT1_2);
    });

    it("S5: limits a push at 60 degrees into a wall 1 cm away, along the wall's normal", () => {
        world.wall = ahead(0.41);
        const direction = { x: 0.5, y: 0, z: Math.sqrt(0.75) };
        const vel = run({ stopAtWalls: true, cameraDirection: direction }, []);
        expect(vel[0]).toBeCloseTo(0.3);
        expect(vel[2]).toBeCloseTo(5 * Math.sqrt(0.75));
    });

    it("S5: uses the fixed step when the tick is shorter than it", () => {
        world.fixedTimeStep = 1 / 60;
        world.wall = ahead(0.45);
        const body = makeBody([0, -3, 0]);
        tick(
            body,
            { movement: { forward: true }, cameraDirection: CAMERA, speed: 5, stopAtWalls: true },
            1 / 144,
        );
        expect(body.vel[0]).toBeCloseTo(2.7);
    });

    it("S5: finds a platform thinner than the ray spacing", () => {
        world.wall = ahead(0.45, { yMin: 0.1, yMax: 0.3 });
        expect(run({ stopAtWalls: true }, [])[0]).toBeCloseTo(2.7);
    });

    it("S5: finds a box corner off the centre line, as a flat wall", () => {
        // The face reaches 5 cm past the player's axis, so the capsule touches it flat.
        world.wall = ahead(0.45, { zMin: -0.05 });
        expect(run({ stopAtWalls: true }, [])[0]).toBeCloseTo(2.7);
    });

    it("S5: meets a corner 5 cm off the axis as a point, not as a flat wall", () => {
        world.wall = ahead(0.45, { zMin: 0.05 });
        const vel = run({ stopAtWalls: true }, []);
        // Nearly head-on, so nearly all the speed is limited, but a little slides.
        expect(vel[0]).toBeGreaterThan(2.7);
        expect(vel[0]).toBeLessThan(3.5);
    });

    it("S5: limits a corner whose edge is 0.28 m off the axis by its real, angled normal", () => {
        // Only the outermost ray (z = 0.4) hits it, but the edge is found between the rays.
        world.wall = ahead(0.3, { zMin: 0.28 });
        const vel = run({ stopAtWalls: true }, []);
        // The capsule reaches the corner at 45 degrees: about 0.7 of the speed is limited.
        expect(vel[0]).toBeGreaterThan(2);
        expect(vel[0]).toBeLessThan(3.5);
    });

    it("S5: still sees a corner whose face is nearly level with the axis", () => {
        // Rounding the corner: the face is only 0.18 m ahead of the axis, and the capsule is
        // about to touch its edge from the side. Pushing on at full speed would hit it.
        world.wall = ahead(0.18, { zMin: 0.36 });
        const vel = run({ stopAtWalls: true }, []);
        expect(vel[0]).toBeLessThan(4.5);
        expect(vel[2]).toBeLessThan(-1);
    });

    it("S5: slides past a box whose corner the capsule only grazes", () => {
        // The face starts 1 cm inside the capsule's edge (z = 0.39 against a radius of 0.4):
        // only the outermost ray hits it, and the round capsule meets that corner sideways.
        world.wall = ahead(0.45, { zMin: 0.39 });
        const vel = run({ stopAtWalls: true }, []);
        expect(vel[0]).toBeCloseTo(5);
    });

    it("S5: does not stop the player at a low step, by contact or by ray", () => {
        // A contact 10 cm above the feet (the capsule's feet are 0.9 below its centre).
        const low = run({ stopAtWalls: true }, [
            contact({ normal: WALL_ON_PLUS_X, point: [0.3, -0.8, 0] }),
        ]);
        expect(low[0]).toBeCloseTo(5);
        // A step 20 cm high is only seen by the rays at the feet.
        world.wall = ahead(0.4, { yMin: -0.9, yMax: -0.7 });
        expect(run({ stopAtWalls: true }, [])[0]).toBeCloseTo(5);
    });

    it("S5: ignores a ghost collider and the player itself", () => {
        world.wall = ahead(0.45, { uuid: undefined });
        expect(run({ stopAtWalls: true }, [])[0]).toBeCloseTo(5);
        world.wall = ahead(0.45, { uuid: "player" });
        expect(run({ stopAtWalls: true }, [])[0]).toBeCloseTo(5);
    });

    it("does not treat the ground as a wall", () => {
        const vel = run({ stopAtWalls: true }, [contact({ normal: GROUND })]);
        expect(vel[0]).toBeCloseTo(5);
    });
});

describe("player velocity reading", () => {
    it("sends the body's velocity after the update", () => {
        const body = makeBody([0, -3, 0]);
        const extra = tick(body, { movement: RIGHT, cameraDirection: CAMERA, speed: 5 });
        expect(extra.linearVelocity).toEqual({ x: body.vel[0], y: -3, z: body.vel[2] });
    });
});
