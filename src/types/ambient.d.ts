// Ambient declarations for globals and bundler-only module specifiers.

// Rollup `worker:` imports (rollup-plugin-web-worker-loader) default-export a Worker constructor.
declare module "worker:*" {
    const WorkerFactory: new () => Worker;
    export default WorkerFactory;
}

// Ammo.js is loaded into the physics worker via importScripts.
declare const Ammo: any;

declare function importScripts(...urls: string[]): void;
