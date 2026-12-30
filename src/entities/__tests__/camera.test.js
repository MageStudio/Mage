jest.mock("three", () => require("../../../__mocks__/three"));
jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({
        start: jest.fn(),
        stop: jest.fn(),
        send: jest.fn(),
        onTransition: jest.fn(),
    })),
}));
jest.mock("../../scripts/Scripts", () => ({
    get: jest.fn(),
}));
jest.mock("../../core/Scene", () => ({}));
jest.mock("../../core/universe", () => ({
    getByTag: jest.fn(() => []),
}));
jest.mock("../../lib/easing", () => ({
    tweenTo: jest.fn(() => Promise.resolve()),
    startTween: jest.fn(() => ({ promise: Promise.resolve(), stop: jest.fn() })),
}));
jest.mock("../../lib/meshUtils", () => ({
    isScene: jest.fn(() => false),
    serializeQuaternion: jest.fn(q => q && { x: q.x, y: q.y, z: q.z, w: q.w }),
    serializeVector: jest.fn(v => v && { x: v.x, y: v.y, z: v.z }),
}));

jest.mock("../../core/config", () => ({}));
jest.mock("../base/HelperSprite", () => jest.fn());

import { Vector3 } from "three";
import Camera from "../camera";

describe("Camera.getPosition", () => {
    it("returns a Vector3 copy of the body position, like other entities", () => {
        const camera = Object.create(Camera.prototype);
        camera.body = { position: new Vector3(1, 2, 3) };

        const position = camera.getPosition();

        expect(position).toBeInstanceOf(Vector3);
        expect(position).not.toBe(camera.body.position);
        expect([position.x, position.y, position.z]).toEqual([1, 2, 3]);
    });
});
