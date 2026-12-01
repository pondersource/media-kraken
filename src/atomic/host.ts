export const atomicBuild = process.env.VUE_APP_ATOMIC_BUILD === 'true';

export interface AtomicRow {
    subject: string;
    error?: unknown;
    get(property: string): any;
    set(property: string, value: string): void;
    save(): Promise<unknown>;
    destroy(): Promise<void>;
}

export interface AtomicStore {
    getData(): Promise<{ table: string; rowClass: string } | undefined>;
    query(query: { property: string; value: string; page: number; pageSize: number }): Promise<string[]>;
    getMany(subjects: string[]): Promise<AtomicRow[]>;
    getResource(subject: string): Promise<AtomicRow>;
    newResource(options: { parent: string; isA: string[]; propVals: Record<string, string> }): Promise<AtomicRow>;
    ui?: {
        openExternal?(url: string): Promise<boolean>;
        getPreferences?(): Promise<Record<string, string>>;
        setPreference?(key: string, value: string | null): Promise<void>;
        download?(blob: Blob, name: string): Promise<void>;
        lookupMovieDatabase?(path: string, parameters: Record<string, string>): Promise<unknown>;
        loadMoviePoster?(url: string): Promise<Blob | null>;
    };
}

let hostStore: AtomicStore;

export function setAtomicStore(store: AtomicStore): void {
    hostStore = store;
}

export function getAtomicStore(): AtomicStore {
    return hostStore;
}
