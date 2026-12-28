// These tests replace rs.js with the stand-in from rs-stub/, so they need no storage server.
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { test: base, expect } = require('@playwright/test');
const { Parser } = require('n3');
const { acknowledgeBeta, open, openWidget } = require('./app.cjs');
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

/** The app looks for changes in the storage when it starts, and when somebody asks for it. */
async function synchronize(page) {
    await page.getByRole('button', { name: 'Open account' }).click();
    await page.getByRole('button', { name: 'Synchronize', exact: true }).click();
    await page.keyboard.press('Escape');
}

test('a movie is saved in the storage and opens on another device', async ({ page, storage, newDevice }) => {
    await start(page);
    await addTheMatrix(page);
    await expect.poll(() => values(storage, theMatrix, schema + 'name')).toContain('The Matrix');
    expect(storage.contentType(documents(storage)[theMatrix].path)).toContain('application/json');
    expect(values(storage, theMatrix, schema + 'sameAs')).toContain('https://www.themoviedb.org/movie/603');
    expect(watchActions(storage)).toHaveLength(0);
    // Other apps find the movies through the type index.
    await expect.poll(() => values(storage, '/settings/privateTypeIndex', 'http://www.w3.org/ns/solid/terms#forClass')).toEqual([schema + 'Movie']);

    const other = await newDevice();
    await start(other);
    await openMovies(other);
    await expect(movie(other, 'Pending')).toBeVisible();
});

test('a movie watched on one device becomes watched on the other', async ({ page, storage, newDevice }) => {
    await start(page);
    await addTheMatrix(page);
    await expect.poll(() => values(storage, theMatrix, schema + 'name')).toContain('The Matrix');
    const other = await newDevice();
    await start(other);
    await openMovies(other);
    await other.getByRole('button', { name: 'Mark The Matrix as watched' }).click();
    await expect(movie(other, 'Watched')).toBeVisible();
    await expect.poll(() => watchActions(storage)).toHaveLength(1);

    await openMovies(page);
    await expect(movie(page, 'Pending')).toBeVisible();
    await synchronize(page);
    await expect(movie(page, 'Watched')).toBeVisible();
});

test('a deleted movie leaves the storage and the other device', async ({ page, storage, newDevice }) => {
    await start(page);
    await addTheMatrix(page);
    await expect.poll(() => values(storage, theMatrix, schema + 'name')).toContain('The Matrix');
    const other = await newDevice();
    await start(other);
    await openMovies(other);
    await expect(movie(other, 'Pending')).toBeVisible();

    await movie(page, 'Pending').click();
    await page.getByRole('button', { name: 'Open actions menu' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Your movie collection is empty')).toBeVisible();
    await expect.poll(() => values(storage, theMatrix, schema + 'name')).toEqual([]);
    expect(values(storage, theMatrix, rdfType)).toContain('https://vocab.noeldemartin.com/crdt/Tombstone');

    await synchronize(other);
    await expect(other.getByText('Your movie collection is empty')).toBeVisible();
});

test('a watched episode opens on another device', async ({ page, storage, newDevice }) => {
    await start(page);
    await page.getByRole('button', { name: 'Press "s" to start searching' }).click();
    await page.getByRole('combobox', { name: 'Search movies and shows' }).fill('breaking bad');
    await page.getByRole('option', { name: /^Breaking Bad/ }).click();
    await page.getByRole('combobox', { name: 'Status' }).click();
    await page.getByRole('option', { name: 'Watching' }).click();
    await page.getByRole('button', { name: 'Add to collection' }).click();
    await expect(page.getByText('1x1 Pilot')).toBeVisible();
    await page.getByRole('button', { name: 'Mark episode as watched' }).click();
    await expect(page.getByText("1x2 Cat's in the Bag...")).toBeVisible();
    const pilot = '/shows/breaking-bad-2008/season-1/episode-1';
    await expect.poll(() => values(storage, pilot, rdfType)).toContain(schema + 'WatchAction');
    expect(values(storage, pilot, schema + 'name')).toContain('Pilot');

    const other = await newDevice();
    await start(other);
    await expect(other.getByText("1x2 Cat's in the Bag...")).toBeVisible();
});

test('a list is saved with its movies and can be renamed on another device', async ({ page, storage, newDevice }) => {
    await start(page);
    await addTheMatrix(page);
    await page.getByRole('link', { name: 'My Lists' }).click();
    await page.getByRole('button', { name: 'New list' }).first().click();
    await page.getByLabel('Name').fill('Favorites');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.getByRole('button', { name: 'Add items' }).first().click();
    await page.getByRole('button', { name: 'Add The Matrix' }).click();
    await page.keyboard.press('Escape');
    const favorites = '/lists/favorites';
    await expect.poll(() => values(storage, favorites, schema + 'name')).toEqual(expect.arrayContaining(['Favorites', 'The Matrix']));

    const other = await newDevice();
    await start(other);
    await other.getByRole('link', { name: 'My Lists' }).click();
    await other.getByRole('link', { name: /Favorites/ }).click();
    await expect(other.getByRole('heading', { name: 'Favorites (1)' })).toBeVisible();
    await other.getByRole('button', { name: 'Open actions menu' }).first().click();
    await other.getByRole('menuitem', { name: 'Edit' }).click();
    await other.getByLabel('Name').fill('Classics');
    await other.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => values(storage, favorites, schema + 'name')).toContain('Classics');
    await synchronize(page);
    await expect(page.getByRole('heading', { name: 'Classics (1)' })).toBeVisible();
});

test('a change made offline survives a reload and is saved later', async ({ page, storage }) => {
    await start(page);
    await addTheMatrix(page);
    await expect.poll(() => values(storage, theMatrix, schema + 'name')).toContain('The Matrix');
    storage.offline = true;
    await page.getByRole('button', { name: 'Mark The Matrix as watched' }).click();
    await openMovies(page);
    await expect(movie(page, 'Watched')).toBeVisible();
    await page.reload();
    await expect(movie(page, 'Watched')).toBeVisible();
    expect(watchActions(storage)).toHaveLength(0);

    storage.offline = false;
    await storage.notify();
    await expect.poll(() => watchActions(storage)).toHaveLength(1);
});

test.describe('without a connection', () => {
    test.use({ connected: false });

    test('movies from before connecting are backed up, and disconnecting removes them from the browser only', async ({ page, storage }) => {
        await start(page);
        await addTheMatrix(page);
        expect(storage.paths()).toEqual([]);

        await openWidget(page);
        await page.locator('button.rs-choose-rs').click();
        await page.locator('input[name=rs-user-address]').fill('someone@else.test');
        await page.locator('button.rs-connect').click();
        await expect(page.locator('.rs-box-sign-in')).toContainText('not found');
        await page.locator('input[name=rs-user-address]').fill(storage.userAddress);
        await page.locator('button.rs-connect').click();
        await page.getByRole('button', { name: 'Back up now' }).click();
        await expect.poll(() => values(storage, theMatrix, schema + 'name')).toContain('The Matrix');
        await expect(movie(page, 'Pending')).toBeVisible();

        await expect(page.locator('.rs-widget')).toHaveClass(/rs-state-connected rs-closed/);
        await page.locator('#rs-main-logo-remotestorage').click();
        await page.locator('.rs-box-connected .rs-disconnect').click();
        await acknowledgeBeta(page);
        await expect(page.getByRole('heading', { name: 'Welcome to Media Kraken!' })).toBeVisible();
        expect(values(storage, theMatrix, schema + 'name')).toContain('The Matrix');
    });
});
