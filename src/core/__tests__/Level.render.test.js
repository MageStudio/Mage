const mockCalls = [];

jest.mock("../Scene", () => ({
    __esModule: true,
    default: {
        clock: { getDelta: () => 0.016 },
        getRenderer: () => ({ info: mockInfo }),
        updateCameraFollow: jest.fn(),
        render: () => mockCalls.push("scene.render"),
        renderGizmoLayer: () => mockCalls.push("scene.renderGizmoLayer"),
        endCameraShake: () => mockCalls.push("scene.endCameraShake"),
        update: jest.fn(() => mockCalls.push("scene.update")),
        getCameraBody: () => mockCamera,
    },
}));
const mockCamera = { isCamera: true };

jest.mock("../../ui/hud", () => ({
    __esModule: true,
    default: { updateLabels: jest.fn(() => mockCalls.push("ui.updateLabels")) },
}));
const mockInfo = { reset: () => mockCalls.push("info.reset"), render: { calls: 0, triangles: 0 } };

jest.mock("../Stats", () => ({
    __esModule: true,
    default: { update: jest.fn() },
}));
jest.mock("../Assets", () => ({ __esModule: true, default: { update: jest.fn() } }));
jest.mock("../input/Input", () => ({ __esModule: true, default: { update: jest.fn() } }));
jest.mock("../../audio/Audio", () => ({ __esModule: true, default: {} }));
jest.mock("../../physics", () => ({ __esModule: true, default: {} }));
jest.mock("../../lights/Lights", () => ({ __esModule: true, default: {} }));
jest.mock("../../controls/Controls", () => ({ __esModule: true, default: { update: jest.fn() } }));
jest.mock("../../fx/particles/Particles", () => ({
    __esModule: true,
    default: { update: jest.fn() },
}));
jest.mock("../../entities/camera", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../fx/postprocessing/PostProcessing", () => ({
    __esModule: true,
    default: { isEnabled: () => false, render: jest.fn() },
}));

import { Level } from "../Level";
import Stats from "../Stats";
import UI from "../../ui/hud";

describe("Level.render", () => {
    beforeEach(() => {
        mockCalls.length = 0;
        jest.clearAllMocks();
        global.requestAnimationFrame = jest.fn(() => 1);
    });

    test("resets renderer.info before any render call", () => {
        const level = new Level({});
        level.requestNextAnimationFrame = jest.fn();
        level.render();

        expect(mockCalls[0]).toBe("info.reset");
        expect(mockCalls.indexOf("scene.render")).toBeGreaterThan(0);
        expect(mockCalls.indexOf("scene.renderGizmoLayer")).toBeGreaterThan(0);
    });

    test("passes renderer info to Stats.update", () => {
        const level = new Level({});
        level.requestNextAnimationFrame = jest.fn();
        level.render();

        expect(Stats.update).toHaveBeenCalledWith(0.016, mockInfo);
    });

    test("updates labels once per frame, after Scene.update, with the active camera", () => {
        const level = new Level({});
        level.requestNextAnimationFrame = jest.fn();
        level.render();

        expect(UI.updateLabels).toHaveBeenCalledTimes(1);
        expect(UI.updateLabels).toHaveBeenCalledWith(mockCamera);
        expect(mockCalls.indexOf("ui.updateLabels")).toBeGreaterThan(
            mockCalls.indexOf("scene.update"),
        );
    });

    test("S5 removes the camera shake right after the gizmo layer and before anything reads the camera", () => {
        const level = new Level({});
        level.requestNextAnimationFrame = jest.fn();
        level.render();

        const end = mockCalls.indexOf("scene.endCameraShake");
        expect(end).toBe(mockCalls.indexOf("scene.renderGizmoLayer") + 1);
        expect(end).toBeLessThan(mockCalls.indexOf("scene.update"));
        expect(end).toBeLessThan(mockCalls.indexOf("ui.updateLabels"));
    });
});
