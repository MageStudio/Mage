jest.mock("../../physics", () => ({
    __esModule: true,
    default: {
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        hasElement: jest.fn(() => false),
        disposeElement: jest.fn(),
        updateCompoundMember: jest.fn(),
    },
    PHYSICS_CONSTANTS: { COLLIDER_TYPES: {} },
}));
jest.mock("../../images/Images", () => {
    const { Texture } = jest.requireActual("three");
    return { __esModule: true, default: { get: jest.fn(() => new Texture()) } };
});
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));

import { Box3, LineLoop, Object3D, Scene as THREEScene, Vector3 } from "three";
import Scene from "../../core/Scene";
import Universe from "../../core/universe";
import Config from "../../core/config";
import Controls from "../../controls/Controls";
import Camera from "../../entities/camera";
import Entity from "../../entities/Entity";
import SunLight from "../SunLight";
import Lights from "../Lights";

const corners = sun => {
    const p = sun.shadowHelper.geometry.getAttribute("position");
    return [0, 1, 2, 3].map(i => ({ x: p.getX(i), y: p.getY(i), z: p.getZ(i) }));
};

const box = (min, max) => new Box3(new Vector3(...min), new Vector3(...max));

const makeEntity = (x = 0, y = 0, z = 0) => {
    const entity = new Entity({ name: "followed" });
    const body = new Object3D();
    body.position.set(x, y, z);
    entity.setBody({ body });
    Scene.add(body, entity);
    return entity;
};

describe("SunLight shadow outline", () => {
    beforeEach(() => {
        jest.spyOn(Config, "lights").mockReturnValue({ shadows: true });
        Universe.reset();
        Lights.dispose();
        Scene.scene = new THREEScene();
        Scene.elements = [];
        Scene.renderer = undefined;
        Controls.controls = {};
        jest.spyOn(Scene, "getRenderer").mockReturnValue({
            capabilities: { getMaxAnisotropy: () => 1 },
        });
        Scene.createCamera(
            new Camera({ fov: 60, ratio: 1, near: 0.1, far: 1000, serializable: false }),
        );
    });

    afterEach(() => jest.restoreAllMocks());

    // Sun straight above the target: the square is the same on the ground.
    const makeSun = (options = {}) => {
        const sun = new SunLight({
            position: { x: 0, y: 50, z: 0 },
            shadowArea: 20,
            shadowFollow: "none",
            ...options,
        });
        sun.addHelpers();
        return sun;
    };

    test("addHelpers makes a hidden outline and no CameraHelper", () => {
        const sun = makeSun();

        expect(sun.shadowHelper).toBeInstanceOf(LineLoop);
        expect(sun.shadowHelper.type).not.toBe("LineSegments");
        expect(sun.shadowHelper.visible).toBe(false);
        expect(sun.shadowHelper.layers.mask).toBe(2);
        expect(sun.shadowHelper.renderOrder).toBe(999);
        expect(sun.shadowHelper.material.depthTest).toBe(false);
        expect(sun.shadowHelper.material.depthWrite).toBe(false);
        expect(sun.shadowHelper.parent).toBe(Scene.getScene());
        expect(sun.helper).toBeDefined();
        expect(sun.hasHolder()).toBe(true);
    });

    test("setShadowOutlineVisible shows and hides the outline", () => {
        const sun = makeSun();

        sun.setShadowOutlineVisible(true);
        expect(sun.shadowHelper.visible).toBe(true);
        sun.setShadowOutlineVisible(false);
        expect(sun.shadowHelper.visible).toBe(false);
    });

    test("the outline is never drawn while Cast Shadow is off", () => {
        const sun = makeSun();

        sun.setShadowOutlineVisible(true);
        sun.setCastShadow(false);
        sun.update(0.016);
        expect(sun.shadowHelper.visible).toBe(false);

        sun.setCastShadow(true);
        sun.update(0.016);
        expect(sun.shadowHelper.visible).toBe(true);
    });

    test("S5 corners are right at once, and follow Area", () => {
        const sun = makeSun();

        sun.setShadowOutlineVisible(true);
        expect(corners(sun)).toEqual([
            expect.objectContaining({ y: expect.closeTo(50, 5) }),
            expect.anything(),
            expect.anything(),
            expect.anything(),
        ]);
        const xs = corners(sun).map(c => Math.abs(c.x));
        const zs = corners(sun).map(c => Math.abs(c.z));
        xs.concat(zs).forEach(v => expect(v).toBeCloseTo(10, 5));

        sun.setShadowArea(40);
        sun.update(0.016);
        corners(sun).forEach(c => {
            expect(Math.abs(c.x)).toBeCloseTo(20, 5);
            expect(Math.abs(c.z)).toBeCloseTo(20, 5);
        });
    });

    test("S5 corners follow the followed entity", () => {
        const entity = makeEntity(100, 0, -40);
        const sun = makeSun({ shadowFollow: { mode: "entity", target: entity.uuid() } });
        sun.setShadowOutlineVisible(true);
        sun.update(0.016);

        const c = corners(sun);
        const midX = c.reduce((a, p) => a + p.x, 0) / 4;
        const midZ = c.reduce((a, p) => a + p.z, 0) / 4;
        // Snapped to whole shadow pixels (20 / 512)
        expect(midX).toBeCloseTo(100, 1);
        expect(midZ).toBeCloseTo(-40, 1);

        entity.getBody().position.set(-30, 0, 10);
        sun.update(0.016);
        const d = corners(sun);
        expect(d.reduce((a, p) => a + p.x, 0) / 4).toBeCloseTo(-30, 1);
        expect(d.reduce((a, p) => a + p.z, 0) / 4).toBeCloseTo(10, 1);
    });

    test("S5 corners follow the sun's direction: projected along the rays onto the ground", () => {
        const entity = makeEntity(0, 0, 0);
        const sun = makeSun({
            position: { x: 50, y: 50, z: 0 },
            shadowFollow: { mode: "entity", target: entity.uuid() },
        });
        sun.setShadowOutlineVisible(true);
        sun.update(0.016);

        // 45 degrees: the square along the ground is stretched by sqrt(2) in x
        const c = corners(sun);
        c.forEach(p => expect(p.y).toBeCloseTo(0, 5));
        const width = Math.max(...c.map(p => p.x)) - Math.min(...c.map(p => p.x));
        const depth = Math.max(...c.map(p => p.z)) - Math.min(...c.map(p => p.z));
        expect(width).toBeCloseTo(20 * Math.SQRT2, 1);
        expect(depth).toBeCloseTo(20, 1);

        sun.setPosition({ x: 0, y: 50, z: 50 });
        sun.update(0.016);
        const e = corners(sun);
        const w2 = Math.max(...e.map(p => p.x)) - Math.min(...e.map(p => p.x));
        const d2 = Math.max(...e.map(p => p.z)) - Math.min(...e.map(p => p.z));
        expect(w2).toBeCloseTo(20, 1);
        expect(d2).toBeCloseTo(20 * Math.SQRT2, 1);
    });

    test("a sun near the horizon (|y| < 0.2) uses the square facing the sun", () => {
        const entity = makeEntity(0, 0, 0);
        // direction y = 5 / sqrt(50^2 + 5^2) is about 0.0995
        const sun = makeSun({
            position: { x: 50, y: 5, z: 0 },
            shadowFollow: { mode: "entity", target: entity.uuid() },
        });
        sun.setShadowOutlineVisible(true);
        sun.update(0.016);

        const c = corners(sun);
        // The square faces the sun: every corner is in the plane across the sun's direction
        const len = Math.hypot(50, 5);
        c.forEach(p => expect((p.x * 50 + p.y * 5) / len).toBeCloseTo(0, 5));
        const ys = c.map(p => p.y);
        expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(19);
        c.forEach(p => expect(Number.isFinite(p.z)).toBe(true));
    });

    test("the outline is right before the first shadow draw and is updated in place", () => {
        const entity = makeEntity(10, 0, 10);
        const sun = makeSun({ shadowFollow: { mode: "entity", target: entity.uuid() } });
        const attribute = sun.shadowHelper.geometry.getAttribute("position");

        sun.setShadowOutlineVisible(true);
        const c = corners(sun);
        expect(c.reduce((a, p) => a + p.x, 0) / 4).toBeCloseTo(10, 1);

        sun.update(0.016);
        expect(sun.shadowHelper.geometry.getAttribute("position")).toBe(attribute);
    });

    describe("isInShadowArea", () => {
        const makeFollowing = () => {
            const entity = makeEntity(0, 0, 0);
            // Straight above: a 20 wide square, far 100 so the depth runs from near to far under the camera
            const sun = makeSun({
                far: 100,
                near: 1,
                shadowFollow: { mode: "entity", target: entity.uuid() },
            });
            return sun;
        };

        test("a box inside is covered", () => {
            expect(makeFollowing().isInShadowArea(box([-1, 0, -1], [1, 2, 1]))).toBe(true);
        });

        test("a box partly inside is covered", () => {
            expect(makeFollowing().isInShadowArea(box([8, 0, 0], [15, 2, 2]))).toBe(true);
        });

        test("a box outside sideways is not covered", () => {
            const sun = makeFollowing();
            expect(sun.isInShadowArea(box([12, 0, 0], [15, 2, 2]))).toBe(false);
            expect(sun.isInShadowArea(box([0, 0, -30], [2, 2, -12]))).toBe(false);
        });

        test("a box beyond far is not covered", () => {
            // The camera is 50 above the centre, far 100: the volume ends 50 below the ground
            expect(makeFollowing().isInShadowArea(box([0, -200, 0], [2, -60, 2]))).toBe(false);
        });

        test("a box behind the camera (nearer than near) is not covered", () => {
            expect(makeFollowing().isInShadowArea(box([0, 90, 0], [2, 95, 2]))).toBe(false);
        });
    });

    test("disposing the sun removes the outline and frees its geometry and material", () => {
        const sun = makeSun();
        const outline = sun.shadowHelper;
        const geometryDispose = jest.spyOn(outline.geometry, "dispose");
        const materialDispose = jest.spyOn(outline.material, "dispose");

        sun.dispose();

        expect(Scene.getScene().children).not.toContain(outline);
        expect(geometryDispose).toHaveBeenCalledTimes(1);
        expect(materialDispose).toHaveBeenCalledTimes(1);
    });
});
