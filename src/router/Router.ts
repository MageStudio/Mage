import GameRunner from "../runner/GameRunner";
import Assets from "../core/Assets";
import Features from "../lib/features";
import Config from "../core/config";
import State from "../state";
import Fonts from "../ui/hud/fonts";

import { toQueryString, parseQuery } from "../lib/query";
import { FEATURE_NOT_SUPPORTED } from "../lib/messages";
import {
    ROOT,
    HASH,
    DIVIDER,
    BEFORE_UNLOAD,
    HASH_CHANGE,
    DEFAULT_SELECTOR,
    QUERY_START,
} from "../lib/constants";

import * as UI from "../ui";
import { setLocationHash, getLocationHash } from "../lib/location";

export type LevelClass = new (...args: any[]) => any;

export type RouteQuery = Record<string, string>;

export interface RouteOptions {
    [key: string]: any;
}

export interface HashAndQuery {
    hash: string;
    query: RouteQuery;
}

class Router {
    declare routes: string[];
    declare currentLevel: string;

    constructor() {
        this.routes = [];
        this.currentLevel = ROOT;
    }

    static extractHashAndQuery(): HashAndQuery {
        const [route, query] = Router.cleanRoute(getLocationHash()).split(QUERY_START);

        return {
            // location.hash is percent-encoded (e.g. "#/Sunny%20Meadow"), while routes
            // registered via on() are raw strings. Only the route is decoded, after splitting,
            // so encoded "?", "&" or "=" can't change where the query is split.
            hash: decodeURIComponent(route),
            query: parseQuery(query),
        };
    }

    static areRoutesIdentical = (routeA: string, routeB: string): boolean => routeA === routeB;

    static cleanRoute(route = HASH): string {
        if (!route.length) {
            return ROOT;
        }

        return route.split(HASH)[1];
    }

    setCurrentLevel = (hash: string): void => {
        this.currentLevel = hash;

        Assets.setCurrentLevel(this.currentLevel);
        Config.setCurrentLevel(this.currentLevel);
    };

    getCurrentLevel = (): string => this.currentLevel;

    isValidRoute = (route: string): boolean => this.routes.includes(route);

    handleHashChange = (): Promise<any> => {
        UI.requestLoadingScreen();
        return this.startLevel();
    };

    on(route: string, classname: LevelClass): void {
        if (GameRunner.register(route, classname)) {
            this.routes.push(route);
        }
    }

    goTo(path: string, options: RouteOptions = {}, origin: string = this.getCurrentLevel()): void {
        if (!Router.areRoutesIdentical(origin, path)) {
            // browsers leave "%", "?" and "#" unencoded when assigning location.hash,
            // so encode each segment here to mirror the decoding in extractHashAndQuery.
            const encodedPath = path.split(DIVIDER).map(encodeURIComponent).join(DIVIDER);

            setLocationHash(encodedPath, toQueryString(options));
        }
    }

    setGlobalWindowEventsListeners(): void {
        window.addEventListener(HASH_CHANGE, this.handleHashChange, false);
        window.addEventListener(BEFORE_UNLOAD, this.stop);
    }

    removeGlobaWindowEventsListeners(): void {
        window.removeEventListener(HASH_CHANGE, this.handleHashChange);
        window.removeEventListener(BEFORE_UNLOAD, this.stop);
    }

    stop = (): void => {
        this.removeGlobaWindowEventsListeners();

        UI.unmount();
    };

    startLevel = (): Promise<any> => {
        const { hash, query } = Router.extractHashAndQuery();

        if (this.isValidRoute(hash)) {
            this.setCurrentLevel(hash);

            // No HUD element or label may exist before the fonts have settled (or timed out).
            return Promise.all([Assets.load(hash), Fonts.whenReady()])
                .then(() => GameRunner.start(hash, query))
                .then(level => {
                    UI.removeLoadingScreen();
                    return Promise.resolve(level);
                });
        } else {
            this.goTo(ROOT, query, hash);
            return Promise.resolve(null);
        }
    };

    handleStartError = (e: any): void => {
        if (e instanceof Array) {
            const features = e.map(({ name }: { name: string }) => name);
            // TODO(ts): `features` is an array passed to String.concat (coerced to a string)
            // @ts-expect-error: known type error, see the TODO above
            console.error(FEATURE_NOT_SUPPORTED.concat(features));
        } else {
            console.error(e);
        }
    };

    start(config: Record<string, any>, assets?: Record<string, any>): Promise<any> {
        const { selector = DEFAULT_SELECTOR } = config;

        const { hash } = Router.extractHashAndQuery();
        if (!this.isValidRoute(hash)) {
            setLocationHash(ROOT);
        }

        this.setGlobalWindowEventsListeners();

        Config.setConfig(config);
        // Starts right away, in parallel with the assets; whenReady() is awaited in startLevel.
        Fonts.start();
        Config.setContainer(selector);

        UI.requestLoadingScreen();
        UI.mount();

        Features.setUpPolyfills();
        Assets.setAssets(assets);

        return Features.checkSupportedFeatures()
            .then(() => State._start(Config.state(null)))
            .then(() => Assets.load(hash))
            .then(this.startLevel)
            .catch(this.handleStartError);
    }
}

export default new Router();
