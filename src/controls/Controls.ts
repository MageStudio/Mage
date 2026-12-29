import Scene from "../core/Scene";
import Orbit from "./Orbit";
import Transform from "./Transform";
import FirstPersonControl from "./FirstPersonControl";
import ThirdPersonControl from "./ThirdPersonControl";
import FlyControl from "./FlyControl";
import { EventDispatcher, Vector3 } from "three";
import { DEPRECATIONS } from "../lib/messages";
import { AVAILABLE_CONTROLS, CONTROLS } from "./constants";
import Universe from "../core/universe";
import Config from "../core/config";
import Physics from "../physics";
import type { FirstPersonControlOptions } from "./FirstPersonControl";
import type { ThirdPersonControlOptions } from "./ThirdPersonControl";

// TODO(ts): Orbit.js/Transform.js are untyped third-party JS; control instances are loosely typed.
export type ControlInstance = any;

export interface ControlsMap {
    [key: string]: ControlInstance;
}

export interface OrbitControlsOptions {
    target?: Vector3;
}

export const THREEJS_CONTROL_EVENTS = {
    CHANGE: "change",
    OBJECT_CHANGE: "objectChange",
    DRAGGING_CHANGE: "dragging-changed",
};

export const CONTROL_EVENTS = {
    TRANSFORM: {
        CHANGE: `${CONTROLS.TRANSFORM}:CHANGE`,
        DRAGGING_CHANGE: `${CONTROLS.TRANSFORM}:DRAGGING_CHANGE`,
        DRAG_END: `${CONTROLS.TRANSFORM}:DRAG_END`,
    },
};

// Controls that position the scene camera themselves.
const CAMERA_CONTROLS = [CONTROLS.ORBIT, CONTROLS.FPS, CONTROLS.FLY, CONTROLS.TPS];

export class Controls extends EventDispatcher {
    declare controls: ControlsMap;

    constructor() {
        super();
        this.controls = {
            [CONTROLS.ORBIT]: undefined,
            [CONTROLS.TRANSFORM]: undefined,
            [CONTROLS.FPS]: undefined,
            [CONTROLS.FLY]: undefined,
            [CONTROLS.TPS]: undefined,
        };
    }

    disposePreviousControls(controls: string[] = []): void {
        controls.forEach(this.disposeSingleControls.bind(this));
    }

    disposeSingleControls = (control: string): void => {
        const instance = this.controls[control];
        if (!instance) return;

        // Removed first, and errors are contained, so that one failing control (e.g. where
        // document.exitPointerLock is missing) can't stay active or interrupt Level.dispose.
        delete this.controls[control];
        try {
            instance.dispose?.();
        } catch (error) {
            console.error(`[Mage] Failed to dispose ${control}`, error);
        }
    };

    dispose(): void {
        AVAILABLE_CONTROLS.forEach(this.disposeSingleControls.bind(this));
    }

    getControl(control?: string): ControlInstance | undefined {
        if (control && this.controls[control]) {
            return this.controls[control];
        }
    }

    isDrivingCamera(): boolean {
        return CAMERA_CONTROLS.some(control => !!this.controls[control]);
    }

    onPhysicsUpdate(dt: number): void {
        Object.keys(this.controls).forEach(control => {
            // eslint-disable-next-line @typescript-eslint/no-unused-expressions
            this.controls[control] && this.controls[control].physicsUpdate(dt);
        });
    }

    update(dt: number): void {
        Object.keys(this.controls).forEach(control => {
            // eslint-disable-next-line @typescript-eslint/no-unused-expressions
            this.controls[control] && this.controls[control].update(dt);
        });
    }

    setOrbitControl(options?: OrbitControlsOptions): ControlInstance {
        console.warn(DEPRECATIONS.SET_ORBIT_CONTROL);
        return this.setOrbitControls(options);
    }

    setOrbitControls({ target = new Vector3() }: OrbitControlsOptions = {}): ControlInstance {
        this.disposePreviousControls([CONTROLS.FPS, CONTROLS.FLY, CONTROLS.TPS]);
        this.controls[CONTROLS.ORBIT] = new Orbit(Scene.getCameraBody(), Scene.getDOMElement());
        this.controls[CONTROLS.ORBIT].init();
        this.controls[CONTROLS.ORBIT].setTarget(target);

        return this.controls[CONTROLS.ORBIT];
    }

    setTransformControl(options?: unknown): ControlInstance {
        console.warn(DEPRECATIONS.SET_TRANSFORM_CONTROL);
        return this.setTransformControls(options);
    }

    // TODO(ts): setTransformControl forwards an options argument that setTransformControls ignores.
    setTransformControls(_options?: unknown): ControlInstance {
        const control = new Transform(Scene.getCameraBody(), Scene.getDOMElement());
        control.init();
        control.addEventListener(THREEJS_CONTROL_EVENTS.CHANGE, () => {
            this.dispatchEvent({
                type: CONTROL_EVENTS.TRANSFORM.CHANGE,
                element: Universe.find(control.object),
            });
            Scene.render.call(Scene);
        });
        control.addEventListener(THREEJS_CONTROL_EVENTS.OBJECT_CHANGE, () => {
            this.dispatchEvent({
                type: CONTROL_EVENTS.TRANSFORM.CHANGE,
                element: Universe.find(control.object),
            });
            Scene.render.call(Scene);
        });
        control.addEventListener(THREEJS_CONTROL_EVENTS.DRAGGING_CHANGE, (event: any) => {
            this.dispatchEvent({
                type: CONTROL_EVENTS.TRANSFORM.DRAGGING_CHANGE,
                element: Universe.find(control.object),
            });
            if (this.controls[CONTROLS.ORBIT]) {
                this.controls[CONTROLS.ORBIT].enabled = !event.value;
            }
        });

        // Dispatch a dedicated drag-end event when the transform interaction finishes
        control.addEventListener("mouseUp", () => {
            this.dispatchEvent({
                type: CONTROL_EVENTS.TRANSFORM.DRAG_END,
                element: Universe.find(control.object),
            });
        });

        this.controls[CONTROLS.TRANSFORM] = control;

        return this.controls[CONTROLS.TRANSFORM];
    }

    setFirstPersonControl(options?: FirstPersonControlOptions): ControlInstance {
        console.warn(DEPRECATIONS.SET_FIRST_PERSON_CONTROL);
        return this.setFirstPersonControls(options);
    }

    setFirstPersonControls(options?: FirstPersonControlOptions): ControlInstance {
        this.disposePreviousControls([CONTROLS.TPS, CONTROLS.FLY, CONTROLS.ORBIT]);
        this.controls[CONTROLS.FPS] = new FirstPersonControl(
            Scene.getCamera(),
            Scene.getDOMElement(),
            options,
        );
        this.controls[CONTROLS.FPS].init();

        return this.controls[CONTROLS.FPS];
    }

    async setThirdPersonControls(options: ThirdPersonControlOptions): Promise<ControlInstance> {
        this.disposePreviousControls([CONTROLS.FPS, CONTROLS.FLY, CONTROLS.ORBIT]);

        // Ensure the global physics system is initialised when the control
        // requests physics.  The builder/preview config may not have enabled
        // physics explicitly, so we enable it on-demand here.
        if (options.physicsEnabled && !Config.physics().enabled) {
            Config.physics().enabled = true;
            await Physics.init();

            // Entities loaded before physics was enabled had their
            // enablePhysics() calls silently skipped (or the worker
            // message was dropped because the worker wasn't ready yet).
            // Now that the worker is ready, re-add every entity that
            // has pending physics options.  Clear stale entries first
            // so the hasElement check doesn't incorrectly skip
            // elements whose worker message was silently dropped.
            Universe.forEach(element => {
                // TODO(ts): _physicsEnabled/getPhysicsOptions are not declared on Entity.
                if ((element as any)._physicsEnabled) {
                    if (Physics.hasElement(element)) {
                        Physics.removeElement(element);
                    }
                    Physics.add(element, (element as any).getPhysicsOptions());
                }
            });
        }

        this.controls[CONTROLS.TPS] = new ThirdPersonControl(
            Scene.getCamera(),
            Scene.getDOMElement(),
            options,
        );
        this.controls[CONTROLS.TPS].init();

        return this.controls[CONTROLS.TPS];
    }

    setFlyControl(options?: unknown): ControlInstance {
        console.warn(DEPRECATIONS.SET_FLY_CONTROL);
        return this.setFlyControls(options);
    }

    // TODO(ts): setFlyControl forwards an options argument that setFlyControls ignores.
    setFlyControls(_options?: unknown): ControlInstance {
        this.controls[CONTROLS.FLY] = new FlyControl(Scene.getCameraBody(), Scene.getDOMElement());
        this.controls[CONTROLS.FLY].init();

        return this.controls[CONTROLS.FLY];
    }
}

export default new Controls();
