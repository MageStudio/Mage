// Guards the TypeScript class-field rule: an annotation-only field written as a bare
// `foo: T;` compiles (Babel class-properties) to `this.foo = undefined`, which runs right
// after `super()` and wipes whatever the parent constructor set. Fields in Entity, Element
// and their subclasses must use `declare`, so everything the Entity and Element
// constructors set must survive construction of a subclass such as Box.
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
jest.mock("../../lib/easing", () => ({
    tweenTo: jest.fn(() => Promise.resolve()),
    startTween: jest.fn(() => ({ promise: Promise.resolve(), stop: jest.fn() })),
}));

import { BoxGeometry, MeshBasicMaterial, Mesh } from "three";
import Box from "../base/Box";
import Scene from "../../core/Scene";
import { DEFAULT_TAG, ENTITY_TYPES } from "../constants";

describe("class fields set by the Entity and Element constructors", () => {
    let box;

    beforeEach(() => {
        Scene.createScene("declare-fields-test");
        box = new Box(1, 2, 3, "#ff0000", { name: "crate" });
    });

    it("keeps the fields set by the Entity constructor", () => {
        expect(box.options).toEqual(expect.objectContaining({ name: "crate", serializable: true }));
        expect(box.dynamicScripts).toEqual([]);
        expect(box.staticScripts).toEqual([]);
        expect(box.tags).toEqual(expect.arrayContaining([DEFAULT_TAG]));
        expect(box.children).toEqual([]);
        expect(box.isMage).toBe(true);
        expect(box.parent).toBe(false);
        expect(box.disposed).toBe(false);
        expect(box.serializable).toBe(true);
    });

    it("keeps the fields set by the Element constructor", () => {
        expect(box.textures).toBeInstanceOf(Map);
        expect(box.opacity).toBe(1);
        expect(box.physicsOptions).toEqual(expect.objectContaining({ mass: 0 }));
        expect(box.physicsState).toBeInstanceOf(Map);
        expect(box.colliders).toEqual([]);
        expect(box.collisionsEnabled).toBe(true);
        expect(box.animations).toEqual([]);
        expect(box.name).toBe("crate");
        expect(box.materialType).toBeDefined();
    });

    it("keeps the body, geometry and material created through setBody", () => {
        expect(box.body).toBeInstanceOf(Mesh);
        expect(box.geometry).toBeInstanceOf(BoxGeometry);
        expect(box.material).toBeInstanceOf(MeshBasicMaterial);
        expect(box.boundingBox).toBeDefined();
        expect(box.boundingSphere).toBeDefined();
        expect(box.getBody().name).toBe("crate");
    });

    it("keeps the entity type, subtype and the Box's own fields", () => {
        expect(box.entityType).toBe(ENTITY_TYPES.MESH.TYPE);
        expect(box.entitySubtype).toBe(ENTITY_TYPES.MESH.SUBTYPES.BOX);
        expect(box.width).toBe(1);
        expect(box.height).toBe(2);
        expect(box.depth).toBe(3);
        expect(box.color).toBe("#ff0000");
    });
});
