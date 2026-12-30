jest.mock("../world", () => ({
    __esModule: true,
    default: { addRigidBody: jest.fn(), updateBodyState: jest.fn() },
}));
jest.mock("../lib/dispatcher", () => ({
    __esModule: true,
    default: { sendBodyUpdate: jest.fn() },
}));

import dispatcher from "../lib/dispatcher";
import { handleElementUpdate } from "../elements";
import { handleVehicleUpdate } from "../vehicles";

const vec = (x, y, z) => ({ x: () => x, y: () => y, z: () => z, w: () => 1 });

beforeEach(() => {
    dispatcher.sendBodyUpdate.mockClear();
    global.Ammo = { btTransform: function () {}, destroy: jest.fn() };
});

describe("worker velocity reading", () => {
    it("sends a dynamic body's real velocity with its update", () => {
        const body = {
            isStaticObject: () => false,
            getLinearVelocity: () => vec(1, -9.5, 2),
            getMotionState: () => ({
                getWorldTransform: t => {
                    t.getOrigin = () => vec(0, 0, 0);
                    t.getRotation = () => vec(0, 0, 0);
                },
            }),
        };
        global.Ammo.btTransform = function () {
            return {};
        };

        handleElementUpdate({ body, uuid: "box" }, 1 / 60);

        expect(dispatcher.sendBodyUpdate).toHaveBeenCalledWith(
            "box",
            expect.anything(),
            expect.anything(),
            1 / 60,
            { linearVelocity: { x: 1, y: -9.5, z: 2 } },
        );
    });

    it("sends a vehicle chassis' real velocity with its update", () => {
        const vehicle = {
            getCurrentSpeedKmHour: () => 0,
            applyEngineForce: jest.fn(),
            setBrake: jest.fn(),
            setSteeringValue: jest.fn(),
            getNumWheels: () => 0,
            getChassisWorldTransform: () => ({
                getOrigin: () => vec(0, 0, 0),
                getRotation: () => vec(0, 0, 0),
            }),
            getForwardVector: () => vec(0, 0, 1),
        };
        const chassis = { getLinearVelocity: () => vec(0, 0, 12) };

        handleVehicleUpdate(
            {
                vehicle,
                chassis,
                wheels: [],
                uuid: "car",
                state: { vehicleSteering: 0 },
            },
            1 / 60,
        );

        const extra = dispatcher.sendBodyUpdate.mock.calls.at(-1)[4];
        expect(extra.linearVelocity).toEqual({ x: 0, y: 0, z: 12 });
    });
});
