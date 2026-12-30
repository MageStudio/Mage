import Universe from "./universe";
import Config from "./config";
import { getWindow } from "./window";
import { Clock, Scene as THREEScene, WebGLRenderer, FogExp2, LinearToneMapping } from "three";

import { generateRandomName, generateUUID } from "../lib/uuid";
import Images from "../images/Images";
import { DEFAULT_SHADOWTYPE, SHADOW_TYPES } from "../lights/constants";
import { mapShadowTypeToShadowMap } from "../lights/utils";
import { DEFAULT_OUTPUT_ENCODING, OUTPUT_ENCODINGS } from "../lib/constants";
import Physics from "../physics";
import { PHYSICS_EVENTS } from "../physics/messages";
import Controls from "../controls/Controls";
import { ENTITY_TYPES } from "../entities/constants";
import type {
    Camera as THREECamera,
    Object3D,
    Texture,
    Color,
    ShadowMapType,
    ToneMapping,
    TextureEncoding,
} from "three";
import type Entity from "../entities/Entity";
import type Camera from "../entities/camera";

export interface HierarchyOptions {
    parseJSON?: boolean;
    [key: string]: any;
}

export interface HierarchyNode {
    element: any;
    children: HierarchyNode[];
}

export interface SceneJSON {
    name: string;
    uuid: string;
    entityType: typeof ENTITY_TYPES.SCENE;
    background: any;
    clearColor: any;
    alpha: number;
    outputEncoding: any;
    fog: any;
}

export class Scene {
    declare clock: Clock;
    declare rendererElements: Record<string, HTMLElement>;
    declare elements: Entity[];
    declare elementsVersion: number;
    declare clearColor: any;
    declare alpha: number;
    declare shadowType: ShadowMapType;
    declare scene: THREEScene;
    declare gizmoScene: THREEScene;
    declare renderer: WebGLRenderer;
    declare camera: Camera;
    declare helpersVisible: boolean;
    declare outputEncoding: any;

    constructor() {
        this.clock = new Clock();
        this.rendererElements = {};
        this.elements = [];
        // bumped whenever `elements` changes; Instancing treats a change as dirty
        this.elementsVersion = 0;
        this.clearColor = 0x000000;
        this.alpha = 1.0;

        this.shadowType = mapShadowTypeToShadowMap(DEFAULT_SHADOWTYPE);
    }

    getEntityType(): typeof ENTITY_TYPES.SCENE {
        return ENTITY_TYPES.SCENE;
    }

    createScene(name: string = generateRandomName("LevelName")): void {
        const fog = Config.fog();

        this.scene = new THREEScene();
        this.scene.name = name;
        this.elements = [];
        this.elementsVersion = 0;

        // Dedicated scene for editor gizmos, rendered in its own pass (see renderGizmoLayer)
        this.gizmoScene = new THREEScene();
        this.gizmoScene.name = `${name}-gizmos`;

        if (fog.enabled) {
            // @ts-expect-error TODO(ts): Scene has no `fog` method (setFog exists), so an enabled fog config throws here
            this.fog(fog.color, fog.density);
        }
    }

    // Gizmos live in their own scene: no Universe sync, no entry in `elements`.
    addGizmo(object: Object3D): void {
        if (this.gizmoScene) {
            this.gizmoScene.add(object);
        }
    }

    removeGizmo(object: Object3D): void {
        if (this.gizmoScene) {
            this.gizmoScene.remove(object);
        }
    }

    uuid(): string {
        return this.scene.uuid;
    }

    getName(): string {
        return this.scene.name;
    }

    getScene(): THREEScene {
        return this.scene;
    }

    getChildren(): Object3D[] {
        return this.scene.children;
    }

    updateChildren(): void {
        this.scene.traverse((child: any) => {
            if (child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach(m => (m.needsUpdate = true));
                } else {
                    child.material.needsUpdate = true;
                }
            }
        });
    }

    add(body: Object3D, element?: Entity, addUniverse = true): void {
        this.scene.add(body);
        this.elementsVersion++;
        if (element) {
            // Prevent duplicate entries in elements array (same element instance
            // or same body UUID). Duplicates can occur from double-renders, HMR,
            // or race conditions between Importer and ensure* methods.
            const alreadyExists = this.elements.some(
                e => e === element || (e.hasBody() && e.getBody().uuid === body.uuid),
            );
            if (!alreadyExists) {
                this.elements.push(element);
            }
        }

        if (addUniverse) {
            Universe.set(body.uuid, element);
        }
    }

    getHierarchy(options: HierarchyOptions = {}): HierarchyNode[] {
        const camera = this.getCamera();
        // Only include camera in hierarchy if it's serializable (scene camera is not)
        const cameraChildren =
            camera && camera.isSerializable() ? [camera.getHierarchy(options)] : [];

        // Deduplicate elements by UUID to prevent showing the same element twice
        // in the hierarchy (can happen from race conditions or double-adds)
        const seenUUIDs = new Set<string>();
        const deduplicatedElements = this.elements.filter(e => {
            if (!e.hasBody()) return false;
            const uuid = e.getBody().uuid;
            if (seenUUIDs.has(uuid)) return false;
            seenUUIDs.add(uuid);
            return !e.hasParent() && !e.isHelper() && e.isSerializable();
        });

        return [
            {
                element: this.toJSON(options.parseJSON),
                children: [
                    ...cameraChildren,
                    ...deduplicatedElements.map(e => e.getHierarchy(options)),
                ],
            },
        ];
    }

    remove(body: Object3D): void {
        this.scene.remove(body);
        this.elementsVersion++;
        Universe.remove(body.uuid);

        // Remove the element from the elements array
        const index = this.elements.findIndex(e => e.hasBody() && e.getBody().uuid === body.uuid);
        if (index !== -1) {
            this.elements.splice(index, 1);
        }
    }

    setClearColor(value: Color | string | number, alpha = 1.0): void {
        if (this.renderer) {
            this.clearColor = value;
            this.alpha = alpha;
            this.renderer.setClearColor(value, alpha);
        }
    }

    setShadowType = (type: string = DEFAULT_SHADOWTYPE): void => {
        if (Object.keys(SHADOW_TYPES).includes(type)) {
            this.shadowType = mapShadowTypeToShadowMap(type);
            this.setRendererShadowMap();
        }
    };

    setRendererOutputEncoding = (
        encoding: string | TextureEncoding = DEFAULT_OUTPUT_ENCODING,
    ): void => {
        // TODO(ts): the default is a TextureEncoding value, not an OUTPUT_ENCODINGS key, so calling with no argument is a no-op
        if (Object.keys(OUTPUT_ENCODINGS).includes(encoding as string)) {
            this.renderer.outputEncoding = OUTPUT_ENCODINGS[
                encoding as keyof typeof OUTPUT_ENCODINGS
            ] as TextureEncoding;
        }
    };

    setBackground = (texture: Texture | Color | string): void => {
        this.scene.background = typeof texture === "string" ? Images.get(texture) : texture;
    };

    create(name?: string): void {
        this.createScene(name);
        this.createRenderer();
        this.attachListeners();
    }

    attachListeners(): void {
        this.listenToResizeEvent();
        this.listenToPhysicsUpdate();
    }

    detachListeners(): void {
        this.stopResizeListener();
        this.stopPhysicsUpdateListener();
    }

    listenToPhysicsUpdate(): void {
        Physics.addEventListener(PHYSICS_EVENTS.UPDATE, this.onPhysicsUpdate);
    }

    stopPhysicsUpdateListener(): void {
        Physics.removeEventListener(PHYSICS_EVENTS.UPDATE, this.onPhysicsUpdate);
    }

    listenToResizeEvent(): void {
        const win = getWindow();
        if (win) {
            win.addEventListener("resize", this.onResize);
        }
    }

    stopResizeListener(): void {
        const win = getWindow();
        if (win) {
            win.removeEventListener("resize", this.onResize);
        }
    }

    dispose(): void {
        // destroy renderer, release its WebGL context and drop its canvas
        this.renderer.dispose();
        if (typeof this.renderer.forceContextLoss === "function") {
            this.renderer.forceContextLoss();
        }
        this.removeRendererElement(this.renderer.domElement);
        // remove listener to resize
        this.detachListeners();
        // clear elements array
        this.elements = [];
        this.elementsVersion = 0;
        // drop any remaining gizmos
        if (this.gizmoScene) {
            this.gizmoScene.clear();
        }
    }

    createCamera(camera: Camera): void {
        this.camera = camera;
        // Enable layer 1 so camera can see editor-only objects (helpers, grid)
        // Layer 2 (gizmos) stays disabled here: renderGizmoLayer() sets the mask to
        // layer 2 only while rendering Scene.gizmoScene, so the level pass never draws gizmos.
        // Mirror cameras only use layer 0, so they won't render these
        if (this.camera && this.camera.getBody()) {
            this.camera.getBody().layers.enable(1);
        }
    }

    getDOMElement(): HTMLCanvasElement | undefined {
        if (this.renderer) {
            return this.renderer.domElement;
        }
    }

    getCamera(): Camera {
        return this.camera;
    }

    getCameraBody(): THREECamera {
        return this.camera.getBody();
    }

    getRenderer(): WebGLRenderer {
        return this.renderer;
    }

    removeExistingRendererElements(): void {
        Object.keys(this.rendererElements).forEach(k => {
            const element = document.body.querySelector(`#${k}`);

            if (element) {
                element.remove();
            }
        });
    }

    removeRendererElement(domElement: HTMLElement): void {
        if (!domElement) return;

        if (typeof domElement.remove === "function") {
            domElement.remove();
        } else if (domElement.parentNode) {
            domElement.parentNode.removeChild(domElement);
        }

        delete this.rendererElements[domElement.id];
    }

    storeRenderer(rendererElement: HTMLElement): string {
        const id = `renderer_${generateUUID()}`;
        this.rendererElements[id] = rendererElement;

        return id;
    }

    setRendererShadowMap = (): void => {
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = this.shadowType;
        this.renderer.sortObjects = false;
    };

    createRenderer(): void {
        const { shadows, shadowType = DEFAULT_SHADOWTYPE } = Config.lights();
        const { alpha = true, antialias = true, w, h } = Config.screen();
        const container = Config.container();

        this.renderer = new WebGLRenderer({
            alpha,
            antialias,
            powerPreference: "high-performance",
        });

        if (shadows) {
            this.setShadowType(shadowType);
            this.setRendererShadowMap();
        }

        // Level.render() resets renderer.info once per frame, so it covers every pass
        this.renderer.info.autoReset = false;

        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.setSize(w, h);

        this.renderer.domElement.id = this.storeRenderer(this.renderer.domElement);
        this.removeExistingRendererElements();

        if (!container) {
            document.body.appendChild(this.renderer.domElement);
        } else {
            container.appendChild(this.renderer.domElement);
        }
    }

    setRendererToneMapping(
        toneMapping: ToneMapping = LinearToneMapping,
        toneMappingExposure = 1,
    ): void {
        this.renderer.toneMapping = toneMapping;
        this.renderer.toneMappingExposure = toneMappingExposure;
    }

    onResize = (): void => {
        if (!this.camera || !this.renderer) return;

        const { h, w } = Config.screen();
        this.resize(w, h);
    };

    resize(width: number, height: number): void {
        if (!width || !height) return;

        const ratio = width / height;

        this.camera.getBody().aspect = ratio;
        this.camera.getBody().updateProjectionMatrix();
        this.renderer.setSize(width, height);
    }

    render(_dt?: number): void {
        this.renderer.setClearColor(this.clearColor, this.alpha);
        this.renderer.clear();
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.scene, this.camera.getBody());
    }

    // Render gizmo layer (layer 2) on top of everything.
    // Called after main render or post-processing to ensure gizmos are always visible
    // regardless of sky, post-processing, or sortObjects setting.
    renderGizmoLayer(): void {
        if (!this.renderer || !this.camera || !this.gizmoScene) return;
        if (!this.gizmoScene.children.some(child => child.visible === true)) return;

        const cameraBody = this.camera.getBody();

        // Save current camera layer mask
        const savedLayers = cameraBody.layers.mask;

        // Set camera to only see layer 2 (gizmo layer)
        cameraBody.layers.set(2);

        // Ensure we render to screen (not a post-processing buffer)
        this.renderer.setRenderTarget(null);
        // Clear only depth so gizmo renders on top of the already-drawn frame
        this.renderer.autoClear = false;
        this.renderer.clearDepth();
        this.renderer.render(this.gizmoScene, cameraBody);
        this.renderer.autoClear = true;

        // Restore camera layers
        cameraBody.layers.mask = savedLayers;
    }

    // Toggle editor helpers visibility (layer 1: grid, light helpers, camera helpers)
    // Does NOT affect gizmos (layer 2) which are always visible
    setHelpersVisible(visible: boolean): void {
        if (!this.camera || !this.camera.getBody()) return;

        const cameraBody = this.camera.getBody();
        if (visible) {
            cameraBody.layers.enable(1);
        } else {
            cameraBody.layers.disable(1);
        }
        this.helpersVisible = visible;
    }

    getHelpersVisible(): boolean {
        return this.helpersVisible !== false;
    }

    setFog(color: string, density: number): void {
        this.scene.fog = new FogExp2(color, density);
        Config.setConfig({
            fog: {
                enabled: true,
                color,
                density,
            },
        });
    }

    /**
     * Applies the scene camera's follow settings. Called by Level.render right before drawing, so
     * it sees the latest scripts and physics, then adds the camera shake for drawing; a dt of 0 re-applies the view without advancing it.
     * Controls that position the camera win over follow.
     */
    updateCameraFollow(dt: number): void {
        const camera = this.getCamera();
        if (!camera) return;

        if (Controls.isDrivingCamera()) {
            camera.resetFollow();
        } else {
            camera.updateFollow(dt);
        }

        camera.applyShake(dt);
    }

    // Called by Level.render after everything is drawn: the camera goes back to its real position.
    endCameraShake(): void {
        this.getCamera()?.removeShake();
    }

    update(dt: number): void {
        Universe.update(dt);

        this.getCamera().update(dt);
    }

    onPhysicsUpdate = ({ dt }: { dt?: number; [key: string]: any }): void => {
        Universe.onPhysicsUpdate(dt);
        this.getCamera().onPhysicsUpdate(dt);
        Controls.onPhysicsUpdate(dt);
    };

    toJSON(_parseJSON = false): SceneJSON {
        return {
            name: this.getName(),
            uuid: this.uuid(),
            entityType: this.getEntityType(),
            background: this.scene.background,
            clearColor: this.clearColor,
            alpha: this.alpha,
            outputEncoding: this.outputEncoding,
            fog: this.scene.fog,
        };
    }
}

export default new Scene();
