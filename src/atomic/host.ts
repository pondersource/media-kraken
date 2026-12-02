import type Movie from '@/models/soukai/Movie';
import type WatchAction from '@/models/soukai/WatchAction';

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
let resolvePoster = (url?: string): string | undefined => url;

export function setAtomicStore(store: AtomicStore, posterResolver: typeof resolvePoster): void {
    hostStore = store;
    resolvePoster = posterResolver;
}

export function displayPoster(url?: string): string | undefined {
    return resolvePoster(url);
}

export function getAtomicStore(): AtomicStore {
    return hostStore;
}

// The Atomic view installs its data handler before mounting the original UI.
// Movie also runs in the standalone app's worker, which has no Vue services.
type WatchMovie = (movie: Movie, when: Date) => Promise<WatchAction>;

let watchMovie: WatchMovie;

export function setAtomicWatchHandler(handler: WatchMovie): void {
    watchMovie = handler;
}

export function watchMovieInAtomic(movie: Movie, when: Date): Promise<WatchAction> {
    return watchMovie(movie, when);
}
