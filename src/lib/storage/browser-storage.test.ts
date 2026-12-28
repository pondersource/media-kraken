import type { JsonLDGraph } from '@noeldemartin/solid-utils';
import { describe, expect, it } from 'vitest';

import { parseBrowserStorageDocument } from './browser-storage';

const context = { '@vocab': 'https://schema.org/', purl: 'http://purl.org/dc/terms/' };
const date = (value: string) => ({ '@type': 'http://www.w3.org/2001/XMLSchema#dateTime', '@value': value });
const url = 'browser-storage://movies/symbol-2009#it';

describe('Browser storage from version 0.1', () => {
    it('reads movies with their watch dates', async () => {
        const movies = await parseBrowserStorageDocument({
            '@graph': [
                {
                    '@context': context,
                    '@type': 'Movie',
                    '@id': url,
                    'purl:created': date('2020-07-03T11:30:09.000Z'),
                    name: 'Symbol',
                    datePublished: date('2009-09-12T00:00:00.000Z'),
                    sameAs: [{ '@id': 'https://www.themoviedb.org/movie/42430' }],
                },
                {
                    '@context': context,
                    '@type': 'WatchAction',
                    '@id': 'browser-storage://movies/symbol-2009#watched',
                    object: { '@id': url },
                    endTime: date('2020-07-04T11:30:09.000Z'),
                },
            ],
        } as unknown as JsonLDGraph);

        expect(movies).toEqual([
            {
                title: 'Symbol',
                description: undefined,
                posterUrl: undefined,
                releaseDate: new Date('2009-09-12T00:00:00.000Z'),
                externalUrls: ['https://www.themoviedb.org/movie/42430'],
                watchedAt: [new Date('2020-07-04T11:30:09.000Z')],
                createdAt: new Date('2020-07-03T11:30:09.000Z'),
            },
        ]);
    });

    it('ignores documents without movies', async () => {
        const movies = await parseBrowserStorageDocument({
            '@graph': [{ '@type': 'http://www.w3.org/ns/ldp#Container', '@id': 'browser-storage://movies/' }],
        } as unknown as JsonLDGraph);

        expect(movies).toEqual([]);
    });
});
