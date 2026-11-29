// GameRunner is referenced only inside functions: GameRunner imports State, so a top-level
// use would be a circular-import hazard.
import GameRunner from "../runner/GameRunner";

const SAVE_VERSION = 1;
const KEY_PREFIX = "mage:save:";
const DEFAULT_SLOT = "default";
const ADAPTER_METHODS = ["getItem", "setItem", "removeItem", "keys"];

const unavailable = (): Error => new Error("mage.state.save: localStorage is not available");

const getLocalStorage = (): Storage => {
    try {
        if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
    } catch {
        // Access to localStorage can throw (blocked site data); treat it as unavailable.
    }

    throw unavailable();
};

export interface StorageAdapter {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
    keys: () => string[];
}

export interface SaveRecord {
    version: number;
    timestamp: number;
    path: string;
    game: any;
}

export interface SaveSummary {
    slot: string;
    path: string;
    timestamp: number;
}

export const createLocalStorageAdapter = (): StorageAdapter => ({
    getItem: (key: string) => getLocalStorage().getItem(key),
    setItem: (key: string, value: string) => getLocalStorage().setItem(key, value),
    removeItem: (key: string) => getLocalStorage().removeItem(key),
    keys: () => {
        const storage = getLocalStorage();
        const keys: string[] = [];

        for (let i = 0; i < storage.length; i++) {
            keys.push(storage.key(i));
        }

        return keys;
    },
});

export const assertAdapter = (adapter: any): void => {
    ADAPTER_METHODS.forEach(method => {
        if (!adapter || typeof adapter[method] !== "function") {
            throw new TypeError(`mage.state.setStorage: adapter is missing "${method}"`);
        }
    });
};

const keyFor = (slot: string): string => `${KEY_PREFIX}${slot}`;

const parseRecord = (raw: string): SaveRecord => {
    const record = JSON.parse(raw);

    if (!record || record.version !== SAVE_VERSION) {
        throw new Error(`mage.state.load: unsupported save version ${record && record.version}`);
    }

    return record;
};

export const save = (state: any, slot: string = DEFAULT_SLOT): SaveRecord => {
    const record = {
        version: SAVE_VERSION,
        timestamp: Date.now(),
        path: GameRunner.getCurrentPath(),
        game: state.get("game"),
    };

    state._storage.setItem(keyFor(slot), JSON.stringify(record));

    return record;
};

export const load = (
    state: any,
    slot: string = DEFAULT_SLOT,
): { path: string; timestamp: number } | null => {
    const raw = state._storage.getItem(keyFor(slot));

    if (raw === null || raw === undefined) return null;

    const record = parseRecord(raw);

    state.hydrate({ version: 1, game: record.game, level: {} });

    return { path: record.path, timestamp: record.timestamp };
};

export const listSaves = (state: any): SaveSummary[] => {
    const storage = state._storage;

    return storage
        .keys()
        .filter((key: unknown) => typeof key === "string" && key.startsWith(KEY_PREFIX))
        .map((key: string) => {
            try {
                const { path, timestamp } = JSON.parse(storage.getItem(key));

                return { slot: key.slice(KEY_PREFIX.length), path, timestamp };
            } catch {
                return null;
            }
        })
        .filter(Boolean)
        .sort((a, b) => b.timestamp - a.timestamp);
};

export const deleteSave = (state: any, slot: string): void => {
    state._storage.removeItem(keyFor(slot));
};
