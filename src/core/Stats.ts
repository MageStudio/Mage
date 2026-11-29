/**
 * @author mrdoob / http://mrdoob.com/
 */
import { Subject } from "rxjs";
import Instancing from "./Instancing";
import features, { FEATURES } from "../lib/features";

const ONE_MB = 1048576;

export interface RenderStats {
    calls: number;
    triangles: number;
    instancedGroups: number;
    instancedMeshes: number;
}

export class Stats {
    declare beginTime: number;
    declare prevTime: number;
    declare frames: number;
    declare _fps: number;
    declare _fpsMax: number;
    declare fps: Subject<number>;
    declare render: Subject<RenderStats>;
    declare _calls: number;
    declare _triangles: number;
    declare memory: Subject<number>;
    declare memoryMax: Subject<number>;

    constructor() {
        this.beginTime = (performance || Date).now();
        this.prevTime = this.beginTime;

        this.frames = 0;
        this._fps = 0;
        this._fpsMax = 100;
        this.fps = new Subject();
        this.render = new Subject();
        this._calls = 0;
        this._triangles = 0;
        this.memory = new Subject();
        this.memoryMax = new Subject();
    }

    init(): void {
        this.beginTime = (performance || Date).now();
    }

    getFPS(): number {
        this.frames++;
        const time = (performance || Date).now();

        if (time >= this.prevTime + 1000) {
            this._fps = (this.frames * 1000) / (time - this.prevTime);
            this.prevTime = time;
            this.frames = 0;
            this.fps.next(this._fps);
            const { groups, meshes } = Instancing.getStats();
            this.render.next({
                calls: this._calls,
                triangles: this._triangles,
                instancedGroups: groups,
                instancedMeshes: meshes,
            });
        }

        this.beginTime = time;

        return this._fps;
    }

    subscribe(handler: (fps: number) => void): () => void {
        this.fps.subscribe(handler);

        // @ts-expect-error TODO(ts): Subject.unsubscribe() takes no argument; it closes the fps Subject for every subscriber
        return () => this.fps.unsubscribe(handler);
    }

    getMemoryUsage(): void {
        if (features.isFeatureSupported(FEATURES.MEMORY)) {
            this.memory.next(performance.memory.usedJSHeapSize / ONE_MB);
            this.memoryMax.next(performance.memory.jsHeapSizeLimit / ONE_MB);
        }
    }

    update(dt: number, info?: any): void {
        // info is the renderer's WebGLInfo; it holds the last completed frame's totals
        this._calls = info?.render?.calls ?? 0;
        this._triangles = info?.render?.triangles ?? 0;
        this.getFPS();
    }
}

export default new Stats();
