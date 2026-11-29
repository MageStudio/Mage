import { TextureLoader, ImageLoader, CubeTextureLoader } from "three";

import env from "../env";
import { buildAssetId } from "../lib/utils/assets";
import { ROOT } from "../lib/constants";
import { ERROR_LOADING_TEXTURE, CUBE_TEXTURES_NOT_LIST } from "../lib/messages";

/**
 * Checks if a path is an absolute URL (with protocol).
 */
const isAbsoluteURL = (path: string): boolean => {
    try {
        new URL(path);
        return true;
    } catch {
        return false;
    }
};

/**
 * Checks if a path is already a fully resolved URL.
 * The engine is agnostic about asset locations - it just needs to know
 * if the path is absolute (use as-is) or relative (prepend base URL).
 */
const isAlreadyResolved = (path: string): boolean => {
    return path && isAbsoluteURL(path);
};

/**
 * Resolves a single asset path to a full URL using MAGE_ASSETS_BASE_URL.
 */
const resolveSinglePath = (path: string): string => {
    // If already a full URL or already contains the API path, return as-is
    if (isAlreadyResolved(path)) {
        return path;
    }

    // Root-relative paths (starting with /) are served from the public folder
    // and should not be modified with base URL
    if (path && path.startsWith("/")) {
        return path;
    }

    const baseUrl = env.MAGE_ASSETS_BASE_URL;
    if (baseUrl) {
        return `${baseUrl}/${path}`;
    }

    // Warn if path contains colon (could be mistaken for protocol) and no base URL is set
    if (path && path.includes(":") && !path.startsWith("/")) {
        console.warn(
            `[Mage] Asset path "${path}" contains a colon but MAGE_ASSETS_BASE_URL is not set. ` +
                `This may cause the browser to interpret it as a protocol scheme. ` +
                `Prepending "./" to make it a relative path.`,
        );
        return `./${path}`;
    }

    return path;
};

/**
 * Resolves asset path(s) to full URL(s) using MAGE_ASSETS_BASE_URL.
 * Handles both single paths (string) and arrays of paths (for cube textures).
 */
const resolveAssetPath = (pathOrPaths: string | string[]): string | string[] => {
    if (Array.isArray(pathOrPaths)) {
        return pathOrPaths.map(p => resolveSinglePath(p));
    }
    return resolveSinglePath(pathOrPaths);
};

export type ImageLoaderType = "image" | "texture" | "cubeTexture";

export type AssetPaths = Record<string, string>;

export type CubeTexturePaths = Record<string, string[]>;

export interface LoadedAssetEntry {
    asset: any;
    promise?: Promise<any>;
}

export class Images {
    declare defaults: Record<string, any>;
    declare imagesDefault: Record<string, any>;
    declare map: Record<string, any>;
    declare numImages: number;
    declare textureLoader: TextureLoader;
    declare imageLoader: ImageLoader;
    declare cubeTexturesLoader: CubeTextureLoader;
    declare images: AssetPaths;
    declare textures: AssetPaths;
    declare cubeTextures: CubeTexturePaths;
    declare loadsByUrl: Record<string, LoadedAssetEntry>;
    declare currentLevel: string;

    constructor() {
        this.defaults = {};

        this.imagesDefault = {};

        this.map = {};
        this.numImages = 0;
        this.textureLoader = new TextureLoader();
        this.imageLoader = new ImageLoader();
        this.cubeTexturesLoader = new CubeTextureLoader();

        this.images = {};
        this.textures = {};

        // in-flight and completed loads, keyed by loader type + resolved url,
        // so the same file is only fetched/decoded once regardless of the id it's loaded under.
        this.loadsByUrl = {};

        this.currentLevel = ROOT;
    }

    get LOADERS(): { IMAGE: "image"; TEXTURE: "texture"; CUBE_TEXTURE: "cubeTexture" } {
        return {
            IMAGE: "image",
            TEXTURE: "texture",
            CUBE_TEXTURE: "cubeTexture",
        };
    }

    getLoaderByType = (type: string): any => {
        switch (type) {
            case this.LOADERS.IMAGE:
                return this.imageLoader;
            case this.LOADERS.TEXTURE:
                return this.textureLoader;
            case this.LOADERS.CUBE_TEXTURE:
                return this.cubeTexturesLoader;
            default:
                return null;
        }
    };

    setCurrentLevel = (level: string): void => {
        this.currentLevel = level;
    };

    areThereImagesToLoad = (): boolean =>
        Object.keys(this.textures).length +
            Object.keys(this.images).length +
            Object.keys(this.cubeTextures).length >
        0;

    load = (
        images: AssetPaths = {},
        textures: AssetPaths = {},
        cubeTextures: CubeTexturePaths = {},
        level?: string,
    ): Promise<any> => {
        this.images = images;
        this.textures = textures;
        this.cubeTextures = cubeTextures;

        if (!this.areThereImagesToLoad()) {
            return Promise.resolve("images");
        }

        const promises = Object.keys(this.textures)
            .map(name => this.loadTextureByName(name, level))
            .concat(Object.keys(this.images).map(name => this.loadImageByName(name, level)))
            .concat(
                Object.keys(this.cubeTextures).map(cubeTexture =>
                    this.loadCubeTextureByName(cubeTexture, level),
                ),
            );

        return Promise.all(promises);
    };

    get(id: string): any {
        return this.map[id] || this.map[buildAssetId(id, this.currentLevel)] || false;
    }

    loadImageByName = (name: string, level?: string): Promise<any> => {
        const path = this.images[name];

        return this.loadAssetByPath(path, name, level, this.LOADERS.IMAGE);
    };

    loadTextureByName = (name: string, level?: string): Promise<any> => {
        const path = this.textures[name];

        return this.loadAssetByPath(path, name, level, this.LOADERS.TEXTURE);
    };

    loadCubeTextureByName = (name: string, level?: string): Promise<any> => {
        const paths = this.cubeTextures[name];

        // TODO(ts): `(!paths) instanceof Array` is always false, so the guard never runs
        // @ts-expect-error: known type error, see the TODO above
        if ((!paths) instanceof Array) {
            console.log(CUBE_TEXTURES_NOT_LIST);
            return Promise.reject();
        }

        return this.loadAssetByPath(paths, name, level, this.LOADERS.CUBE_TEXTURE);
    };

    loadAssetByPath = (
        path: string | string[],
        name: string,
        level?: string,
        loaderType: string = this.LOADERS.TEXTURE,
    ): Promise<any> => {
        const id = buildAssetId(name, level);
        // Resolve the path using MAGE_ASSETS_BASE_URL if available
        const resolvedPath = resolveAssetPath(path);
        // stringified so cube texture path arrays produce a stable key
        const cacheKey = `${loaderType}:${JSON.stringify(resolvedPath)}`;
        const cachedLoad = this.loadsByUrl[cacheKey];

        if (cachedLoad) {
            return cachedLoad.promise.then(asset => {
                // textures carry per-use state (wrap, repeat, offset, encoding), so each id
                // gets its own clone. Clones share the decoded image with the original.
                if (asset && asset.isTexture) {
                    const texture = asset.clone();
                    texture.needsUpdate = true;

                    this.add(id, texture);
                    return texture;
                }

                this.add(id, asset);
                return asset;
            });
        }

        const loader = this.getLoaderByType(loaderType);
        // registered before loading starts: loaders can call back synchronously,
        // and the error path needs to remove this entry so a later call can retry.
        const entry: LoadedAssetEntry = { asset: null };
        this.loadsByUrl[cacheKey] = entry;

        entry.promise = new Promise<any>(resolve => {
            const handleFailure = () => {
                delete this.loadsByUrl[cacheKey];
                resolve(null);
            };

            try {
                loader.load(
                    resolvedPath,
                    asset => {
                        entry.asset = asset;
                        this.add(id, asset);
                        resolve(asset);
                    },
                    () => {},
                    error => {
                        // Log warning but resolve anyway to allow other assets to continue loading
                        console.warn(
                            `[Mage] ${ERROR_LOADING_TEXTURE}`,
                            name,
                            path,
                            error?.message || "",
                        );
                        handleFailure();
                    },
                );
            } catch (e) {
                // Log warning but resolve anyway to allow other assets to continue loading
                console.warn(`[Mage] ${ERROR_LOADING_TEXTURE}`, name, path, e?.message || "");
                handleFailure();
            }
        });

        return entry.promise;
    };

    disposeTexture(id: string): void {
        const texture = this.get(id);
        texture.dispose();

        Object.keys(this.loadsByUrl).forEach(cacheKey => {
            if (this.loadsByUrl[cacheKey].asset === texture) {
                delete this.loadsByUrl[cacheKey];
            }
        });

        this.map[id] = null;
    }

    add(id: string, image: any): void {
        if (id && image) {
            this.map[id] = image;
        }
    }
}

export default new Images();
