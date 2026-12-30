const { test, expect } = require('@playwright/test');
const { Parser } = require('n3');
const { acknowledgeBeta, connectPod, open, openWidget } = require('./app.cjs');
const browserData = require('./fixtures/v0.1-browser.json');
const storageData = require('./fixtures/v0.1-storage.json');
const schema = 'https://schema.org/';
const rdfType = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

/** Fills the databases that version 0.1 of the app left in this browser. */
async function restoreOldBrowserData(page) {
    await page.route('**/empty-page', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
    await page.goto('/empty-page');
    await page.evaluate(async data => {
        const create = (name, stores) => new Promise((resolve, reject) => {
            const request = indexedDB.open(name, Math.max(1, Object.keys(stores).length));
            request.onupgradeneeded = () => {
                for (const [store, { keys, vals }] of Object.entries(stores)) {
                    const objectStore = request.result.createObjectStore(store);
                    keys.forEach((key, index) => objectStore.add(vals[index], key));
                }
            };
            request.onsuccess = () => { request.result.close(); resolve(); };
            request.onerror = () => reject(request.error);
        });
        await create('soukai-media-kraken', data);
        await create('media-kraken', { 'models-cache': { keys: [], vals: [] } });
        localStorage.setItem('media-kraken-offline-user', 'true');
    }, browserData);
}

/** Fills a Pod with what version 0.1 of the app stored in it, before the app can touch it. */
async function restoreOldStorageData(page, name) {
    await page.route('**/assets/index-*.js', route => route.abort());
    await open(page);
    await page.evaluate(() => { document.getElementById('splash').remove(); window.ponderStorage.open(); });
    await connectPod(page, name);
    await page.evaluate(async data => {
        const storage = window.ponderStorage;
        if (!await storage.restore()) {
            await new Promise(resolve => storage.onUser(user => user && resolve()));
            await storage.restore();
        }
        for (const [url, resource] of Object.entries(data)) await storage.api.resources.set(url, resource);
        await storage.rs.startSync();
    }, storageData);
}

async function storedQuads(page) {
    const documents = await page.evaluate(async () => {
        const { resources } = window.ponderStorage.api;
        const documents = [];
        for (const url of await resources.urls()) {
            const resource = await resources.get(url);
            if (resource.kind === 'rdf') documents.push({ url, body: resource.triples.join('\n') });
        }
        return documents;
    });
    return documents.flatMap(({ body, url }) => new Parser({ baseIRI: url }).parse(body));
}

function expandedJsonLd(quads) {
    const nodes = new Map();
    for (const quad of quads) {
        const id = quad.subject.value;
        const node = nodes.get(id) || { '@id': id };
        nodes.set(id, node);
        if (quad.predicate.value === rdfType && quad.object.termType === 'NamedNode') {
            (node['@type'] ||= []).push(quad.object.value);
            continue;
        }
        const value = quad.object.termType === 'NamedNode'
            ? { '@id': quad.object.value }
            : { '@value': quad.object.value, ...(quad.object.datatype ? { '@type': quad.object.datatype.value } : {}) };
        (node[quad.predicate.value] ||= []).push(value);
    }
    return [...nodes.values()];
}

const movie = (page, name) => page.getByRole('link', { name });

test('keeps the storage widget small until somebody logs in', async ({ page }) => {
    const widget = page.locator('.rs-widget');
    await open(page);
    await acknowledgeBeta(page);
    await expect(widget).toHaveClass(/rs-state-initial/);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(widget).toHaveClass(/rs-state-choose/);
    await page.getByRole('heading', { name: 'Welcome to Media Kraken!' }).click();
    await expect(widget).toHaveClass(/rs-state-initial/);
});

test('movies that version 0.1 kept in the browser move to a private Pod and to another browser', async ({ page, browser, request, baseURL }) => {
    const pod = 'http://localhost:4000/alice/';
    await restoreOldBrowserData(page);
    await open(page);
    await acknowledgeBeta(page);
    await page.goto('/collection');
    await expect(page).toHaveURL(url => url.pathname === '/movies');
    await expect(movie(page, 'Symbol (Watched)')).toBeVisible();
    await expect(movie(page, 'Jaws (Pending)')).toBeVisible();

    const writes = new Set();
    page.on('response', response => {
        if (response.ok() && response.url().startsWith(pod + 'movies/_rs/resources/') &&
            response.request().method() === 'PUT' && (response.request().postData() || '').includes(schema + 'Movie')) {
            writes.add(response.url());
        }
    });
    await openWidget(page);
    await connectPod(page, 'alice');
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect.poll(() => writes.size, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
    for (const url of writes) expect([401, 403, 404]).toContain((await request.get(url)).status());

    const fresh = await browser.newContext({ baseURL });
    try {
        const freshPage = await fresh.newPage();
        await open(freshPage);
        await acknowledgeBeta(freshPage);
        await openWidget(freshPage);
        await connectPod(freshPage, 'alice');
        await expect(freshPage.getByRole('button', { name: 'Mark Jaws as watched' })).toBeVisible({ timeout: 30_000 });
        const quads = await storedQuads(freshPage);
        const { parseMovies } = await import('../shared-data-modules/movies/vanilla/build/src/main.js');
        const interpreted = parseMovies(expandedJsonLd(quads));
        const symbol = quads.find(quad => quad.predicate.value === schema + 'name' && quad.object.value === 'Symbol').subject;
        expect(interpreted.listings.map(listing => listing.movie.name).sort()).toEqual(['Jaws', 'Symbol']);
        expect(interpreted.watchActions.some(viewing => viewing.listingId === symbol.value)).toBeTruthy();

        // Changes reach the storage, and both survive a reload.
        await freshPage.getByRole('button', { name: 'Mark Jaws as watched' }).click();
        await expect.poll(async () => parseMovies(expandedJsonLd(await storedQuads(freshPage))).watchActions.length, { timeout: 30_000 }).toBe(2);
        await freshPage.goto('/movies');
        await expect(movie(freshPage, 'Jaws (Watched)')).toBeVisible();
        await freshPage.reload();
        await expect(movie(freshPage, 'Jaws (Watched)')).toBeVisible();
        await expect(freshPage).toHaveURL(url => url.pathname === '/movies');

        // Disconnecting removes the data from this browser.
        const disconnect = freshPage.locator('.rs-box-connected .rs-disconnect');
        await expect(freshPage.getByRole('button', { name: 'Open account' })).toBeVisible();
        await expect.poll(() => freshPage.evaluate(() => window.ponderStorage.rs.connected)).toBe(true);
        if (!await disconnect.isVisible()) await freshPage.locator('.rs-widget-icon').click();
        await disconnect.click();
        await acknowledgeBeta(freshPage);
        await expect(freshPage.getByRole('button', { name: 'Configuration', exact: true })).toBeVisible();
        await expect(movie(freshPage, /Symbol|Jaws/)).toHaveCount(0);
    } finally {
        await fresh.close();
    }
});

test('movies that version 0.1 stored in a Pod open', async ({ browser, page, baseURL }) => {
    await restoreOldStorageData(page, 'bob');
    const fresh = await browser.newContext({ baseURL });
    try {
        const freshPage = await fresh.newPage();
        await open(freshPage);
        await acknowledgeBeta(freshPage);
        await openWidget(freshPage);
        await connectPod(freshPage, 'bob');
        await expect(freshPage.getByRole('button', { name: 'Open account' })).toBeVisible({ timeout: 30_000 });
        await freshPage.goto('/movies');
        await expect(movie(freshPage, 'Symbol (Watched)')).toBeVisible({ timeout: 30_000 });
        await expect(movie(freshPage, 'Jaws (Pending)')).toBeVisible();
    } finally {
        await fresh.close();
    }
});
