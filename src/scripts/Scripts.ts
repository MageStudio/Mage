import BaseCar from "./builtin/BaseCar";
import SmoothCarFollow from "./builtin/SmoothCarFollow";
import { DEPRECATIONS, SCRIPT_NEEDS_TO_BE_INSTANCE, SCRIPT_NOT_PROVIDED } from "../lib/messages";

export const BUILTIN = {
    BASECAR: "BaseCar",
    TRAILS: "Trails",
    SMOOTH_CAR_FOLLOW: "SmoothCarFollow",
};
export type ScriptClass = new (...args: any[]) => any;

export interface ScriptDescription {
    name: string;
    script: ScriptClass;
}

export class Scripts {
    declare map: Record<string, ScriptClass>;
    declare scripts: Record<string, ScriptClass>;

    constructor() {
        this.map = {
            [BUILTIN.BASECAR]: BaseCar,
            [BUILTIN.SMOOTH_CAR_FOLLOW]: SmoothCarFollow,
        };
    }

    get BUILTIN(): typeof BUILTIN {
        return BUILTIN;
    }

    update(): void {}

    load = (scripts: Record<string, ScriptClass>, _level?: string): Promise<any> => {
        this.scripts = scripts;
        const keys = Object.keys(scripts);

        if (!keys.length) {
            return Promise.resolve("scripts");
        }

        return Promise.all(keys.map(name => this.register(name, this.scripts[name])));
    };

    set(id: string, ScriptClass: ScriptClass): void {
        this.map[id] = ScriptClass;
    }

    has(name: string): boolean {
        return !!this.map[name];
    }

    get(name: string): any {
        const ScriptClass = this.map[name];

        if (ScriptClass) {
            return new ScriptClass(name);
        }

        return false;
    }

    create(name: string, ScriptClass: ScriptClass): void {
        console.warn(DEPRECATIONS.SCRIPTS_CREATE);
        this.register(name, ScriptClass);
    }

    register(name: string, ScriptClass?: ScriptClass): void {
        if (ScriptClass) {
            const script = new ScriptClass();
            if (script.__check && script.__check()) {
                this.set(name, ScriptClass);
            } else {
                console.error(SCRIPT_NEEDS_TO_BE_INSTANCE({ name }));
            }
        } else {
            console.error(SCRIPT_NOT_PROVIDED);
        }
    }

    registerList(list: ScriptDescription[]): void {
        list.forEach(({ name, script }) => this.register(name, script));
    }
}

export default new Scripts();
