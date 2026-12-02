import { AtomicRow, AtomicStore, getAtomicStore } from './host';

import MediaContainer from '@/models/soukai/MediaContainer';
import Movie from '@/models/soukai/Movie';
import WatchAction from '@/models/soukai/WatchAction';

const parent = 'https://atomicdata.dev/properties/parent';
const isA = 'https://atomicdata.dev/properties/isA';
const name = 'https://atomicdata.dev/properties/name';
const description = 'https://atomicdata.dev/properties/description';
const prefix = 'media-kraken-movie/v1:';
const collectionUrl = 'https://media-kraken.invalid/movies/';
const pageSize = 100;

interface MovieData {
    year?: number | null;
    watchedAt?: string | null;
    releaseDate?: string;
    createdAt?: string;
    summary?: string;
    posterUrl?: string;
    externalUrls?: string[];
    actions?: { createdAt: string; startTime?: string; endTime?: string }[];
}

function date(value: string | undefined | null): Date | undefined {
    if (!value) return;

    const result = new Date(value);

    return Number.isNaN(result.getTime()) ? undefined : result;
}

export class AtomicCollection {
    public readonly container = new MediaContainer({ name: 'Movies', url: collectionUrl }, true);

    private subjects = new WeakMap<Movie, string>();

    private constructor(private store: AtomicStore, private table: string, private rowClass: string) {}

    public static async open(): Promise<AtomicCollection> {
        const store = getAtomicStore();
        const data = await store.getData();

        if (!data?.table || !data.rowClass) throw new Error('Media Kraken needs a movie table.');

        const collection = new AtomicCollection(store, data.table, data.rowClass);
        await collection.load();

        return collection;
    }

    public async add(movie: Movie): Promise<void> {
        if (this.subjects.has(movie)) return;

        const createdAt = movie.createdAt || new Date();
        const data = {
            year: movie.releaseDate?.getFullYear() ?? null,
            watchedAt: movie.watchedAt?.toISOString() ?? null,
            releaseDate: movie.releaseDate?.toISOString(),
            createdAt: createdAt.toISOString(),
            summary: movie.description,
            posterUrl: movie.posterUrl,
            externalUrls: movie.externalUrls,
            actions: this.serializeActions(movie.actions || []),
        };
        const row = await this.store.newResource({
            parent: this.table,
            isA: [this.rowClass],
            propVals: { [name]: movie.title, [description]: prefix + JSON.stringify(data) },
        });

        const url = this.movieUrl(row.subject);
        movie.setAttributes({ url, createdAt, updatedAt: new Date() });
        movie.setExists(true);
        movie.setRelationModels('actions', this.hydrateActions(url, data));
        this.subjects.set(movie, row.subject);
        this.container.movies!.push(movie);
    }

    public static watchAction(movie: Movie, when: Date): WatchAction {
        return new WatchAction({ object: movie.url, createdAt: when, startTime: when, endTime: when });
    }

    public async setActions(movie: Movie, actions: WatchAction[]): Promise<void> {
        const row = await this.currentRow(movie);
        const data = this.read(row)!;
        const encoded = {
            ...data,
            watchedAt: actions[0]?.createdAt.toISOString() ?? null,
            actions: this.serializeActions(actions),
        };
        row.set(description, prefix + JSON.stringify(encoded));
        await row.save();
        movie.setRelationModels('actions', this.hydrateActions(movie.url, encoded));
    }

    public async remove(movie: Movie): Promise<void> {
        const row = await this.currentRow(movie);
        await row.destroy();
        this.subjects.delete(movie);
        const movies = this.container.movies!;
        const index = movies.indexOf(movie);

        if (index >= 0) movies.splice(index, 1);
    }

    private async load(): Promise<void> {
        const movies: Movie[] = [];
        const read = new Set<string>();

        for (let page = 0; ; page++) {
            const subjects = await this.store.query({ property: parent, value: this.table, page, pageSize });
            const fresh = subjects.filter(subject => !read.has(subject));

            if (fresh.length === 0) break;

            fresh.forEach(subject => read.add(subject));
            for (const row of await this.store.getMany(fresh)) {
                const data = this.read(row);
                const title = row.get(name);
                if (!data || typeof title !== 'string') continue;

                const watchedAt = date(data.watchedAt);
                const createdAt = date(data.createdAt) || watchedAt || new Date(0);
                const year = Number.isInteger(data.year) && data.year! >= 1800 && data.year! <= 2199 ? data.year : null;
                const releaseDate = date(data.releaseDate || (year ? `${year}-01-01T12:00:00Z` : undefined));
                const url = this.movieUrl(row.subject);
                const movie = new Movie({
                    url, title, createdAt, releaseDate,
                    description: data.summary,
                    posterUrl: data.posterUrl,
                    externalUrls: data.externalUrls || [],
                    updatedAt: createdAt,
                }, true);
                movie.setRelationModels('actions', this.hydrateActions(url, data));
                this.subjects.set(movie, row.subject);
                movies.push(movie);
            }
            if (subjects.length < pageSize) break;
        }

        this.container.setRelationModels('movies', movies);
    }

    private movieUrl(subject: string): string {
        return `${collectionUrl}${encodeURIComponent(subject)}#it`;
    }

    private read(row: AtomicRow): MovieData | undefined {
        if (row.error) throw new Error('Atomic could not read a movie.');
        const types = row.get(isA);
        const value = row.get(description);

        if (row.get(parent) !== this.table || !Array.isArray(types) || !types.includes(this.rowClass) ||
            typeof value !== 'string' || !value.startsWith(prefix)) return;

        const data = JSON.parse(value.slice(prefix.length));
        if (data === null || typeof data !== 'object' || Array.isArray(data)) return;

        return data;
    }

    private async currentRow(movie: Movie): Promise<AtomicRow> {
        const subject = this.subjects.get(movie);
        if (!subject) throw new Error('That movie is outside this collection.');
        const row = await this.store.getResource(subject);
        if (!this.read(row)) throw new Error('That movie is outside this collection.');

        return row;
    }

    private serializeActions(actions: WatchAction[]): NonNullable<MovieData['actions']> {
        return actions.map(action => ({
            createdAt: action.createdAt.toISOString(),
            startTime: action.startTime?.toISOString(),
            endTime: action.endTime?.toISOString(),
        }));
    }

    private hydrateActions(url: string, data: MovieData): WatchAction[] {
        const actions = data.actions ?? (data.watchedAt ? [{ createdAt: data.watchedAt }] : []);

        return actions.flatMap((action, index) => {
            const createdAt = date(action.createdAt);
            if (!createdAt) return [];

            return [new WatchAction({
                url: url.replace(/#.*$/, `#watch-${index}`),
                object: url,
                createdAt,
                startTime: date(action.startTime) || createdAt,
                endTime: date(action.endTime) || createdAt,
            }, true)];
        });
    }
}
