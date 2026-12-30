import type Entity from "../entities/Entity";
import type { Object3D } from "three";

export type UniverseCallback<T = unknown> = (element: Entity, uuid: string) => T;

export interface UniverseJSON {
    elements: any[];
}

export class Universe {
    declare reality: Record<string, Entity>;
    declare nameIndex: Record<string, string[]>;
    declare worker: any;

    constructor() {
        this.reality = {}; // uuid -> element (primary storage)
        this.nameIndex = {}; // name -> uuid[] (reverse index for name lookups)
        this.worker = undefined;
    }

    get(id: string): Entity | undefined {
        // Primary: lookup by UUID
        if (this.reality[id]) {
            return this.reality[id];
        }
        // Fallback: lookup by name (backward compat for user scripts)
        return this.getByName(id);
    }

    getByName(name: string): Entity | undefined {
        const uuids = this.nameIndex[name];
        if (uuids && uuids.length > 0) {
            return this.reality[uuids[0]];
        }
    }

    getByUUID(uuid: string): Entity | undefined {
        return this.reality[uuid];
    }

    find(element: Object3D | null | undefined): Entity | undefined {
        if (!element) return;

        // Traverse up the THREE.js parent chain to find the closest Mage entity.
        // This ensures that when clicking on a child mesh that's nested inside
        // a parent entity's body, we find the child entity (not the parent).
        let current = element;
        while (current) {
            // Check if any entity's body IS this object directly
            let found: Entity;
            this.forEach(el => {
                if (!found && el.hasBody() && el.getBody() === current) {
                    found = el;
                }
            });
            if (found) {
                return found;
            }
            current = current.parent;
        }

        // Fallback: use the original has() check for edge cases
        let fallback: Entity;
        this.forEach(el => {
            if (el.has(element) && !fallback) {
                fallback = el;
            }
        });

        return fallback;
    }

    getByTag(tagName: string): Entity[] {
        const elements: Entity[] = [];
        this.forEach(element => {
            if (element.hasTag(tagName)) {
                elements.push(element);
            }
        });

        return elements;
    }

    set(uuid: string, element: Entity): void {
        this.reality[uuid] = element;

        // Maintain name index
        const name = element.getName ? element.getName() : undefined;
        if (name) {
            if (!this.nameIndex[name]) {
                this.nameIndex[name] = [];
            }
            if (!this.nameIndex[name].includes(uuid)) {
                this.nameIndex[name].push(uuid);
            }
        }
    }

    reset = (): void => {
        this.reality = {};
        this.nameIndex = {};
    };

    updateNameIndex(uuid: string, oldName?: string, newName?: string): void {
        // Remove from old name's list
        if (oldName && this.nameIndex[oldName]) {
            this.nameIndex[oldName] = this.nameIndex[oldName].filter(u => u !== uuid);
            if (this.nameIndex[oldName].length === 0) {
                delete this.nameIndex[oldName];
            }
        }
        // Add to new name's list
        if (newName) {
            if (!this.nameIndex[newName]) {
                this.nameIndex[newName] = [];
            }
            if (!this.nameIndex[newName].includes(uuid)) {
                this.nameIndex[newName].push(uuid);
            }
        }
    }

    // @deprecated - indexing is now handled inside set()
    storeUUIDToElementNameReference(_uuid?: string, _name?: string): void {
        // no-op: set() handles name indexing
    }

    // @deprecated - use updateNameIndex() instead
    replaceUUIDToElementNameReference(_uuid?: string, _newName?: string): void {
        // no-op: use updateNameIndex() instead
    }

    remove(uuid: string): void {
        const element = this.reality[uuid];
        if (element) {
            const name = element.getName ? element.getName() : undefined;
            if (name && this.nameIndex[name]) {
                this.nameIndex[name] = this.nameIndex[name].filter(u => u !== uuid);
                if (this.nameIndex[name].length === 0) {
                    delete this.nameIndex[name];
                }
            }
        }
        delete this.reality[uuid];
    }

    forEach = (callback: UniverseCallback): void => {
        Object.keys(this.reality).forEach(k => callback(this.reality[k], k));
    };

    forEachAsync = (callback: UniverseCallback): Promise<unknown> => {
        const keys = Object.keys(this.reality);

        return new Promise(resolve => {
            Promise.all(keys.map(k => callback(this.reality[k], k))).then(resolve);
        });
    };

    // Scripts can dispose other entities mid-pass, so each key is looked up again and skipped
    // if its entity is gone.
    private eachLive(callback: (element: Entity) => void): void {
        Object.keys(this.reality).forEach(k => {
            const element = this.reality[k];
            if (element) callback(element);
        });
    }

    update(dt: number): void {
        this.eachLive(element => element.update(dt));
    }

    onPhysicsUpdate(dt: number): void {
        this.eachLive(element => element.onPhysicsUpdate(dt));
    }

    onPause(): void {
        this.eachLive(element => element.onPause());
    }

    onResume(): void {
        this.eachLive(element => element.onResume());
    }

    bigfreeze = (): void => {
        this.forEach(o => {
            // eslint-disable-next-line @typescript-eslint/no-unused-expressions
            o && o.dispose && o.dispose();
        });
        this.reset();
    };

    toJSON(parseJSON = false): UniverseJSON {
        const elements = Object.keys(this.reality)
            .map(k => this.get(k))
            .filter(
                element =>
                    element.isSerializable() &&
                    (element.isMesh() ||
                        element.isModel() ||
                        element.isScenery() ||
                        element.isParticle()),
            )
            .map(element => element.toJSON(parseJSON));

        return { elements };
    }
}

export default new Universe();
