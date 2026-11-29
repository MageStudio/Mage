/*
    A dynamic script that can be attached to an entity.
    This is a script that needs to be updated during the game loop.
*/
export interface ScriptOptions {
    [key: string]: any;
}

export default class BaseScript {
    declare __name: string;
    declare hasStarted: boolean;
    declare isDisposed: boolean;
    declare options: ScriptOptions;

    __check() {
        return true;
    }

    __isStatic() {
        return false;
    }

    __hasStarted() {
        return this.hasStarted;
    }

    __isDisposed() {
        return this.isDisposed;
    }

    __setStartedFlag(flag: boolean) {
        this.hasStarted = flag;
    }

    __setDisposedFlag(flag: boolean) {
        this.isDisposed = flag;
    }

    constructor(name?: string) {
        this.__name = name || this.constructor.name;
        this.hasStarted = false;
        this.isDisposed = false;
        this.options = {};
    }

    getName(): string {
        return this.__name;
    }

    start(_element?: any, _options?: ScriptOptions): void {}

    update(_dt?: number): void {}

    physicsUpdate(_dt?: number): void {}

    onPause(): void {}

    onResume(): void {}

    onDispose(): void {}

    toJSON(_parseJSON = false): { name: string } {
        return {
            // @ts-expect-error TODO(ts): `name` is not a method (getName is); this throws
            name: this.name(),
        };
    }
}
