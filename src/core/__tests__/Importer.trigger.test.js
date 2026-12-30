// A saved level goes through the real Importer, Elements and Physics facade; only the
// model file read and the physics worker are fakes. The `trigger` option must survive
// the import, and a trigger under a physics-enabled parent must be realized anyway.
jest.mock("three", () => jest.requireActual("three"));
jest.mock("whatwg-fetch", () => ({ fetch: jest.fn() }));
jest.mock("xstate", () => ({
    createMachine: jest.fn(),
    interpret: jest.fn(() => ({
        start: jest.fn(),
        stop: jest.fn(),
        send: jest.fn(),
        onTransition: jest.fn(),
    })),
}));
jest.mock("../../lib/easing", () => ({ tweenTo: jest.fn(() => Promise.resolve()) }));
jest.mock("../../loaders/GLTFLoader", () => {
    const actual = jest.requireActual("../../loaders/GLTFLoader");
    return {
        ...actual,
        buildGLTFLoader: () => ({
            tracer: { addEventListener: () => {} },
            loader: {
                setOptions: () => {},
                load: (path, onLoad) => {
                    const three = jest.requireActual("three");
                    const scene = new three.Group();
                    scene.add(
                        new three.Mesh(
                            new three.BoxGeometry(2, 2, 2),
                            new three.MeshStandardMaterial(),
                        ),
                    );
                    onLoad({ scene, animations: [] });
                },
            },
        }),
    };
});

import { Importer } from "../Importer";
import Models from "../../models/Models";
import Scene from "../Scene";
import Universe from "../universe";
import Config from "../config";
import Physics from "../../physics";
import { PHYSICS_EVENTS } from "../../physics/messages";
import { ENTITY_TYPES } from "../../entities/constants";

const { ADD } = PHYSICS_EVENTS;

const savedModel = (uuid, physicsOptions, extra = {}) => ({
    entityType: ENTITY_TYPES.MODEL.TYPE,
    entitySubType: ENTITY_TYPES.MODEL.SUBTYPES.DEFAULT,
    name: uuid,
    uuid,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
    opacity: 1,
    data: {},
    scripts: [],
    tags: [],
    options: { name: uuid, assetPath: "models/box.glb", dependencies: {} },
    physics: { options: physicsOptions },
    ...extra,
});

const load = elements => Importer.parseLevelData({ elements }, { skipWorldTransform: true });
const sent = () => Physics.worker.postMessage.mock.calls.map(([message]) => message);

beforeEach(() => {
    Config.setConfig({ physics: { enabled: true } });
    Universe.reset();
    Scene.createScene("importer-trigger-test");
    Models.map = {};
    Physics.elements = [];
    Physics.triggerSent = new Map();
    Physics.worker = { postMessage: jest.fn() };
    ["log", "warn", "error"].forEach(m => jest.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => jest.restoreAllMocks());

describe("importing a level with trigger areas", () => {
    test("trigger survives the import and the element is a trigger", async () => {
        await load([savedModel("zone", { trigger: true, colliderType: "BOX" })]);

        const zone = Universe.getByUUID("zone");
        expect(zone.getPhysicsOptions("trigger")).toBe(true);
        expect(zone.isTrigger()).toBe(true);
        expect(zone.toJSON().physics.options.trigger).toBe(true);
        expect(sent().map(m => m.event)).toEqual([ADD.TRIGGER]);
    });

    test("a trigger under a physics-enabled parent is realized, and the parent has no leaf for it", async () => {
        await load([
            savedModel("parent", { colliderType: "BOX" }),
            savedModel("zone", { trigger: true, colliderType: "BOX" }, { parentUUID: "parent" }),
        ]);

        const messages = sent();
        const compound = messages.find(m => m.event === ADD.COMPOUND);
        const trigger = messages.find(m => m.event === ADD.TRIGGER);

        expect(compound.uuid).toBe("parent");
        expect(compound.shapes.map(shape => shape.childUuid)).toEqual(["parent"]);
        expect(trigger.uuid).toBe("zone");
        expect(trigger.ignore).toEqual(["parent"]);
    });

    test("a solid element under a trigger is its own body when nothing solid is above", async () => {
        await load([
            savedModel("zone", { trigger: true, colliderType: "BOX" }),
            savedModel("inner", { colliderType: "BOX" }, { parentUUID: "zone" }),
        ]);

        const messages = sent();
        expect(messages.filter(m => m.event === ADD.TRIGGER).map(m => m.uuid)).toEqual(["zone"]);
        expect(messages.filter(m => m.event === ADD.COMPOUND).map(m => m.uuid)).toEqual(["inner"]);
    });

    test("S8: level data without trigger sends the same worker messages as with trigger false", async () => {
        const level = trigger => [
            savedModel("parent", { colliderType: "BOX", mass: 0, ...trigger }),
            savedModel("child", { colliderType: "BOX", ...trigger }, { parentUUID: "parent" }),
        ];

        await load(level({}));
        const without = sent();
        expect(without.some(m => m.event === ADD.TRIGGER)).toBe(false);
        expect(without.map(m => m.event)).toEqual([ADD.COMPOUND]);

        Universe.reset();
        Scene.createScene("importer-trigger-test-2");
        Physics.elements = [];
        Physics.worker = { postMessage: jest.fn() };

        await load(level({ trigger: false }));
        expect(sent()).toEqual(without);
    });
});

describe("Importer.hasPhysicsEnabledAncestor", () => {
    const fake = (enabled, trigger, parent) => ({
        isPhysicsEnabled: () => enabled,
        isTrigger: () => trigger,
        getParent: () => parent || false,
    });

    test("a solid physics ancestor counts", () => {
        expect(Importer.hasPhysicsEnabledAncestor(fake(true, false, fake(true, false)))).toBe(true);
    });

    test("a trigger ancestor does not count, but the solid above it does", () => {
        expect(Importer.hasPhysicsEnabledAncestor(fake(true, false, fake(true, true)))).toBe(false);
        expect(
            Importer.hasPhysicsEnabledAncestor(
                fake(true, false, fake(true, true, fake(true, false))),
            ),
        ).toBe(true);
    });
});
