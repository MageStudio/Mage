const DEFAULT_LIMIT = 100;

export interface HistoryEntry {
    root: any;
    revision: number;
    label: string;
    timestamp: number;
}

export interface HistoryEntryInfo {
    revision: number;
    label: string;
    timestamp: number;
    current: boolean;
}

type TravelKind = "undo" | "redo" | "goTo";

const createEntry = (
    root: any,
    revision: number,
    label: string,
    timestamp: number,
): HistoryEntry => ({ root, revision, label, timestamp });

export class History {
    declare _state: any;
    declare _limit: number;
    declare _entries: HistoryEntry[];
    declare _index: number;

    constructor(state: any) {
        this._state = state;
        this._limit = DEFAULT_LIMIT;
        this._entries = [createEntry(state._root, state._revision, "init", Date.now())];
        this._index = 0;
    }

    undo(): boolean {
        if (!this.canUndo()) return false;

        this._move(this._index - 1, "undo");

        return true;
    }

    redo(): boolean {
        if (!this.canRedo()) return false;

        this._move(this._index + 1, "redo");

        return true;
    }

    canUndo(): boolean {
        return this._index > 0;
    }

    canRedo(): boolean {
        return this._index >= 0 && this._index < this._entries.length - 1;
    }

    entries(): HistoryEntryInfo[] {
        return this._entries.map(({ revision, label, timestamp }, index) => ({
            revision,
            label,
            timestamp,
            current: index === this._index,
        }));
    }

    goTo(revision: number): void {
        const index = this._entries.findIndex(entry => entry.revision === revision);

        if (index === -1) {
            throw new Error(`mage.state.history.goTo: revision ${revision} is not in history`);
        }

        this._move(index, "goTo");
    }

    clear(): void {
        if (this._limit === 0) return;

        this._entries = [this._entries[this._index]];
        this._index = 0;
    }

    // Internal

    _setLimit(limit: any): void {
        const parsed = Number(limit);

        limit = Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : DEFAULT_LIMIT;
        this._limit = limit;

        if (limit === 0) {
            this._entries = [];
            this._index = -1;

            return;
        }

        if (this._entries.length === 0) {
            const state = this._state;

            this._entries = [createEntry(state._root, state._revision, "init", Date.now())];
            this._index = 0;

            return;
        }

        this._trim();
    }

    _record(commit: { revision: number; label: string; timestamp: number }, root: any): void {
        if (this._limit === 0) return;

        this._entries.length = this._index + 1;
        this._entries.push(createEntry(root, commit.revision, commit.label, commit.timestamp));
        this._index++;
        this._trim();
    }

    _trim(): void {
        const excess = this._entries.length - this._limit;

        if (excess <= 0) return;

        this._entries.splice(0, excess);
        this._index = Math.max(0, this._index - excess);
    }

    _move(index: number, kind: TravelKind): void {
        const entry = this._entries[index];

        // Rejected moves must not touch the index. It moves before _travel so that
        // subscribers see the new position, and a subscriber error must not undo it.
        this._state._assertCanTravel(kind);
        this._index = index;
        this._state._travel(entry.root, entry.revision, kind);
    }
}
