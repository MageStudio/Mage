import { SHADOW_TYPES } from "../lights/constants";
import { createElementFromSelector } from "../lib/dom";
import { deepMerge } from "../lib/object";
import { getWindow } from "./window";

const DEFAULT_HEIGHT = 600;
const DEFAULT_WIDTH = 800;
const DEFAULT_RATIO = DEFAULT_WIDTH / DEFAULT_HEIGHT;

export interface ScreenSize {
    h: number;
    w: number;
    ratio: number;
}

export interface ScreenConfig extends Partial<ScreenSize> {
    frameRate?: number;
    alpha?: boolean;
    devicePixelRatio?: number;
    [key: string]: any;
}

export interface FogConfig {
    enabled?: boolean;
    density?: number;
    color?: string;
    [key: string]: any;
}

export interface LightsConfig {
    shadows?: boolean;
    shadowType?: string;
    textureAnisotropy?: number;
    [key: string]: any;
}

export interface PhysicsConfig {
    enabled?: boolean;
    path?: string;
    gravity?: { x: number; y: number; z: number };
    fixedTimeStep?: number;
    maxSubSteps?: number;
    [key: string]: any;
}

export interface CameraConfig {
    fov?: number;
    near?: number;
    far?: number;
    [key: string]: any;
}

export interface UIConfig {
    enabled?: boolean;
    hud?: any;
    [key: string]: any;
}

export interface PostProcessingConfig {
    enabled?: boolean;
    [key: string]: any;
}

export interface StateConfig {
    history?: { limit?: number };
    persist?: any;
    [key: string]: any;
}

export interface LevelDataEntry {
    url?: string;
    data?: any;
    options?: any;
    [key: string]: any;
}

export interface FontConfig {
    // Relative to MAGE_ASSETS_BASE_URL, e.g. "fonts/Fredoka.woff2".
    path: string;
}

// The settings shared by every level; each level may override any of them.
export interface CommonConfig {
    // Project-wide custom fonts by family name, loaded before the first level starts.
    fonts?: Record<string, FontConfig>;
    state?: StateConfig;
    tests?: any[];
    scripts?: Record<string, any>;
    levelsData?: Record<string, LevelDataEntry>;
    screen?: ScreenConfig;
    postprocessing?: PostProcessingConfig;
    fog?: FogConfig;
    lights?: LightsConfig;
    physics?: PhysicsConfig;
    camera?: CameraConfig;
    ui?: UIConfig;
    rendering?: any;
    [key: string]: any;
}

// Argument of Config.setConfig: common settings plus per-level overrides.
export interface ConfigOptions extends CommonConfig {
    levels?: Record<string, CommonConfig>;
}

export interface ConfigData {
    common: CommonConfig;
    levels: Record<string, CommonConfig>;
}

export interface ConfigJSON {
    postprocessing: PostProcessingConfig;
    screen: ScreenConfig;
    fog: FogConfig;
    lights: LightsConfig;
    physics: PhysicsConfig;
    camera: CameraConfig;
    ui: UIConfig;
    scripts: Record<string, any>;
    tests: any[];
    levelsData: Record<string, LevelDataEntry> | LevelDataEntry;
}

type LevelKey = string | null | undefined;

const DEFAULT_COMMON: CommonConfig = {
    state: { history: { limit: 100 } },

    tests: [],

    scripts: {
        // [scriptId]: Script
        // e.g. "BaseCar": BaseCar,
        // where at the top of the file we have:
        // import BaseCar from "../scripts/BaseCar.js";
    },

    levelsData: {
        // [levelId]: { url: URL, data: JSON, options: {} }
    },

    screen: {
        frameRate: 60,
        alpha: true,
    },

    postprocessing: {
        enabled: false,
    },

    fog: {
        enabled: false,
        density: 0,
        color: "#ffffff",
    },

    lights: {
        shadows: true,
        shadowType: SHADOW_TYPES.BASIC,
        textureAnisotropy: 16,
    },

    physics: {
        enabled: false,
        path: "./ammo.js",
        gravity: { x: 0, y: -30, z: 0 },
        fixedTimeStep: 1 / 60,
        maxSubSteps: 3,
    },

    camera: {
        //handling useful informations about our camera.
        fov: 75,
        near: 0.1,
        far: 10000,
    },

    ui: {
        enabled: true,
    },
};

export class Config {
    declare config: ConfigData;
    declare currentLevel: string | null;
    declare _container: string;

    constructor() {
        this.config = {
            common: { ...DEFAULT_COMMON },
            levels: {},
        };
        this.currentLevel = null;
    }

    setContainer(container: string): void {
        this._container = container;
    }

    setConfig(config: ConfigOptions = {}): void {
        const { levels = {}, ...commonOverrides } = config;
        this.config.common = deepMerge(this.config.common, commonOverrides);
        this.config.levels = deepMerge(this.config.levels, levels);
    }

    setCurrentLevel(level: string | null): void {
        this.currentLevel = level;
    }

    resolve(key: string, level: LevelKey = this.currentLevel): any {
        const commonValue = this.config.common[key];
        const levelValue = level ? this.config.levels[level]?.[key] : undefined;
        if (levelValue === undefined) return commonValue;
        return deepMerge(commonValue, levelValue);
    }

    container(): HTMLElement {
        let container = document && document.querySelector<HTMLElement>(this._container);

        if (!container) {
            container = createElementFromSelector(this._container);
            document.body.appendChild(container);
        }

        return container;
    }

    tests(level?: LevelKey): any[] {
        return this.resolve("tests", level);
    }

    lights(level?: LevelKey): LightsConfig {
        return this.resolve("lights", level);
    }

    fog(level?: LevelKey): FogConfig {
        return this.resolve("fog", level);
    }

    rendering(level?: LevelKey): any {
        return this.resolve("rendering", level);
    }

    getContainerSize(): ScreenSize | false {
        const container = this.container();
        if (!container) return false;

        const height = container.offsetHeight;
        const width = container.offsetWidth;
        const ratio = width / height;

        return { h: height, w: width, ratio };
    }

    getWindowSize(): ScreenSize | false {
        const win = getWindow();

        if (!win) return false;

        const height = win.innerHeight;
        const width = win.innerWidth;
        const ratio = width / height;

        return { h: height, w: width, ratio };
    }

    getScreenDefaults(): ScreenSize {
        return {
            h: DEFAULT_HEIGHT,
            w: DEFAULT_WIDTH,
            ratio: DEFAULT_RATIO,
        };
    }

    screen(level?: LevelKey): ScreenConfig {
        const { h, w, ratio } =
            this.getContainerSize() || this.getWindowSize() || this.getScreenDefaults();

        this.config.common.screen = {
            ...this.config.common.screen,
            h,
            w,
            ratio,
            devicePixelRatio: window.devicePixelRatio,
        };

        return this.resolve("screen", level);
    }

    postprocessing(level?: LevelKey): PostProcessingConfig {
        return this.resolve("postprocessing", level);
    }

    ui(level?: LevelKey): UIConfig {
        return this.resolve("ui", level);
    }

    state(level?: LevelKey): StateConfig {
        return this.resolve("state", level);
    }

    physics(level?: LevelKey): PhysicsConfig {
        return this.resolve("physics", level);
    }

    camera(level?: LevelKey): CameraConfig {
        return this.resolve("camera", level);
    }

    scripts(level?: LevelKey): Record<string, any> {
        return this.resolve("scripts", level);
    }

    getLevelData(levelPath?: string): Record<string, LevelDataEntry> | LevelDataEntry {
        const levelsData = this.config.common.levelsData;
        return levelPath ? levelsData[levelPath] : levelsData;
    }

    toJSON(): ConfigJSON {
        return {
            postprocessing: this.postprocessing(),
            screen: this.screen(),
            fog: this.fog(),
            lights: this.lights(),
            physics: this.physics(),
            camera: this.camera(),
            ui: this.ui(),
            scripts: this.scripts(),
            tests: this.tests(),
            levelsData: this.getLevelData(),
        };
    }
}

export default new Config();
