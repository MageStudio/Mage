import { fetch } from "whatwg-fetch";
import { getWindow } from "./window";
import {
    Line,
    Cube,
    ENTITY_TYPES,
    Sphere,
    Cylinder,
    Cone,
    Box,
    CurveLine,
    Plane,
    Sprite,
} from "../entities";
import Camera from "../entities/camera";
import Models from "../models/Models";
import PointLight from "../lights/pointLight";
import AmbientLight from "../lights/ambientLight";
import SpotLight from "../lights/SpotLight";
import HemisphereLight from "../lights/HemisphereLight";
import SunLight from "../lights/SunLight";
import Sound from "../audio/sound";
import AmbientSound from "../audio/ambientSound";
import DirectionalSound from "../audio/directionalSound";
import Particles from "../fx/particles/Particles";
import { difference } from "../lib/array";
import { omit } from "../lib/object";
import { MATERIALS, MATERIAL_PROPERTIES_MAP, TEXTURES } from "../lib/constants";
import Scripts from "../scripts/Scripts";
import Config from "./config";
import {
    SCRIPT_NOT_FOUND,
    NO_VALID_LEVEL_DATA_PROVIDED,
    IMPORTER_ERROR_ELEMENT_CREATION,
    IMPORTER_ERROR_UNKNOWN_ELEMENT_SUBTYPE,
    IMPORTER_ERROR_LIGHT_CREATION,
    IMPORTER_ERROR_SOUND_CREATION,
    IMPORTER_ERROR_PARTICLE_CREATION,
} from "../lib/messages";
import Sky from "../fx/scenery/Sky";
import Skybox from "../fx/scenery/Skybox";
import Water from "../fx/materials/Water";
import MirrorElement from "../fx/materials/MirrorElement";
import Element from "../entities/Element";
import type Entity from "../entities/Entity";
import { Color, Object3D } from "three";
import { ownMaterials } from "../lib/meshUtils";
import Universe from "./universe";
import Images from "../images/Images";
import Scene from "./Scene";
import Physics from "../physics";

// Serialized level data (a level snapshot). Entries are unvalidated JSON.
export interface LevelData {
    elements?: any[];
    lights?: any[];
    audio?: any[];
    sounds?: any[];
    cameras?: any[];
    particles?: any[];
    [key: string]: any;
}

export interface ImportOptions {
    skipPosition?: boolean;
    skipRotation?: boolean;
    skipQuaternion?: boolean;
    skipScale?: boolean;
    skipOpacity?: boolean;
    skipName?: boolean;
    skipWorldTransform?: boolean;
    skipTags?: boolean;
    // false keeps the scene camera unchanged when a game camera is imported
    applyToSceneCamera?: boolean;
    [key: string]: any;
}

export interface LevelSnapshotSource {
    url?: string;
    data?: LevelData;
    options?: ImportOptions;
}

// Scene cameras whose follow settings came from level data rather than from a script.
const importedFollows = new WeakSet<Camera>();

// class responsible for importing level data from a file
// THREE's type name for MATERIALS.BASIC, as written to `materials[].type` by Element.toJSON.
const BASIC_MATERIAL_TYPE = "MeshBasicMaterial";

export class Importer {
    // Importer gets config, containing either a level or a url
    static importLevelSnapshot({
        url,
        data,
        options = {},
    }: LevelSnapshotSource = {}): Promise<any> {
        if (getWindow() && url) {
            return fetch(url)
                .then(res => res.json())
                .then(data => data || {})
                .then(data => Importer.parseLevelData(data, options))
                .catch(() => Promise.resolve());
        } else if (data) {
            return Promise.resolve(Importer.parseLevelData(data, options));
        }

        console.warn(NO_VALID_LEVEL_DATA_PROVIDED);
        return Promise.resolve();
    }

    static completeCommonCreationSteps(
        element: any,
        elementData: any,
        options: ImportOptions = {},
    ): void {
        const {
            skipPosition = false,
            skipRotation = false,
            skipQuaternion = false,
            skipScale = false,
            skipOpacity = false,
            skipName = false,
            skipWorldTransform = false,
            skipTags = false,
        } = options;

        /// position
        if (!skipPosition) element.setPosition(elementData.position);

        // rotation
        if (!skipRotation) element.setRotation(elementData.rotation);

        // quaternion
        if (!skipQuaternion) element.setQuaternion(elementData.quaternion);

        // scale
        if (!skipScale) element.setScale(elementData.scale);

        // opacity
        if (!skipOpacity) element.setOpacity(elementData.opacity);

        // name
        if (!skipName) {
            element.setUuid(elementData.uuid);
            element.setName(elementData.name);
        }

        // world transform
        //
        // Only apply the saved world transform to ROOT elements. For an element
        // that will be parented (parentUUID set), its saved LOCAL transform plus
        // parent.add() already reproduces the correct world transform. Writing the
        // world-space position/quaternion into the element's LOCAL slot here and
        // then parenting would re-apply the parent's transform on top, mis-placing
        // (and, under a scaled parent, mis-scaling) the child on reload.
        if (!skipWorldTransform && !elementData.parentUUID && elementData.worldTransform) {
            element.setWorldTransform(elementData.worldTransform);
        }

        // adding scripts
        if (elementData.scripts && elementData.scripts.length) {
            elementData.scripts.forEach(scriptData => {
                if (Scripts.has(scriptData.name)) {
                    const { name, options } = scriptData;
                    element.addScript(name, options);
                } else {
                    console.warn(SCRIPT_NOT_FOUND, scriptData.name);
                }
            });
        }

        // setting data
        Object.keys(elementData.data).forEach(k => {
            element.setData(k, elementData.data[k]);
        });

        // setting tags
        if (!skipTags && elementData.tags) {
            element.addTags(elementData.tags);
        }

        // floating label
        if (elementData.label) {
            element.setLabel(elementData.label);
        }
    }

    /**
     * A model's materials come from its file. Only rebuild them when the author chose a
     * material type. Saves from before `materialTypeChosen` existed always carry BASIC,
     * so there a non-BASIC type or all-Basic saved materials count as a choice.
     */
    static shouldApplyMaterialType(element: any, elementData: any): boolean {
        if (!element.isModel || !element.isModel()) {
            return true;
        }

        if (typeof elementData.materialTypeChosen === "boolean") {
            return elementData.materialTypeChosen;
        }

        if (elementData.materialType !== MATERIALS.BASIC) {
            return true;
        }

        return elementData.materials.every(
            material => material && material.type === BASIC_MATERIAL_TYPE,
        );
    }

    // Saved colours are plain { r, g, b } objects, which THREE ignores when they are set on a
    // material. Turn them back into Color instances (the values are already linear).
    static reviveColors(options: Record<string, any>): Record<string, any> {
        const revived = { ...options };
        Object.keys(revived).forEach(key => {
            const value = revived[key];
            if (
                value &&
                typeof value === "object" &&
                !value.isColor &&
                ["r", "g", "b"].every(channel => typeof value[channel] === "number")
            ) {
                revived[key] = new Color(value.r, value.g, value.b);
            }
        });
        return revived;
    }

    // Copies every saved value the live material also has (colour, opacity, wireframe, side...).
    // The material type and anything the live material lacks stay as the file made them.
    static restoreSavedMaterialValues(element: any, savedMaterials: any[]): void {
        const materials = element.getMaterials();
        materials.forEach((material, index) => {
            const saved = savedMaterials[index];
            if (!saved) return;

            Object.keys(saved).forEach(key => {
                const value = saved[key];
                const current = material[key];
                if (key === "type" || current === undefined || current === null) return;

                if (current.isColor) {
                    if (value && typeof value.r === "number") {
                        current.setRGB(value.r, value.g, value.b);
                    }
                } else if (current.isVector2) {
                    if (value && typeof value.x === "number") {
                        current.set(value.x, value.y);
                    }
                } else if (typeof current !== "object" && typeof value === typeof current) {
                    material[key] = value;
                }
            });
            material.needsUpdate = true;
        });
    }

    static async completeElementCreation(
        element: any,
        elementData: any,
        options?: ImportOptions,
    ): Promise<void> {
        Importer.completeCommonCreationSteps(element, elementData, options);

        // setting material
        if (
            elementData.materials &&
            elementData.materials.length &&
            Importer.shouldApplyMaterialType(element, elementData)
        ) {
            const defaultMaterialOptionKeys = MATERIAL_PROPERTIES_MAP[elementData.materialType];
            const revive = element.isModel && element.isModel();
            const materialOptions = elementData.materials.map(saved => {
                const options = omit(
                    difference(Object.keys(saved), defaultMaterialOptionKeys),
                    saved,
                );
                return revive ? Importer.reviveColors(options) : options;
            });
            element.setMaterialsFromName(elementData.materialType, materialOptions);
        } else if (
            elementData.materials &&
            elementData.materialTypeChosen === false &&
            element.isModel &&
            element.isModel()
        ) {
            // The file's materials stay, but edits (setColor, wireframe...) live only in the saved data.
            Importer.restoreSavedMaterialValues(element, elementData.materials);
        }

        // setting textures
        if (elementData.textures) {
            const parsedTextures = JSON.parse(elementData.textures);
            element.setNormalScale();

            // Use for...of loop to properly await texture loading before applying
            for (const textureType of Object.keys(parsedTextures)) {
                const { id, options, assetPath } = parsedTextures[textureType];

                // If texture not already loaded and we have an assetPath, load it first
                // assetPath is relative like "textures/mytexture.png"
                // Images.loadAssetByPath will resolve the path using MAGE_ASSETS_BASE_URL
                if (!Images.get(id) && assetPath) {
                    try {
                        // Pass the relative assetPath - resolveAssetPath in Images will add the base URL
                        await Images.loadAssetByPath(assetPath, id, Images.currentLevel);
                    } catch {
                        console.warn(`[Mage] Failed to load texture: ${id} from ${assetPath}`);
                    }
                }

                element.setTexture(id, textureType, { ...options, assetPath });
            }
        }

        // setting shadow properties
        if (elementData.shadow) {
            const castShadow = elementData.shadow.cast;
            const receiveShadow = elementData.shadow.receive;

            if (castShadow !== undefined) {
                element.getBody().castShadow = castShadow;
            }
            if (receiveShadow !== undefined) {
                element.getBody().receiveShadow = receiveShadow;
            }

            // For models, also traverse children
            if (element.isModel()) {
                element.getBody().traverse(child => {
                    if (castShadow !== undefined) {
                        child.castShadow = castShadow;
                    }
                    if (receiveShadow !== undefined) {
                        child.receiveShadow = receiveShadow;
                    }
                });
            }
        }

        // Record physics intent, but defer body creation. The scene hierarchy
        // isn't wired up yet at this point, so a parent + its rigidly-attached
        // children can't be resolved into a single (compound) body until after
        // the parenting passes below. Importer.realizePhysics() does that.
        //
        // Sky/Skybox are pure visual backdrops with no collider UI. They serialize
        // default physics options like every Element (toJSON always writes them),
        // but a Sky is a huge (~10k unit) box rendered on BackSide — realizing it
        // as a SOLID static box traps every dynamic body inside it and blows up the
        // Bullet solver. Never give a backdrop a collider.
        if (elementData.physics?.options && !Importer.isNonCollidableBackdrop(element)) {
            element.enablePhysics({ ...elementData.physics.options, deferPhysics: true });
        }
    }

    // Sky and Skybox scenery are visual-only backdrops that must never collide.
    static isNonCollidableBackdrop(element: any): boolean {
        const subtype = element.getEntitySubtype && element.getEntitySubtype();
        return (
            subtype === ENTITY_TYPES.SCENERY.SUBTYPES.SKY ||
            subtype === ENTITY_TYPES.SCENERY.SUBTYPES.SKYBOX
        );
    }

    // True if any ancestor of `element` already owns physics — meaning `element`
    // is a welded child that belongs in an ancestor's compound body, not a root.
    static hasPhysicsEnabledAncestor(element: any): boolean {
        let current = element.getParent && element.getParent();
        while (current) {
            // A trigger is not a solid body: what is under it doesn't weld to it.
            if (
                current.isPhysicsEnabled &&
                current.isPhysicsEnabled() &&
                !(current.isTrigger && current.isTrigger())
            ) {
                return true;
            }
            current = current.getParent ? current.getParent() : null;
        }
        return false;
    }

    // Build physics bodies now that the full hierarchy exists. Each physics
    // subtree root (physics-enabled, no physics ancestor) is realized once;
    // realizeSubtree folds its welded descendants into one compound body.
    static realizePhysics(elements: any[]): void {
        for (const elementData of elements) {
            if (!elementData.physics?.options) continue;
            const element = Universe.getByUUID(elementData.uuid) as Element;
            if (!element || !element.isPhysicsEnabled()) continue;
            // A trigger gets its own shape under any parent.
            const isTrigger = element.isTrigger && element.isTrigger();
            if (!isTrigger && Importer.hasPhysicsEnabledAncestor(element)) continue;
            // Contain per-element realize failures (e.g. an invalid standalone
            // NONE collider): surface them loudly, but don't let one bad object
            // abort physics for the entire level.
            try {
                Physics.realizeSubtree(element);
            } catch (error) {
                console.error(
                    `[Mage] Failed to realize physics for element ${elementData.uuid}:`,
                    error,
                );
            }
        }
    }

    static completeLightCreation(light: any, lightData: any, options?: ImportOptions): void {
        // always setting skipOpacity to true
        Importer.completeCommonCreationSteps(light, lightData, { ...options, skipOpacity: true });

        // setting color and intensity
        light.setColor(lightData.color);
        light.setIntensity(lightData.intensity);

        // setting castShadow
        if (lightData.castShadow !== undefined) {
            light.setCastShadow(lightData.castShadow);
        }

        // setting light-specific properties
        if (lightData.distance !== undefined) {
            light.setDistance(lightData.distance);
        }

        if (lightData.decay !== undefined) {
            light.setDecay(lightData.decay);
        }

        if (lightData.angle !== undefined) {
            light.setAngle(lightData.angle);
        }

        if (lightData.penumbra !== undefined) {
            light.setPenumbra(lightData.penumbra);
        }

        // setting shadow properties
        if (lightData.shadowCamera) {
            const { near, far } = lightData.shadowCamera;
            light.setShadowCameraNearFar(near, far);
        }

        if (lightData.bias !== undefined) {
            light.setBias(lightData.bias);
        }

        if (lightData.mapSize !== undefined) {
            light.setMapSize(lightData.mapSize);
        }

        // sun shadow square: saved fields only, so a sun without them stays as it was
        if (lightData.shadowArea !== undefined && light.setShadowArea) {
            light.setShadowArea(lightData.shadowArea);
        }

        if (lightData.shadowSoftness !== undefined && light.setShadowSoftness) {
            light.setShadowSoftness(lightData.shadowSoftness);
        }

        if (lightData.shadowFollow !== undefined && light.setShadowFollow) {
            const { shadowFollow } = lightData;
            const { mode, target } =
                typeof shadowFollow === "string"
                    ? { mode: shadowFollow, target: null }
                    : shadowFollow;
            light.setShadowFollow(mode, target);
        }

        // setting target for directional/sun lights
        if (lightData.target !== undefined) {
            const targetElement = new Element({ body: new Object3D() });
            Importer.completeCommonCreationSteps(targetElement, lightData.target, options);
            light.setTarget(targetElement);
        }
    }

    static completeSkyCreation(sky: any, skyData: any, options?: ImportOptions): void {
        // calling completeElementCreation to set position, rotation, quaternion, scale, opacity, name, material, textures, scripts, and data
        Importer.completeCommonCreationSteps(sky, skyData, { ...options, skipScale: true });

        const {
            turbidity,
            rayleigh,
            luminance,
            mieCoefficient,
            mieDirectionalG,
            sunInclination,
            sunAzimuth,
            sunDistance,
        } = skyData.options;

        if (turbidity !== undefined) {
            sky.setTurbidity(turbidity);
        }
        if (rayleigh !== undefined) {
            sky.setRayleigh(rayleigh);
        }
        if (luminance !== undefined) {
            sky.setLuminance(luminance);
        }
        if (mieCoefficient !== undefined) {
            sky.setMieCoefficient(mieCoefficient);
        }
        if (mieDirectionalG !== undefined) {
            sky.setMieDirectionalG(mieDirectionalG);
        }
        if (sunInclination !== undefined && sunAzimuth !== undefined && sunDistance !== undefined) {
            sky.setSun(sunInclination, sunAzimuth, sunDistance);
        }
    }

    static completeSkyboxCreation(skybox: any, skyboxData: any, options?: ImportOptions): void {
        Importer.completeCommonCreationSteps(skybox, skyboxData, { ...options, skipScale: true });
        // Skybox texture is set during construction via the texture option
        // No additional setup needed beyond common creation steps
    }

    static completeWaterCreation(water: any, waterData: any, options?: ImportOptions): void {
        Importer.completeCommonCreationSteps(water, waterData, { ...options, skipScale: true });

        const waterOptions = waterData.options || {};
        const { alpha, distortionScale, size } = waterOptions;

        if (alpha !== undefined) {
            water.setAlpha(alpha);
        }
        if (distortionScale !== undefined) {
            water.setDistortionScale(distortionScale);
        }
        if (size !== undefined) {
            water.setSize(size);
        }
    }

    static completeMirrorCreation(mirror: any, mirrorData: any, options?: ImportOptions): void {
        Importer.completeCommonCreationSteps(mirror, mirrorData, options);

        const mirrorOptions = mirrorData.options || {};
        const { color, clipBias } = mirrorOptions;

        if (color !== undefined) {
            mirror.setColor(color);
        }
        if (clipBias !== undefined) {
            mirror.setClipBias(clipBias);
        }
    }

    static async completeSpriteCreation(
        sprite: any,
        spriteData: any,
        options?: ImportOptions,
    ): Promise<void> {
        // calling completeElementCreation to set position, rotation, quaternion, scale, opacity, name, material, textures, scripts, and data
        await Importer.completeElementCreation(sprite, spriteData, options);

        const { width, height, spriteTexture, anisotropy, sizeAttenuation, depthTest, depthWrite } =
            spriteData;

        if (width !== undefined) {
            sprite.setWidth(width);
        }
        if (height !== undefined) {
            sprite.setHeight(height);
        }
        if (spriteTexture !== undefined) {
            sprite.setTexture(spriteTexture, TEXTURES.MAP);
        }
        if (anisotropy !== undefined) {
            sprite.setAnisotropy(anisotropy);
        }
        if (sizeAttenuation !== undefined) {
            sprite.setSizeAttenuation(sizeAttenuation);
        }
        if (depthTest !== undefined) {
            sprite.setDepthTest(depthTest);
        }
        if (depthWrite !== undefined) {
            sprite.setDepthWrite(depthWrite);
        }
    }

    static completeSoundCreation(sound: any, soundData: any, options?: ImportOptions): void {
        Importer.completeCommonCreationSteps(sound, soundData, {
            ...options,
            skipOpacity: true,
            skipScale: true,
        });

        // setting sound-specific properties
        if (soundData.volume !== undefined) {
            sound.setVolume(soundData.volume);
        }
        if (soundData.detune !== undefined) {
            sound.detune(soundData.detune);
        }
    }

    static async completeParticleCreation(
        emitter: any,
        particleData: any,
        options?: ImportOptions,
    ): Promise<void> {
        Importer.completeCommonCreationSteps(emitter, particleData, {
            ...options,
            skipOpacity: true,
        });

        // Load particle texture if one was saved
        const particleOptions = particleData.options || {};
        // an already loaded texture was picked up when the emitter was created
        if (
            particleOptions.texture &&
            particleOptions.textureAssetPath &&
            !Images.get(particleOptions.texture)
        ) {
            try {
                await Images.loadAssetByPath(
                    particleOptions.textureAssetPath,
                    particleOptions.texture,
                    Images.currentLevel,
                );
                // Rebuild so the texture is applied to the particle system
                if (emitter.rebuild) {
                    emitter.rebuild();
                }
            } catch (error) {
                console.warn(
                    "[Mage] Failed to load particle texture:",
                    particleOptions.textureAssetPath,
                    error,
                );
            }
        }
    }

    static async parseLevelData(data: LevelData = {}, options: ImportOptions = {}): Promise<any> {
        const {
            elements = [],
            lights = [],
            audio = [],
            sounds = [],
            cameras = [],
            particles = [],
        } = data;
        // Support both 'audio' and 'sounds' keys for backwards compatibility
        const allSounds = [...audio, ...sounds];

        // Taken now: by the end of a slow import, Scene may hold another level's camera.
        const sceneCamera = Scene.getCamera();
        let sceneCameraFollow = null;

        // Process cameras - create game camera entity and apply settings to scene camera
        for (const cameraData of cameras) {
            if (cameraData.entitySubType === ENTITY_TYPES.CAMERA.SUBTYPES.GAME) {
                // Use config defaults, but prefer saved values if they're reasonable
                // (old default was 100, which is too small for most scenes)
                const configFar = Config.camera().far;
                const savedFar = cameraData.far;
                const cameraFar = savedFar && savedFar > 100 ? savedFar : configFar;

                // Create a Camera entity that will appear in the hierarchy (for editor)
                const gameCamera = new Camera({
                    name: cameraData.name || "Game Camera",
                    fov: cameraData.fov || Config.camera().fov,
                    near: cameraData.near || Config.camera().near,
                    far: cameraFar,
                    serializable: true,
                });
                gameCamera.setEntitySubtype(ENTITY_TYPES.CAMERA.SUBTYPES.GAME);

                // Set position and rotation
                if (cameraData.position) gameCamera.setPosition(cameraData.position);
                if (cameraData.rotation) gameCamera.setRotation(cameraData.rotation);

                // Set uuid and name for persistence
                if (cameraData.uuid) gameCamera.setUuid(cameraData.uuid);
                if (cameraData.name) gameCamera.setName(cameraData.name);

                // Add tags for selectability in editor
                if (cameraData.tags) gameCamera.addTags(cameraData.tags);

                if (cameraData.follow) gameCamera.setFollow(cameraData.follow);

                // Add to Scene.elements so it appears in hierarchy
                // (cast: Camera.getPosition's return type does not match Entity's, see its TODO(ts))
                Scene.add(gameCamera.getBody(), gameCamera as unknown as Entity);

                // Optionally apply game camera settings to the scene's rendering camera.
                // Callers can set options.applyToSceneCamera = false to keep the scene camera unchanged.
                if (options.applyToSceneCamera !== false) {
                    if (cameraData.position) sceneCamera.setPosition(cameraData.position);
                    if (cameraData.rotation) sceneCamera.setRotation(cameraData.rotation);
                    if (cameraData.fov) sceneCamera.setFov(cameraData.fov);
                    if (cameraData.near) sceneCamera.setNear(cameraData.near);
                    sceneCamera.setFar(cameraFar);
                    sceneCameraFollow = cameraData.follow ?? null;
                    // Drop what an earlier import set, but keep what a script set in onCreate.
                    if (importedFollows.delete(sceneCamera)) sceneCamera.setFollow(null);
                }
            }
        }

        // What each model name was last read from, so that copies of a model read its file once.
        const loadedModels = new Map<string, { source: string; result: any }>();

        // Use for...of to properly await async completeElementCreation calls
        for (const elementData of elements) {
            try {
                // Check entityType for models (entitySubType would be MODEL.SUBTYPE.DEFAULT)
                if (elementData.entityType === ENTITY_TYPES.MODEL.TYPE) {
                    const { options: modelOptions = {} } = elementData;
                    const { name, assetPath, dependencies = {}, ...rest } = modelOptions;

                    if (!name) {
                        console.warn(`[Mage] Model element missing name in options:`, elementData);
                        continue;
                    }

                    // Load the model first if it's not already loaded
                    // This handles page refresh in the editor where models need to be reloaded
                    if (assetPath) {
                        const source = JSON.stringify([assetPath, dependencies]);
                        const loaded = loadedModels.get(name);

                        // Another file can use the same name, or a script can load over it.
                        if (loaded?.source !== source || Models.map[name] !== loaded.result) {
                            const result = await Models.loadAssetByPath(
                                assetPath,
                                name,
                                dependencies,
                            );
                            if (result) {
                                loadedModels.set(name, { source, result });
                            } else {
                                console.warn(
                                    `[Mage] Failed to load model "${name}" from ${assetPath}`,
                                );
                            }
                        }
                    }

                    const model = Models.create(name, { assetPath, dependencies, ...rest });
                    if (model) {
                        // The saved colour, opacity... belong to this copy only.
                        ownMaterials(model.getBody());
                        await Importer.completeElementCreation(model, elementData, options);
                    } else {
                        console.warn(
                            `[Mage] Could not create model "${name}" - check assetPath: ${assetPath}`,
                        );
                    }
                } else {
                    switch (elementData.entitySubType) {
                        case ENTITY_TYPES.MESH.SUBTYPES.CUBE:
                            await Importer.completeElementCreation(
                                Cube.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.MESH.SUBTYPES.LINE:
                            await Importer.completeElementCreation(
                                Line.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.MESH.SUBTYPES.SPHERE:
                            await Importer.completeElementCreation(
                                Sphere.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.MESH.SUBTYPES.CYLINDER:
                            await Importer.completeElementCreation(
                                Cylinder.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.MESH.SUBTYPES.CONE:
                            await Importer.completeElementCreation(
                                Cone.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.MESH.SUBTYPES.BOX:
                            await Importer.completeElementCreation(
                                Box.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.MESH.SUBTYPES.CURVE_LINE:
                            await Importer.completeElementCreation(
                                CurveLine.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.MESH.SUBTYPES.PLANE:
                            await Importer.completeElementCreation(
                                Plane.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.SPRITE.SUBTYPES.DEFAULT:
                            await Importer.completeSpriteCreation(
                                Sprite.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.SCENERY.SUBTYPES.SKY:
                            Importer.completeSkyCreation(
                                Sky.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.SCENERY.SUBTYPES.SKYBOX:
                            Importer.completeSkyboxCreation(
                                Skybox.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.SCENERY.SUBTYPES.WATER:
                            Importer.completeWaterCreation(
                                Water.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        case ENTITY_TYPES.SCENERY.SUBTYPES.MIRROR:
                            Importer.completeMirrorCreation(
                                MirrorElement.create(elementData),
                                elementData,
                                options,
                            );
                            break;
                        default:
                            console.warn(
                                IMPORTER_ERROR_UNKNOWN_ELEMENT_SUBTYPE,
                                elementData.entitySubType,
                            );
                    }
                }
            } catch (error) {
                console.error(
                    IMPORTER_ERROR_ELEMENT_CREATION,
                    elementData.name,
                    elementData.entitySubType,
                    error,
                );
            }
        }

        const legacyParenting: Promise<any>[] = [];

        // adding children to elements (legacy children array format)
        for (const elementData of elements) {
            if (elementData.children && elementData.children.length) {
                // parent already exists in universe
                const parent = Universe.getByUUID(elementData.uuid);
                for (const uuid of elementData.children) {
                    const child = Universe.getByUUID(uuid);
                    if (child) {
                        legacyParenting.push(parent.add(child));
                        const childData = elements.find(e => e.uuid === uuid);
                        // Re-apply the saved LOCAL transform now that the child is
                        // parented. skipWorldTransform: the world transform must not
                        // be written into the (now local) slot of a parented child —
                        // parent.add already positions it via its local transform.
                        Importer.completeCommonCreationSteps(child, childData, {
                            ...options,
                            skipWorldTransform: true,
                        });
                    }
                }
            }
        }

        // Handle parentUUID relationships (new format from database parentId)
        // Use parent.add(child) instead of child.reparent(parent) to preserve
        // the saved local position. reparent() uses attach() which preserves
        // world position, but for import we want to keep the saved local position.
        for (const elementData of elements) {
            if (elementData.parentUUID) {
                const child = Universe.getByUUID(elementData.uuid);
                const parent = Universe.getByUUID(elementData.parentUUID);
                if (child && parent && parent.add) {
                    await parent.add(child);
                }
            }
        }

        // Hierarchy is fully wired up — now realize deferred physics bodies so a
        // parent and its rigidly-attached children collide as one compound body.
        Importer.realizePhysics(elements);

        lights.forEach(data => {
            try {
                switch (data.entitySubType) {
                    case ENTITY_TYPES.LIGHT.SUBTYPES.POINT:
                        Importer.completeLightCreation(PointLight.create(data), data, options);
                        break;
                    case ENTITY_TYPES.LIGHT.SUBTYPES.AMBIENT:
                        Importer.completeLightCreation(AmbientLight.create(data), data, options);
                        break;
                    case ENTITY_TYPES.LIGHT.SUBTYPES.SPOT:
                        Importer.completeLightCreation(SpotLight.create(data), data, options);
                        break;
                    case ENTITY_TYPES.LIGHT.SUBTYPES.HEMISPHERE:
                        Importer.completeLightCreation(HemisphereLight.create(data), data, options);
                        break;
                    case ENTITY_TYPES.LIGHT.SUBTYPES.SUN:
                        Importer.completeLightCreation(SunLight.create(data), data, options);
                        break;
                    default:
                        console.warn(IMPORTER_ERROR_UNKNOWN_ELEMENT_SUBTYPE, data.entitySubType);
                }
            } catch (error) {
                console.error(
                    IMPORTER_ERROR_LIGHT_CREATION,
                    data.name,
                    data.entitySubType,
                    error.stack,
                );
            }
        });

        // processing sounds
        allSounds.forEach(data => {
            try {
                switch (data.entitySubType) {
                    case ENTITY_TYPES.AUDIO.SUBTYPES.DEFAULT:
                        Importer.completeSoundCreation(Sound.create(data), data, options);
                        break;
                    case ENTITY_TYPES.AUDIO.SUBTYPES.AMBIENT:
                        Importer.completeSoundCreation(AmbientSound.create(data), data, options);
                        break;
                    case ENTITY_TYPES.AUDIO.SUBTYPES.DIRECTIONAL:
                        Importer.completeSoundCreation(
                            DirectionalSound.create(data),
                            data,
                            options,
                        );
                        break;
                    default:
                        // Try to create as basic Sound if entitySubType not recognized
                        Importer.completeSoundCreation(Sound.create(data), data, options);
                }
            } catch (error) {
                console.error(
                    IMPORTER_ERROR_SOUND_CREATION,
                    data.name,
                    data.entitySubType,
                    error.stack,
                );
            }
        });

        // processing particles
        particles.forEach(data => {
            try {
                const particleOptions = data.options || {};
                const { preset } = data;

                if (!preset) {
                    console.warn(IMPORTER_ERROR_UNKNOWN_ELEMENT_SUBTYPE, data.entitySubType);
                    return;
                }

                const emitter = Particles.add(preset, particleOptions);

                if (emitter) {
                    emitter.setSceneEmitter(true);
                    Importer.completeParticleCreation(emitter, data, options);
                }
            } catch (error) {
                console.error(
                    IMPORTER_ERROR_PARTICLE_CREATION,
                    data.name,
                    data.preset,
                    error.stack,
                );
            }
        });

        // Handle parentUUID for lights
        for (const lightData of lights) {
            if (lightData.parentUUID) {
                const child = Universe.getByUUID(lightData.uuid);
                const parent = Universe.getByUUID(lightData.parentUUID);
                if (child && parent && parent.add) {
                    await parent.add(child);
                }
            }
        }

        // Handle parentUUID for sounds
        for (const soundData of allSounds) {
            if (soundData.parentUUID) {
                const child = Universe.getByUUID(soundData.uuid);
                const parent = Universe.getByUUID(soundData.parentUUID);
                if (child && parent && parent.add) {
                    await parent.add(child);
                }
            }
        }

        // Handle parentUUID for particles
        for (const particleData of particles) {
            if (particleData.parentUUID) {
                const child = Universe.getByUUID(particleData.uuid);
                const parent = Universe.getByUUID(particleData.parentUUID);
                if (child && parent && parent.add) {
                    await parent.add(child);
                }
            }
        }

        // Handle parentUUID for cameras
        for (const cameraData of cameras) {
            if (cameraData.parentUUID) {
                const child = Universe.getByUUID(cameraData.uuid);
                const parent = Universe.getByUUID(cameraData.parentUUID);
                if (child && parent && parent.add) {
                    await parent.add(child);
                }
            }
        }

        // Frames are already being drawn while the level loads, and a child only has its world
        // position once it is parented, so the scene camera starts following last.
        if (sceneCameraFollow) {
            await Promise.allSettled(legacyParenting);
            sceneCamera.setFollow(sceneCameraFollow);
            importedFollows.add(sceneCamera);
        }
    }
}
