jest.mock("three", () => jest.requireActual("three"));
jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({
        start: jest.fn(),
        stop: jest.fn(),
        send: jest.fn(),
        onTransition: jest.fn(),
    })),
}));
jest.mock("worker:./worker", () => ({ __esModule: true, default: class {} }), { virtual: true });
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

import * as THREE from "three";
import Element from "../Element";
import Physics from "../../physics";
import Scene from "../../core/Scene";
import Universe from "../../core/universe";

const POSITION = { x: 0, y: 1, z: 0 };
const QUATERNION = { x: 0, y: 0, z: 0, w: 1 };

let element;

beforeEach(() => {
    Scene.createScene("linear-velocity-test");
    element = new Element({ body: new THREE.Object3D(), name: "falling" });
    jest.spyOn(Physics, "hasElement").mockReturnValue(false);
    jest.spyOn(Physics, "setLinearVelocity").mockImplementation(() => {});
    jest.spyOn(Universe, "getByUUID").mockReturnValue(element);
});

afterEach(() => jest.restoreAllMocks());

describe("Element.getLinearVelocity", () => {
    it("returns the speed the physics update reports, with nothing set by a script", () => {
        element.handlePhysicsUpdate({
            position: POSITION,
            quaternion: QUATERNION,
            linearVelocity: { x: 0, y: -7, z: 0 },
        });

        expect(element.getLinearVelocity()).toEqual({ x: 0, y: -7, z: 0 });
    });

    it("keeps the velocity out of the physics state", () => {
        element.handlePhysicsUpdate({
            position: POSITION,
            quaternion: QUATERNION,
            grounded: true,
            linearVelocity: { x: 1, y: 2, z: 3 },
        });

        expect(element.getPhysicsState("grounded")).toBe(true);
        expect(element.getPhysicsState("linearVelocity")).toBeUndefined();
    });

    it("returns the value just set until the next physics update", () => {
        element.handlePhysicsUpdate({
            position: POSITION,
            quaternion: QUATERNION,
            linearVelocity: { x: 0, y: -7, z: 0 },
        });
        element.setLinearVelocity({ x: 4, y: 5, z: 6 });
        expect(element.getLinearVelocity()).toEqual({ x: 4, y: 5, z: 6 });

        element.handlePhysicsUpdate({
            position: POSITION,
            quaternion: QUATERNION,
            linearVelocity: { x: 0, y: -8, z: 0 },
        });
        expect(element.getLinearVelocity()).toEqual({ x: 0, y: -8, z: 0 });
    });

    it("reports the real velocity when applyPhysicsUpdate is false", () => {
        jest.spyOn(element, "getPhysicsOptions").mockImplementation(key =>
            key === "applyPhysicsUpdate" ? false : undefined,
        );
        const listener = jest.fn();
        element.addEventListener("physics:element:update", listener);

        Physics.handleBodyUpdate({
            uuid: element.uuid(),
            position: POSITION,
            quaternion: QUATERNION,
            linearVelocity: { x: 0, y: -9, z: 0 },
        });

        expect(element.getLinearVelocity()).toEqual({ x: 0, y: -9, z: 0 });
    });
});
