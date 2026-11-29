import Audio from "../audio/Audio";
import Video from "../video/Video";
import Images from "../images/Images";
import Models from "../models/Models";
import Lights from "../lights/Lights";
import Scripts from "../scripts/Scripts";
import { ASSETS_TYPES, ROOT } from "../lib/constants";
import { isLevelName } from "../lib/utils/assets";
import { omit } from "../lib/object";

const LOADING_FLAGS = {
    IS_LOADED: "_isLoaded",
    IS_LOADING: "_isLoading",
};

export type AssetsGroup = Record<string, any>;

export interface AssetsData {
    common: AssetsGroup;
    levels: Record<string, AssetsGroup>;
}

const DEFAULT_COMMON_ASSETS: AssetsGroup = {
    [ASSETS_TYPES.AUDIO]: {},
    [ASSETS_TYPES.VIDEO]: {},
    [ASSETS_TYPES.IMAGES]: {},
    [ASSETS_TYPES.TEXTURES]: {},
    [ASSETS_TYPES.CUBETEXTURES]: {},
    [ASSETS_TYPES.MODELS]: {},
    [ASSETS_TYPES.PARTICLES]: {},
    [ASSETS_TYPES.SCRIPTS]: {},
    [ASSETS_TYPES.SHADERS]: {},
    [LOADING_FLAGS.IS_LOADED]: false,
    [LOADING_FLAGS.IS_LOADING]: false,
};

const DEFAULT_ASSETS: AssetsData = {
    common: DEFAULT_COMMON_ASSETS,
    levels: {},
};

export class Assets {
    declare assets: AssetsData;
    declare currentLevel: string;

    constructor() {
        this.assets = DEFAULT_ASSETS;
        this.currentLevel = ROOT;
    }

    setCurrentLevel = (level: string): void => {
        this.currentLevel = level;

        Models.setCurrentLevel(level);
        Audio.setCurrentLevel(level);
        Images.setCurrentLevel(level);
    };

    parseAssets(assets: Record<string, any>): AssetsData {
        const validAssetsTypes = Object.values(ASSETS_TYPES);
        const reducer = (group: AssetsData, assetType: string): AssetsData => {
            const lowerCaseType = assetType.toLowerCase();

            if (validAssetsTypes.includes(lowerCaseType as (typeof validAssetsTypes)[number])) {
                group.common[lowerCaseType] = assets[assetType];
            } else if (isLevelName(assetType)) {
                const levelAssets = assets[assetType] || {};

                // level keys are routes, and routes are matched exact-case.
                group.levels[assetType] = {
                    ...DEFAULT_COMMON_ASSETS,
                    ...levelAssets,
                };
            }
            return group;
        };

        return Object.keys(assets).reduce(reducer, DEFAULT_ASSETS);
    }

    setAssets(assets: Record<string, any> = DEFAULT_COMMON_ASSETS): void {
        this.assets = this.parseAssets(assets);
    }

    getCommonAssets = (): AssetsGroup => this.assets.common || DEFAULT_COMMON_ASSETS;

    getLevelAssets = (level: string): AssetsGroup =>
        this.assets.levels[level] || DEFAULT_COMMON_ASSETS;

    setLevelAssetsLoadedState = (loaded: boolean, level: string): void => {
        if (this.assets.levels[level]) {
            this.assets.levels[level][LOADING_FLAGS.IS_LOADED] = loaded;
        }
    };

    setLevelAssetsLoadingState = (loading: boolean, level: string): void => {
        if (this.assets.levels[level]) {
            this.assets.levels[level][LOADING_FLAGS.IS_LOADING] = loading;
        }
    };

    getLevelAssetsLoadedState = (level?: string): boolean =>
        level && this.assets.levels[level] && this.assets.levels[level][LOADING_FLAGS.IS_LOADED];
    getLevelAssetsLoadingState = (level?: string): boolean =>
        level && this.assets.levels[level] && this.assets.levels[level][LOADING_FLAGS.IS_LOADING];

    setCommonAssetsLoadedState = (loaded: boolean): void => {
        this.assets.common[LOADING_FLAGS.IS_LOADED] = loaded;
    };

    setCommonAssetsLoadingState = (loading: boolean): void => {
        this.assets.common[LOADING_FLAGS.IS_LOADING] = loading;
    };

    getCommonAssetsLoadedState = (): boolean => this.assets.common[LOADING_FLAGS.IS_LOADED];
    getCommonAssetsLoadingState = (): boolean => this.assets.common[LOADING_FLAGS.IS_LOADING];

    getAsssetsLoadedState = (level?: string): boolean =>
        level ? this.getLevelAssetsLoadedState(level) : this.getCommonAssetsLoadedState();
    getAssetsLoadingstate = (level?: string): boolean =>
        level ? this.getLevelAssetsLoadingState(level) : this.getCommonAssetsLoadingState();

    audio = (level?: string): any =>
        level ? this.getLevelAssets(level).audio : this.getCommonAssets().audio;

    video = (level?: string): any =>
        level ? this.getLevelAssets(level).video : this.getCommonAssets().video;

    images = (level?: string): any =>
        level ? this.getLevelAssets(level).images : this.getCommonAssets().images;

    textures = (level?: string): any =>
        level ? this.getLevelAssets(level).textures : this.getCommonAssets().textures;

    cubeTextures = (level?: string): any =>
        level ? this.getLevelAssets(level).cubetextures : this.getCommonAssets().cubetextures;

    models = (level?: string): any =>
        level ? this.getLevelAssets(level).models : this.getCommonAssets().models;

    particles = (level?: string): any =>
        level ? this.getLevelAssets(level).particles : this.getCommonAssets().particles;

    scripts = (level?: string): any =>
        level ? this.getLevelAssets(level).scripts : this.getCommonAssets().scripts;

    postAssetsLoad = (level?: string) => (): void => {
        if (level) {
            this.setLevelAssetsLoadedState(true, level);
        }
        this.setCommonAssetsLoadedState(true);
    };

    preAssetsLoad = (level?: string) => (): void => {
        if (level) {
            this.setLevelAssetsLoadingState(true, level);
        } else {
            this.setCommonAssetsLoadingState(true);
        }
    };

    handleAssetsLoadError = (e: unknown): void => {
        console.log(e);
    };

    load = (level?: string): Promise<any> => {
        if (this.getAsssetsLoadedState(level) || this.getAssetsLoadingstate(level)) {
            // we already loaded this assets, or we're still loading them
            return Promise.resolve();
        }

        // TODO(ts): preAssetsLoad returns a function that is never called, so the loading flags are never set.
        this.preAssetsLoad(level);

        return Promise.all([
            Audio.load(this.audio(level), level),
            // @ts-expect-error TODO(ts): Video.load takes no arguments; the video assets and level are ignored
            Video.load(this.video(level), level),
            Images.load(this.images(level), this.textures(level), this.cubeTextures(level), level),
            Models.loadModels(this.models(level), level),
            Scripts.load(this.scripts(level), level),
        ])
            .then(this.postAssetsLoad(level))
            .catch(this.handleAssetsLoadError);
    };

    update(dt: number): void {
        Audio.update(dt);
        Lights.update(dt);
    }

    toJSON(): Record<string, any> {
        return {
            ...omit(Object.values(LOADING_FLAGS), this.getCommonAssets()),
            ...Object.keys(this.assets.levels).reduce((acc, level) => {
                acc[level] = omit(Object.values(LOADING_FLAGS), this.getLevelAssets(level));
                return acc;
            }, {}),
        };
    }
}

export default new Assets();
