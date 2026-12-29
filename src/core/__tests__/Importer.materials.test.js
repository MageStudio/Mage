// A model keeps the materials from its file through a save (toJSON) and a load
// (Importer.completeElementCreation) until its author changes them on purpose.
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

import * as THREE from "three";
import { Importer } from "../Importer";
import Element from "../../entities/Element";
import Box from "../../entities/base/Box";
import Scene from "../Scene";
import { ENTITY_TYPES } from "../../entities/constants";

// Builds what a model file yields: a group with one mesh per material.
const makeModel = materials => {
    const group = new THREE.Group();
    materials.forEach(material =>
        group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material)),
    );
    const element = new Element({ body: group, name: "model" });
    element.setEntityType(ENTITY_TYPES.MODEL.TYPE);
    return element;
};

const makeMaterials = () => [
    new THREE.MeshStandardMaterial({ color: 0xff0000, roughness: 0.2, metalness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x00ff00, roughness: 0.7, metalness: 0.1 }),
];

const saveAndLoad = async (saved, makeLoaded) => {
    const data = JSON.parse(JSON.stringify(saved.toJSON(true)));
    const loaded = makeLoaded();
    await Importer.completeElementCreation(loaded, data);
    return loaded;
};

beforeEach(() => Scene.createScene("importer-materials-test"));

describe("Importer material round trip for models", () => {
    test("a Standard material from the file stays Standard with its values", async () => {
        const [standard] = makeMaterials();
        const loaded = await saveAndLoad(makeModel([standard]), () =>
            makeModel([standard.clone()]),
        );

        const [material] = loaded.getMaterials();
        expect(material.type).toBe("MeshStandardMaterial");
        expect(material.color.getHex()).toBe(0xff0000);
        expect(material.roughness).toBeCloseTo(0.2);
        expect(material.metalness).toBeCloseTo(0.9);
    });

    test("a model with two different materials keeps both", async () => {
        const loaded = await saveAndLoad(makeModel(makeMaterials()), () =>
            makeModel(makeMaterials()),
        );

        const [first, second] = loaded.getMaterials();
        expect(first.type).toBe("MeshStandardMaterial");
        expect(second.type).toBe("MeshStandardMaterial");
        expect(first.color.getHex()).toBe(0xff0000);
        expect(second.color.getHex()).toBe(0x00ff00);
        expect(second.roughness).toBeCloseTo(0.7);
    });

    test("a material type set on purpose survives a save and load", async () => {
        const saved = makeModel(makeMaterials());
        saved.setMaterialFromName("PHONG");

        const loaded = await saveAndLoad(saved, () => makeModel(makeMaterials()));

        expect(loaded.getMaterialType()).toBe("PHONG");
        loaded.getMaterials().forEach(m => expect(m.type).toBe("MeshPhongMaterial"));
    });

    test("a chosen type keeps each material's own colour", async () => {
        const saved = makeModel(makeMaterials());
        saved.setMaterialFromName("PHONG");
        saved.getMaterials()[0].color.setHex(0xff0000);
        saved.getMaterials()[1].color.setHex(0x00ff00);

        const loaded = await saveAndLoad(saved, () => makeModel(makeMaterials()));

        const [first, second] = loaded.getMaterials();
        expect(first.color.getHex()).not.toBe(second.color.getHex());
    });

    test("a model recoloured with setColor keeps its type and the new colour", async () => {
        const saved = makeModel(makeMaterials());
        saved.setColor(0x0000ff);

        const loaded = await saveAndLoad(saved, () => makeModel(makeMaterials()));

        loaded.getMaterials().forEach(m => {
            expect(m.type).toBe("MeshStandardMaterial");
            expect(m.color.getHex()).toBe(0x0000ff);
        });
    });

    test("a model whose type was never chosen keeps other edited material values", async () => {
        const saved = makeModel(makeMaterials());
        saved.getMaterials().forEach(m => {
            m.wireframe = true;
            m.transparent = true;
            m.visible = false;
            m.side = THREE.DoubleSide;
        });

        const loaded = await saveAndLoad(saved, () => makeModel(makeMaterials()));

        loaded.getMaterials().forEach(m => {
            expect(m.type).toBe("MeshStandardMaterial");
            expect(m.wireframe).toBe(true);
            expect(m.transparent).toBe(true);
            expect(m.visible).toBe(false);
            expect(m.side).toBe(THREE.DoubleSide);
        });
    });

    test("a model with a changed opacity keeps its type and opacity", async () => {
        const saved = makeModel(makeMaterials());
        saved.setOpacity(0.5);

        const loaded = await saveAndLoad(saved, () => makeModel(makeMaterials()));

        loaded.getMaterials().forEach(m => {
            expect(m.type).toBe("MeshStandardMaterial");
            expect(m.opacity).toBeCloseTo(0.5);
        });
    });

    test("an old save with a missing material type is not read as Basic", async () => {
        const data = JSON.parse(JSON.stringify(makeModel(makeMaterials()).toJSON(true)));
        delete data.materialTypeChosen;
        data.materials.forEach(m => delete m.type);

        const loaded = makeModel(makeMaterials());
        await Importer.completeElementCreation(loaded, data);

        loaded.getMaterials().forEach(m => expect(m.type).toBe("MeshStandardMaterial"));
    });

    test("Basic chosen on purpose survives a save and load", async () => {
        const saved = makeModel(makeMaterials());
        saved.setMaterialFromName("BASIC");

        const loaded = await saveAndLoad(saved, () => makeModel(makeMaterials()));

        loaded.getMaterials().forEach(m => expect(m.type).toBe("MeshBasicMaterial"));
    });

    test("a level saved with the old wrong BASIC value gets the file's materials back", async () => {
        const saved = makeModel(makeMaterials());
        const data = JSON.parse(JSON.stringify(saved.toJSON(true)));
        // Old saves had no marker for a deliberate choice.
        delete data.materialTypeChosen;
        data.materialType = "BASIC";

        const loaded = makeModel(makeMaterials());
        await Importer.completeElementCreation(loaded, data);

        loaded.getMaterials().forEach(m => expect(m.type).toBe("MeshStandardMaterial"));
    });

    test("an old save whose materials were all Basic stays Basic", async () => {
        const saved = makeModel(makeMaterials());
        saved.setMaterialFromName("BASIC");
        const data = JSON.parse(JSON.stringify(saved.toJSON(true)));
        delete data.materialTypeChosen;

        const loaded = makeModel(makeMaterials());
        await Importer.completeElementCreation(loaded, data);

        loaded.getMaterials().forEach(m => expect(m.type).toBe("MeshBasicMaterial"));
    });

    test("a primitive saves and loads its material as before", async () => {
        const saved = new Box(1, 1, 1, 0x123456);
        const loaded = await saveAndLoad(saved, () => new Box(1, 1, 1));

        expect(loaded.getMaterialType()).toBe("BASIC");
        expect(loaded.getMaterials()[0].type).toBe("MeshBasicMaterial");
    });
});
