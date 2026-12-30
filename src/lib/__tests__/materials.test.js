jest.mock("three", () => jest.requireActual("three"));

import * as THREE from "three";
import { isOpaqueMaterial } from "../materials";

// A canvas that answers with the given alpha values, one pixel each.
const stubCanvas = alphas => {
    const context = {
        drawImage: jest.fn(),
        getImageData: () => ({ data: alphas.flatMap(alpha => [9, 9, 9, alpha]) }),
    };
    global.document = { createElement: jest.fn(() => ({ getContext: () => context })) };
    return context;
};
const withImage = image => {
    const map = new THREE.Texture(image);
    return new THREE.MeshStandardMaterial({ transparent: true, map });
};

afterEach(() => delete global.document);

describe("isOpaqueMaterial with a transparent material that has a texture", () => {
    test("is true when every pixel is solid, and reads the image once", () => {
        const context = stubCanvas([255, 255]);
        const image = { width: 2, height: 1 };

        expect(isOpaqueMaterial(withImage(image))).toBe(true);
        expect(isOpaqueMaterial(withImage(image))).toBe(true);
        expect(context.drawImage).toHaveBeenCalledTimes(1);
    });

    test("is false when one pixel is not solid", () => {
        stubCanvas([255, 254]);
        expect(isOpaqueMaterial(withImage({ width: 2, height: 1 }))).toBe(false);
    });

    test("is false when the image cannot be read", () => {
        const context = stubCanvas([255]);
        context.getImageData = () => {
            throw new Error("tainted");
        };
        expect(isOpaqueMaterial(withImage({ width: 1, height: 1 }))).toBe(false);
    });

    test("is false while the image has not arrived, then true", () => {
        stubCanvas([255]);
        const material = withImage(undefined);
        expect(isOpaqueMaterial(material)).toBe(false);
        material.map.image = { width: 1, height: 1 };
        expect(isOpaqueMaterial(material)).toBe(true);
    });

    test("is true without reading a format that has no alpha", () => {
        const material = withImage({ width: 1, height: 1 });
        material.map.format = THREE.RGBFormat;
        expect(isOpaqueMaterial(material)).toBe(true);
    });
});
