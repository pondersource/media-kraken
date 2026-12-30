// What happens when two devices change the same movie. These tests replace rs.js with the stand-in from rs-stub/, so they need no storage server.
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { test: base, expect } = require('@playwright/test');
const { Parser } = require('n3');
const { acknowledgeBeta, open } = require('./app.cjs');
const { fixtures } = require('./rs-stub/playwright.cjs');

const test = base.extend(fixtures);
test.use({ rsScript: '**/storage/rs.js', serviceWorkers: 'block' });

const answers = join(__dirname, '../e2e/fixtures');
const schema = 'https://schema.org/';
const rdfType = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

/** Answers for TMDB with the same recorded data as upstream's tests in e2e/. */
function answerTMDB(route) {
    const { pathname, searchParams } = new URL(route.request().url());
    const path = pathname.replace('/3/', '');
    const file = path === 'search/multi' ? `search/${searchParams.get('query').replaceAll(' ', '-')}` : path;
    const answer = join(answers, file + '.json');
    return existsSync(answer) ? route.fulfill({ path: answer }) : route.fallback();
}

/** Opens the app on a new device, without access to the internet. */
async function start(page) {
    await page.context().route(url => !['localhost', 'storage.test'].includes(url.hostname), route => route.abort());
    await open(page);
    await page.context().route('https://api.themoviedb.org/**', answerTMDB);
    await acknowledgeBeta(page);
}

/** Every document that the app stored, by its address inside the Pod that the data module presents. */
function documents(storage) {
    const found = {};
    for (const path of storage.paths('/movies/_rs/resources/')) {
        const { url, resource } = storage.json(path);
        found[new URL(url).pathname] = { path, quads: new Parser({ baseIRI: url }).parse((resource.triples || []).join('\n')) };
    }
    return found;
}

/** The values of a property in one document. */
function values(storage, pathname, property) {
    return (documents(storage)[pathname]?.quads || []).filter(({ predicate }) => predicate.value === property).map(({ object }) => object.value);
}

async function addTheMatrix(page) {
    await page.getByRole('button', { name: 'Press "s" to start searching' }).click();
    await page.getByRole('combobox', { name: 'Search movies and shows' }).fill('matrix');
    await page.getByRole('option', { name: 'The Matrix Movie — 1999' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Watch later' }).click();
    await expect(movie(page, 'Pending')).toBeVisible();
}

const movie = (page, status) => page.getByRole('link', { name: `The Matrix (${status})`, exact: true });

const openMovies = page => page.getByRole('link', { name: 'My Movies' }).click();

const theMatrix = '/movies/the-matrix-1999';
const watchActions = storage => values(storage, theMatrix, rdfType).filter(type => type === schema + 'WatchAction');

/** Changes a movie as another app does, without telling this device yet. */
function changeElsewhere(storage, change) {
    const { path } = documents(storage)[theMatrix];
    const { url, resource } = storage.json(path);
    const body = { url, resource: { ...resource, etag: '"elsewhere"', triples: resource.triples.map(change) } };
    storage.set(path, { type: 'application/json; charset=UTF-8', text: JSON.stringify(body) });
}

/** Waits until this device has stored that the movie was watched, while the storage can't be reached. */
async function watchedHere(page, storage) {
    const { path } = documents(storage)[theMatrix];
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), `rs-stub:file:${path}`)).toContain('WatchAction');
}

test.beforeEach(async ({ page, storage }) => {
    await start(page);
    await addTheMatrix(page);
    await expect.poll(() => values(storage, theMatrix, schema + 'name')).toContain('The Matrix');
    await openMovies(page);
});

test('a movie watched on another device shows without synchronizing by hand', async ({ page, storage, newDevice }) => {
    const other = await newDevice();
    await start(other);
    await openMovies(other);
    await other.getByRole('button', { name: 'Mark The Matrix as watched' }).click();
    await expect.poll(() => watchActions(storage)).toHaveLength(1);
    await expect(movie(page, 'Watched')).toBeVisible();
    expect(watchActions(storage)).toHaveLength(1);
});

test('an edit that lost to another version is put back into that version', async ({ page, storage }) => {
    storage.offline = true;
    await page.getByRole('button', { name: 'Mark The Matrix as watched' }).click();
    await watchedHere(page, storage);
    changeElsewhere(storage, triple => triple.includes('schema.org/description>') ? triple.replace(/".*"/, '"Changed elsewhere"') : triple);
    expect(watchActions(storage)).toHaveLength(0);
    storage.offline = false;
    await storage.notify();
    await expect.poll(() => watchActions(storage)).toHaveLength(1);
    expect(values(storage, theMatrix, schema + 'description')).toEqual(['Changed elsewhere']);
    await expect(movie(page, 'Watched')).toBeVisible();
});
