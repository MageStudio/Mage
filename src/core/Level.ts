import Assets from "./Assets";
import Universe from "./universe";
import Scene from "./Scene";
import Stats from "./Stats";
import Instancing from "./Instancing";
import Config from "./config";
import UI from "../ui/hud";
import Audio from "../audio/Audio";
import PostProcessing from "../fx/postprocessing/PostProcessing";
import Particles from "../fx/particles/Particles";
import Input from "./input/Input";
import Lights from "../lights/Lights";
import Controls from "../controls/Controls";
import Physics from "../physics";
import { EventDispatcher } from "three";
import { ONCREATE_NOT_AVAILABLE } from "../lib/messages";
import Camera from "../entities/camera";

export interface Author {
    name: string;
    email: string;
    website: string;
}

// Props a level is created with: GameRunner.start options plus the route path.
export interface LevelProps {
    path?: string;
    [key: string]: any;
}

export interface LevelJSON {
    [key: string]: any;
}

export type LevelConstructor = new (props?: LevelProps) => Level;

export const author: Author = {
    name: "Marco Stagni",
    email: "mrc.stagni@gmail.com",
    website: "http://mage.studio",
};

export class Level extends EventDispatcher {
    declare props: LevelProps;
    declare name: string;
    declare debug: boolean;
    declare inputListenersAreSet: boolean;
    declare __paused: boolean;
    declare requestAnimationFrameId: number;

    constructor(props?: LevelProps) {
        super();

        this.props = props;
        this.name = this.constructor.name;
        this.debug = true;
        this.inputListenersAreSet = false;
        this.__paused = false;

        this.render = this.render.bind(this);
    }

    getName(): string {
        return this.name;
    }

    getPath(): string {
        return this.props.path;
    }

    prepareScene(): void {}

    onCreate(): void {}
    onStart(): void {}
    onUpdate(_dt?: number): void {}
    onPause(): void {}
    onResume(): void {}

    __setPaused(flag: boolean): void {
        this.__paused = !!flag;
    }

    __isPaused(): boolean {
        return this.__paused;
    }

    onBeforeDispose(): void {}
    onDispose(): void {}

    // parseLevelData = () => {};

    // getLevelDataURL() {
    //     return config.getLevelData(this.getPath())?.url;
    // }

    // load = (url = this.getLevelDataURL()) => {
    //     if (getWindow() && url) {
    //         return fetch(url)
    //             .then(res => res.json())
    //             .then(this.parseLevelData)
    //             .catch(() => Promise.resolve());
    //     }
    //     return Promise.resolve();
    // };

    requestNextAnimationFrame(): void {
        this.requestAnimationFrameId = requestNextFrame(this.render);
    }

    cancelNextAnimationFrame = (): void => cancelAnimationFrame(this.requestAnimationFrameId);

    render(): void {
        // renderer.info.autoReset is off, so it is reset here, once per frame. Renders made
        // between frames (e.g. Controls change handlers) count towards the next frame.
        Scene.getRenderer().info.reset();

        const dt = Scene.clock.getDelta();

        // Scripts and physics have moved the target by now, so the follow runs here, not in update.
        Scene.updateCameraFollow(this.__paused ? 0 : dt);

        if (Instancing.isEnabled()) {
            Instancing.update();
        }

        if (PostProcessing.isEnabled()) {
            PostProcessing.render(dt);
        } else {
            Scene.render(dt);
        }

        // Render gizmo layer on top of everything (separate pass with depth clear)
        // This ensures gizmos are always visible regardless of sky, post-processing,
        // or the sortObjects=false setting used when shadows are enabled.
        Scene.renderGizmoLayer();
        Scene.endCameraShake();

        if (!this.__paused) {
            Particles.update(dt);
            this.onUpdate(dt);
            Scene.update(dt);
            UI.updateLabels(Scene.getCameraBody());
            Assets.update(dt);
            Controls.update(dt);
        }

        Stats.update(dt, Scene.getRenderer().info);
        Input.update(dt);

        this.requestNextAnimationFrame();
    }

    init = (): Promise<void> => {
        Scene.create(this.getName());
        Instancing.setEnabled(Boolean(Config.rendering()?.instancing));
        // Scene camera is for editor navigation, not serializable
        Scene.createCamera(new Camera({ serializable: false }));

        return Physics.init().then(() => {
            Particles.init();
            PostProcessing.init();
            Stats.init();

            this.render();

            if (this.onCreate instanceof Function) {
                this.onCreate();
            } else {
                console.log(ONCREATE_NOT_AVAILABLE);
            }
        });
    };

    dispose = (): void => {
        this.onBeforeDispose();

        Physics.dispose();
        Audio.dispose();
        Lights.dispose();
        Particles.dispose();
        PostProcessing.dispose();
        Universe.bigfreeze();
        Instancing.setEnabled(false);
        Scene.dispose();
        Controls.dispose();
        Input.disable();
        this.cancelNextAnimationFrame();

        this.onDispose();
    };

    toJSON(parseJSON = true): LevelJSON {
        return {
            ...Lights.toJSON(parseJSON),
            ...Universe.toJSON(parseJSON),
            ...Audio.toJSON(parseJSON),
        };
    }
}

export default Level;
