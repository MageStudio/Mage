import { ObjectLoader, EventDispatcher } from "three";

import env from "../env";
import Element from "../entities/Element";
import { ENTITY_TYPES } from "../entities/constants";

import { buildGLTFLoader } from "../loaders/GLTFLoader";
import { buildFBXLoader } from "../loaders/FBXLoader";
import { buildOBJMTLLoader } from "../loaders/OBJMTLLoader";
import SkeletonUtils from "./SkeletonUtils";
import { moveRotationBelowRoot, retargetClips } from "./collada";

import { prepareModel, processMaterial } from "../lib/meshUtils";
import { holdSharedResources } from "../lib/sharedResources";
import { buildAssetId } from "../lib/utils/assets";
import { ROOT, COLLISION_DEPENDENCY_PREFIX } from "../lib/constants";
import { ASSETS_MODEL_LOAD_FAIL, DEPRECATIONS } from "../lib/messages";
import { NOOP } from "../lib/functions";
import RequirementsTracer, { REQUIREMENTS_EVENTS } from "../loaders/RequirementsTracer";
import ColladaLoader from "../loaders/ColladaLoader";

export interface ModelLoaderOptions {
    level?: string;
    [key: string]: any;
}

export interface ModelDependencies {
    [key: string]: string;
}

export interface ModelConfig {
    path: string;
    dependencies?: ModelDependencies;
}

export type ModelEntry = string | ModelConfig;

export interface ModelData {
    scene: any;
    animations?: any[];
    extension?: string;
    collisionVariants?: any;
    rawSceneData?: any;
    buildVisualScene?: any;
}

export interface CollisionVariants {
    [variant: string]: any[];
}

interface ModelLoader {
    setOptions: (options?: ModelLoaderOptions) => void;
    load: (path: string, onLoad: (model: any) => void, onProgress?: any, onError?: any) => void;
}

interface ModelLoaderBuild {
    tracer: RequirementsTracer;
    loader: ModelLoader;
}

const EXTENSIONS = {
    JSON: "json",
    GLB: "glb",
    GLTF: "gltf",
    FBX: "fbx",
    OBJ: "obj",
    COLLADA: "dae",
};

const FULL_STOP = ".";

const DEFAULTbuildObjectLoader = (): ModelLoaderBuild => {
    const loader = new ObjectLoader() as ObjectLoader & ModelLoader;
    // Add setOptions for compatibility with the loader interface
    loader.setOptions = () => {};
    return {
        tracer: new RequirementsTracer(),
        loader,
    };
};

const buildColladaLoader = (): ModelLoaderBuild => {
    const tracer = new RequirementsTracer();
    const loader = new ColladaLoader() as ColladaLoader & ModelLoader;
    loader.setOptions = () => {};
    return { tracer, loader };
};

// TODO(ts): the JS GLTF/FBX loader builders infer loaders without `load`/`setOptions`, so `loader` is `any` here
const loaders: { [extension: string]: () => { tracer: RequirementsTracer; loader: any } } = {
    [EXTENSIONS.JSON]: DEFAULTbuildObjectLoader,
    [EXTENSIONS.GLB]: buildGLTFLoader,
    [EXTENSIONS.GLTF]: buildGLTFLoader,
    [EXTENSIONS.FBX]: buildFBXLoader,
    [EXTENSIONS.OBJ]: buildOBJMTLLoader,
    [EXTENSIONS.COLLADA]: buildColladaLoader,
};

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
 * Parses a URL and returns the URL object, or false if not a valid URL.
 * Used by extractExtension to get the pathname.
 */
const isURL = (path: string): URL | false => {
    try {
        return new URL(path);
    } catch {
        return false;
    }
};

/**
 * Checks if a path is already a fully resolved URL.
 * The engine is agnostic about asset locations - it just needs to know
 * if the path is absolute (use as-is) or relative (prepend base URL).
 */
const isAlreadyResolved = (path: string) => {
    return path && isAbsoluteURL(path);
};

/**
 * Resolves an asset path to a full URL.
 * If path is already an absolute URL or contains the API path, returns it as-is.
 * If path is root-relative (starts with /), returns it as-is (served from public folder).
 * If path is relative and MAGE_ASSETS_BASE_URL is set, prepends the base URL.
 * @param {string} path - The asset path (relative or absolute)
 * @returns {string} - The resolved full URL
 */
const resolveAssetPath = (path: string): string => {
    // If already a full URL or already contains the API path, return as-is
    if (isAlreadyResolved(path)) {
        return path;
    }

    // Root-relative paths (starting with /) are served from the public folder
    // and should not be modified with base URL
    if (path && path.startsWith("/")) {
        return path;
    }

    // If MAGE_ASSETS_BASE_URL is set, prepend it to the relative path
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

    // Fallback: return the path as-is (for backwards compatibility)
    return path;
};
const extractExtension = (path: string): string => {
    const url = isURL(path);
    const _extract = (s: string) => s.split(FULL_STOP).slice(-1).pop();

    return url ? _extract(url.pathname) : _extract(path);
};

const getLoaderFromExtension = (
    extension: string,
    options?: ModelLoaderOptions,
): ModelLoaderBuild => {
    const loaderBuilder = loaders[extension] || DEFAULTbuildObjectLoader;
    const { loader, tracer } = loaderBuilder();

    loader.setOptions(options);

    return { tracer, loader };
};

const glbParser = (gltf: any): ModelData | null => {
    // GLTF/GLB loader returns { scene, animations, ... }
    if (!gltf || !gltf.scene) {
        console.error("[Mage] GLB parser received invalid GLTF object:", {
            type: gltf?.constructor?.name,
            keys: gltf ? Object.keys(gltf) : [],
        });
        return null;
    }

    const { scene, animations } = gltf;
    scene.traverse(object => {
        if (object.isMesh) {
            object.castShadow = true;
        }
        if (object.isSkinnedMesh) {
            object.frustumCulled = false;
        }
    });

    return {
        animations,
        scene,
    };
};
const gltfParser = (gltf: any): ModelData | null => {
    // GLTF loader returns { scene, animations, ... }
    if (!gltf || !gltf.scene) {
        console.error("[Mage] GLTF parser received invalid GLTF object:", {
            type: gltf?.constructor?.name,
            keys: gltf ? Object.keys(gltf) : [],
        });
        return null;
    }

    gltf.scene.traverse(node => {
        if (node.isSkinnedMesh) {
            node.frustumCulled = false;
        }
    });

    return { scene: gltf.scene, animations: gltf.animations };
};
const defaultParser = (scene: any): ModelData | null => {
    // Validate the scene is a proper THREE.js object
    if (!scene || typeof scene.traverse !== "function") {
        console.error("[Mage] Default parser received invalid scene object:", {
            type: scene?.constructor?.name,
            isObject3D: scene?.isObject3D,
            keys: scene ? Object.keys(scene) : [],
        });
        return null;
    }
    return { scene };
};
const colladaParser = (collada: any): ModelData | null => {
    // Collada loader returns { animations, scene, ... }
    if (!collada || !collada.scene) {
        console.error("[Mage] Collada parser received invalid object:", {
            type: collada?.constructor?.name,
            keys: collada ? Object.keys(collada) : [],
        });
        return null;
    }

    const { animations, scene, rawSceneData, buildVisualScene } = collada;
    scene.traverse(node => {
        if (node.isSkinnedMesh) {
            node.frustumCulled = false;
        }
    });

    return {
        animations,
        scene,
        rawSceneData,
        buildVisualScene,
    };
};
const fbxParser = (scene: any): ModelData | null => {
    // Validate the FBX loader returned a proper THREE.js object
    if (!scene || typeof scene.traverse !== "function") {
        console.error("[Mage] FBX parser received invalid scene object:", {
            type: scene?.constructor?.name,
            isObject3D: scene?.isObject3D,
            keys: scene ? Object.keys(scene) : [],
        });
        return null;
    }

    scene.traverse(node => {
        if (node.isSkinnedMesh) {
            node.frustumCulled = false;
            processMaterial(node.material, material => (material.skinning = true));
        }
    });

    return { scene, animations: scene.animations };
};

const getModelParserFromExtension = (extension: string): ((model: any) => ModelData | null) =>
    ({
        [EXTENSIONS.JSON]: defaultParser,
        [EXTENSIONS.GLB]: glbParser,
        [EXTENSIONS.GLTF]: gltfParser,
        [EXTENSIONS.COLLADA]: colladaParser,
        [EXTENSIONS.FBX]: fbxParser,
    })[extension] || defaultParser;

const hasAnimations = (animations: any[] = []) => animations.length > 0;

class Models extends EventDispatcher {
    declare map: { [name: string]: ModelData };
    declare models: { [name: string]: ModelEntry };
    declare currentLevel: string;

    constructor() {
        super();
        this.map = {};
        this.models = {};
        this.currentLevel = ROOT;
    }

    onMissingRequirements = (modelname: string, cb: (event?: any) => void = NOOP): void => {
        this.addEventListener(`${REQUIREMENTS_EVENTS.MISSING}:${modelname}`, cb);
    };

    setCurrentLevel = (level: string): void => {
        this.currentLevel = level;
    };

    getModel = (name: string, options: object = {}): Element | false => {
        console.warn(DEPRECATIONS.MODELS_GETMODEL);
        return this.create(name, options);
    };

    get = (name: string, options: object = {}): Element | false => {
        console.warn(DEPRECATIONS.MODELS_GET);
        return this.create(name, options);
    };

    create = (name: string, options: object = {}): Element | false => {
        const builtAssetId = buildAssetId(name, this.currentLevel);
        const modelData = this.map[name] || this.map[builtAssetId];

        if (!modelData) {
            console.warn(
                `[Mage] Model "${name}" not found in map. Available: ${Object.keys(this.map).join(", ")}`,
            );
            return false;
        }

        const { scene, extension, collisionVariants } = modelData;
        let { animations } = modelData;

        // Debug: Log model structure
        console.log(`[Mage] Creating model "${name}":`, {
            hasScene: !!scene,
            sceneType: scene?.type,
            childrenCount: scene?.children?.length,
            animations: animations?.length || 0,
            extension,
        });

        // Debug: Check for meshes in the scene
        let meshCount = 0;
        let skinnedMeshCount = 0;
        scene?.traverse?.(node => {
            if (node.isMesh) meshCount++;
            if (node.isSkinnedMesh) skinnedMeshCount++;
        });
        console.log(
            `[Mage] Model "${name}" contains: ${meshCount} meshes, ${skinnedMeshCount} skinned meshes`,
        );

        // Validate that scene is a valid THREE.js object with required methods
        if (!scene || typeof scene.clone !== "function" || typeof scene.traverse !== "function") {
            console.warn(
                `[Mage] Model "${name}" has invalid scene object. Got:`,
                Object.keys(modelData),
            );
            return false;
        }

        const elementOptions = {
            name,
            builtAssetId,
            ...options,
        };

        let model;

        // Check if the scene contains any skinned meshes
        let hasSkinnedMeshes = false;
        scene.traverse(node => {
            if (node.isSkinnedMesh) {
                hasSkinnedMeshes = true;
            }
        });

        // Use SkeletonUtils.clone for models with skinned meshes OR animations
        // Regular clone() doesn't properly handle skeleton binding
        const useSkeletonClone = hasAnimations(animations) || hasSkinnedMeshes;

        try {
            if (useSkeletonClone) {
                model = SkeletonUtils.clone(scene);
            } else {
                model = scene.clone();
            }
        } catch (cloneError) {
            console.error(`[Mage] Error cloning model "${name}":`, cloneError);
            return false;
        }

        if (extension === EXTENSIONS.COLLADA) {
            if (hasAnimations(animations)) {
                animations = retargetClips(animations, scene, model);
            }
            if (hasSkinnedMeshes) {
                moveRotationBelowRoot(model);
            }
        }

        // Reset root transform inherited from FBX/model file.
        // The FBXLoader applies the file's internal root node transforms (position, rotation)
        // to the scene graph, which then becomes the Element body. This causes models to
        // appear at the FBX authoring position instead of the origin. The entity's own
        // position/rotation (set by the Importer or editor) should be the sole determinant
        // of where the model appears in the scene.
        model.position.set(0, 0, 0);
        model.rotation.set(0, 0, 0);
        model.quaternion.identity();

        // Validate the cloned model
        const preparedBody = prepareModel(model);

        if (!preparedBody) {
            console.warn(`[Mage] Model "${name}" failed to prepare after cloning`);
            return false;
        }

        // IMPORTANT: body must come AFTER elementOptions spread to ensure
        // our preparedBody is used, not any 'body' property from saved options
        const element = new Element({
            ...elementOptions,
            body: preparedBody,
        });

        // Every copy shares the geometries and textures of the file.
        holdSharedResources(preparedBody);

        element.setEntityType(ENTITY_TYPES.MODEL.TYPE);
        element.setEntitySubtype(ENTITY_TYPES.MODEL.SUBTYPES.DEFAULT);

        // Every instance of this asset shares the same precomputed hull sets;
        // which one it uses is a per-instance physics option.
        if (collisionVariants) {
            element.setCollisionVariants(collisionVariants);
        }

        if (hasAnimations(animations)) {
            element.addAnimationHandler(animations);
        }

        // Debug: Log element body info
        const body = element.getBody?.();
        if (body) {
            console.log(`[Mage] Element "${name}" body:`, {
                type: body.type,
                visible: body.visible,
                position: body.position?.toArray?.(),
                scale: body.scale?.toArray?.(),
                childrenCount: body.children?.length,
            });
        }

        return element;
    };

    storeModel = (name: string, model: ModelData, extension: string): void => {
        model.extension = extension;
        this.map[name] = model;
    };

    /**
     * Fetch the convex hull sets a model depends on.
     *
     * These arrive as ordinary asset dependencies keyed "collision:<variant>",
     * so a model can offer several — a high-fidelity set and a cheap one, say —
     * and each placed instance chooses by name. The points are precomputed by
     * the editor, so nothing is decomposed at runtime.
     *
     * A variant that fails to load is skipped rather than rejected: the
     * collider degrades to the single hull the engine computes itself, which is
     * a worse shape but still a working collider.
     *
     * @param {object} options - loader options, which carry the dependencies
     * @returns {Promise<object>} { [variant]: hull[] }, empty when there are none
     */
    loadCollisionVariants = async (
        options: ModelLoaderOptions = {},
    ): Promise<CollisionVariants> => {
        const entries = Object.keys(options).filter(key =>
            key.startsWith(`${COLLISION_DEPENDENCY_PREFIX}:`),
        );

        if (!entries.length) return {};

        console.log(`[Mage] Loading ${entries.length} collision variant(s):`, entries.join(", "));

        const variants: CollisionVariants = {};

        await Promise.all(
            entries.map(async key => {
                const variant = key.slice(COLLISION_DEPENDENCY_PREFIX.length + 1);
                const path = resolveAssetPath(options[key]);

                try {
                    const response = await fetch(path);
                    if (!response.ok) {
                        throw new Error(`${response.status} ${response.statusText}`);
                    }

                    const payload = await response.json();
                    if (Array.isArray(payload?.hulls) && payload.hulls.length) {
                        variants[variant] = payload.hulls;
                        console.log(
                            `[Mage] Loaded collision variant "${variant}": ` +
                                `${payload.hulls.length} hulls from ${path}`,
                        );
                    } else {
                        // Loaded, but there was nothing usable in it — worth
                        // distinguishing from a failed request, since the
                        // symptom (no variant offered) is identical.
                        console.warn(
                            `[Mage] Collision variant "${variant}" at ${path} contains no hulls`,
                            payload,
                        );
                    }
                } catch (error) {
                    console.warn(
                        `[Mage] Failed to load collision variant "${variant}" from ${path}; ` +
                            `falling back to a computed hull:`,
                        error?.message || error,
                    );
                }
            }),
        );

        return variants;
    };

    loadModels = (models: { [name: string]: ModelEntry }, level?: string): Promise<any> => {
        this.models = models;

        const keys = Object.keys(models);

        if (!keys.length) {
            return Promise.resolve("models");
        }

        const options = { level };

        return Promise.all(keys.map(name => this.loadAssetByName(name, options))).catch(e => {
            console.log(ASSETS_MODEL_LOAD_FAIL);
            console.log(e);

            return Promise.resolve();
        });
    };

    loadAssetByName = (name: string, options?: ModelLoaderOptions): Promise<any> => {
        if (!this.models[name]) {
            return Promise.resolve();
        }

        const modelConfig = this.models[name];

        // Support both string paths and objects with path + dependencies
        // String format: "models/mymodel.fbx"
        // Object format: { path: "models/mymodel.fbx", dependencies: { texture: "textures/tex.png" } }
        if (typeof modelConfig === "string") {
            return this.loadAssetByPath(modelConfig, name, options);
        } else if (modelConfig && typeof modelConfig === "object") {
            const { path, dependencies = {} } = modelConfig;
            return this.loadAssetByPath(path, name, { ...options, ...dependencies });
        }

        return Promise.resolve();
    };

    loadAssetByPath = (
        path: string,
        name: string,
        options: ModelLoaderOptions = {},
    ): Promise<ModelData | null | undefined> => {
        const { level } = options;
        const id = buildAssetId(name, level);
        // Resolve the path using MAGE_ASSETS_BASE_URL if available
        const resolvedPath = resolveAssetPath(path);
        const extension = extractExtension(path);
        const { loader, tracer } = getLoaderFromExtension(extension, options);
        const parser = getModelParserFromExtension(extension);

        tracer.addEventListener(REQUIREMENTS_EVENTS.MISSING, ({ requirements }: any) => {
            this.dispatchEvent({
                type: `${REQUIREMENTS_EVENTS.MISSING}:${name}`,
                requirements: requirements,
            });
        });

        return new Promise<ModelData | null>(resolve => {
            loader.load(
                resolvedPath,
                async (model: any) => {
                    const parsedModel = parser(model);

                    if (parsedModel) {
                        // Hull sets travel with the model so an instance can
                        // pick a variant at realize time without another fetch.
                        parsedModel.collisionVariants = await this.loadCollisionVariants(options);
                        this.storeModel(id, parsedModel, extension);
                    }

                    resolve(parsedModel);
                },
                NOOP,
                (error: any) => {
                    // Log error but resolve anyway to allow other assets to continue loading
                    console.warn(
                        `[Mage] Failed to load model "${name}" from ${resolvedPath}:`,
                        error?.message || error,
                    );
                    resolve(null);
                },
            );
        });
    };
}

export default new Models();
