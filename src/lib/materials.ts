import { NormalBlending, RGBFormat } from "three";

// Never change how a material is drawn (`version` only says that it has to be uploaded again),
// except for `transparent`: see isSameMaterial.
const IGNORED_KEYS = new Set(["uuid", "name", "userData", "version", "_listeners", "transparent"]);

const sameValue = (a: any, b: any): boolean => {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    // Textures are compared by reference only.
    if (a.isTexture || b.isTexture) return false;
    // Color, Vector2, Matrix3, Euler...
    if (typeof a.equals === "function") return a.constructor === b.constructor && a.equals(b);
    // `defines` and other plain objects.
    if (Object.getPrototypeOf(a) !== Object.prototype) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
};

const sameColor = (a: any, b: any): boolean =>
    a === b || Boolean(a && b && a.r === b.r && a.g === b.g && a.b === b.b);

/**
 * Whether the values games animate are the same on both materials. Cheap enough to run for
 * every batched mesh on every frame; `isSameMaterial` compares everything.
 */
export const hasSameLook = (a: any, b: any): boolean =>
    a === b ||
    (a.visible === b.visible &&
        a.opacity === b.opacity &&
        a.wireframe === b.wireframe &&
        a.map === b.map &&
        a.roughness === b.roughness &&
        a.metalness === b.metalness &&
        a.emissiveIntensity === b.emissiveIntensity &&
        sameColor(a.color, b.color) &&
        sameColor(a.emissive, b.emissive));

/**
 * Whether two materials draw exactly alike, so that either can stand in for the other.
 * `transparent` is left to the caller: on an opaque material it makes no difference.
 */
export const isSameMaterial = (a: any, b: any): boolean => {
    if (a === b) return true;
    if (a.type !== b.type || a.constructor !== b.constructor || !hasSameLook(a, b)) return false;
    if (a.onBeforeCompile !== b.onBeforeCompile) return false;

    const keys = Object.keys(a).filter(key => !IGNORED_KEYS.has(key));
    return (
        keys.every(key => sameValue(a[key], b[key])) &&
        Object.keys(b).every(key => key in a || IGNORED_KEYS.has(key))
    );
};

// Keyed by image, so that textures sharing one are read once and a replaced image is read again.
const opaqueImages = new WeakMap<object, boolean>();

const readIsOpaque = (image: any): boolean => {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height || typeof document === "undefined") return false;

    try {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true } as any) as any;
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, width, height);

        for (let i = 3; i < data.length; i += 4) {
            if (data[i] !== 255) return false;
        }
        return true;
    } catch {
        // Not something a canvas can draw, or an image from another site: assume the worst.
        return false;
    }
};

const isOpaqueTexture = (texture: any): boolean => {
    if (!texture || texture.format === RGBFormat) return true;

    const { image } = texture;
    if (!image || texture.isVideoTexture) return false;
    if (!opaqueImages.has(image)) opaqueImages.set(image, readIsOpaque(image));
    return opaqueImages.get(image);
};

/**
 * Whether a material hides everything behind it. `transparent` alone does not settle it:
 * Element.setOpacity turns it on even for an opacity of 1, and loading a level always calls it.
 */
export const isOpaqueMaterial = (material: any): boolean => {
    if (!material.transparent) return true;

    return (
        material.opacity >= 1 &&
        material.blending === NormalBlending &&
        Boolean(material.depthWrite) &&
        !material.alphaMap &&
        !material.transmission &&
        isOpaqueTexture(material.map)
    );
};

/** Whether the material runs shader code of its own, which may not work for an InstancedMesh. */
export const hasCustomShader = (material: any): boolean =>
    Boolean(material.isShaderMaterial) ||
    Object.prototype.hasOwnProperty.call(material, "onBeforeCompile");
