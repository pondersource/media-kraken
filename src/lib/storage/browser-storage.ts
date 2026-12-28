import { App, Errors } from '@aerogel/core';
import { getTrackedModels, loadTrackedModels } from '@aerogel/reactivity';
import { jsonldToQuads } from '@noeldemartin/solid-utils';
import type { JsonLDGraph } from '@noeldemartin/solid-utils';
import { parseDate } from '@noeldemartin/utils';

import Movie from '@/models/Movie';

const DATABASE = 'soukai-media-kraken';
const CACHE_DATABASE = 'media-kraken';
const IMPORTED_KEY = 'media-kraken-browser-storage-imported';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const PURL_CREATED = 'http://purl.org/dc/terms/created';
const SCHEMA = 'https://schema.org/';

export interface BrowserStorageMovie {
    title: string;
    description?: string;
    releaseDate?: Date;
    posterUrl?: string;
    externalUrls: string[];
    watchedAt: Date[];
    createdAt?: Date;
}

/** Reads the movies from a document that version 0.1 of the app stored in this browser. */
export async function parseBrowserStorageDocument(document: JsonLDGraph): Promise<BrowserStorageMovie[]> {
    const quads = await jsonldToQuads(document);
    const subjects = (type: string) =>
        quads
            .filter(({ predicate, object }) => predicate.value === RDF_TYPE && object.value === SCHEMA + type)
            .map(({ subject }) => subject.value);
    const values = (subject: string, property: string) =>
        quads
            .filter((quad) => quad.subject.value === subject && quad.predicate.value === property)
            .map(({ object }) => object.value);
    const date = (subject: string, property: string) => parseDate(values(subject, property)[0]) ?? undefined;
    const watchActions = subjects('WatchAction');

    return subjects('Movie').flatMap((url) => {
        const [title] = values(url, SCHEMA + 'name');

        if (!title) {
            return [];
        }

        return {
            title,
            description: values(url, SCHEMA + 'description')[0],
            releaseDate: date(url, SCHEMA + 'datePublished'),
            posterUrl: values(url, SCHEMA + 'image')[0],
            externalUrls: values(url, SCHEMA + 'sameAs'),
            watchedAt: watchActions
                .filter((action) => values(action, SCHEMA + 'object').includes(url))
                .map((action) => date(action, SCHEMA + 'endTime') ?? date(action, SCHEMA + 'startTime') ?? new Date()),
            createdAt: date(url, PURL_CREATED),
        };
    });
}

/**
 * Version 0.1 of the app kept a cache in the database that version 0.2 uses for its data. The app can't
 * start with it, and it only held copies.
 */
export async function removeObsoleteCache(): Promise<void> {
    const database = await openExistingDatabase(CACHE_DATABASE);

    if (!database) {
        return;
    }

    const isObsolete = database.objectStoreNames.contains('models-cache');

    database.close();

    if (isObsolete) {
        await requestResult(indexedDB.deleteDatabase(CACHE_DATABASE));
    }
}

/**
 * Version 0.1 of the app could be used without an account, and kept those movies in a database that
 * version 0.2 doesn't know. Copy them once, and leave the old database alone.
 */
export async function importBrowserStorage(): Promise<void> {
    if (localStorage.getItem(IMPORTED_KEY)) {
        return;
    }

    try {
        const documents = await readBrowserStorageDocuments();

        if (documents.length > 0) {
            await importMovies((await Promise.all(documents.map(parseBrowserStorageDocument))).flat());
        }

        localStorage.setItem(IMPORTED_KEY, App.version);
    } catch (error) {
        await Errors.report(error);
    }
}

async function importMovies(movies: BrowserStorageMovie[]): Promise<void> {
    await loadTrackedModels(Movie);

    for (const { watchedAt, createdAt, ...attributes } of movies) {
        // An earlier import can have stopped halfway.
        const exists = getTrackedModels(Movie).some(
            (movie) =>
                movie.title === attributes.title && movie.releaseDate?.getTime() === attributes.releaseDate?.getTime(),
        );

        if (exists) {
            continue;
        }

        const movie = new Movie(attributes);

        // Soukai reads this when it creates the metadata of a model with dates in the old format.
        createdAt && Object.assign(movie, { _legacyTimestamps: { createdAt } });

        movie.mintUrl();
        watchedAt.forEach((date) => movie.addWatch(date));

        await movie.save();
    }
}

async function readBrowserStorageDocuments(): Promise<JsonLDGraph[]> {
    const database = await openExistingDatabase(DATABASE);

    if (!database) {
        return [];
    }

    try {
        const stores = Array.from(database.objectStoreNames);
        const documents = await Promise.all(
            stores.map((name) => requestResult(database.transaction(name).objectStore(name).getAll())),
        );

        return documents.flat();
    } finally {
        database.close();
    }
}

function openExistingDatabase(name: string): Promise<IDBDatabase | null> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        let isMissing = false;

        request.onupgradeneeded = () => {
            isMissing = true;
            request.transaction?.abort();
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => (isMissing ? resolve(null) : reject(request.error));
    });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}
