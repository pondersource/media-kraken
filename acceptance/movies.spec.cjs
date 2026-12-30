const { test, expect } = require('@playwright/test');
const { Parser } = require('n3');
const { acknowledgeBeta, connectPod, open, openWidget, podRequest } = require('./app.cjs');
const browserData = require('./fixtures/v0.1-browser.json');
const storageData = require('./fixtures/v0.1-storage.json');
const schema = 'https://schema.org/';
const ldp = 'http://www.w3.org/ns/ldp#';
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
    // Version 0.1 always made a copy.
    await page.route('**/storage/app-connection.js', async route => {
        const response = await route.fetch();
        const source = await response.text();
        expect(source).toContain("nativeSolid:'unless-copied',");
        await route.fulfill({ response, body: source.replace("nativeSolid:'unless-copied',", '') });
    });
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

/** Reads the movies in a container of the Pod. */
async function storedQuads(page, container) {
    const read = async url => new Parser({ baseIRI: url }).parse((await podRequest(page, url)).body);
    const members = (await read(container)).filter(quad => quad.predicate.value === ldp + 'contains').map(quad => quad.object.value);
    return (await Promise.all(members.filter(url => !url.endsWith('/')).map(read))).flat();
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

test('movies that version 0.1 kept in the browser move to an empty Pod, as private documents, and to another browser', async ({ page, browser, request, baseURL }) => {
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
        if (response.ok() && /\/movies\/[^/]+$/.test(response.url()) && response.url().startsWith(pod) &&
            ['PUT', 'PATCH'].includes(response.request().method()) && (response.request().postData() || '').includes(schema + 'Movie')) {
            writes.add(response.url());
        }
    });
    await openWidget(page);
    await connectPod(page, 'alice');
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect.poll(() => writes.size, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
    for (const url of writes) expect([401, 403, 404]).toContain((await request.get(url)).status());

    // Other apps find them through the type index, and there is no second copy.
    await expect.poll(async () => (await podRequest(page, pod + 'settings/privateTypeIndex')).body, { timeout: 30_000 })
        .toMatch(/instanceContainer>? <[^>]*\/movies\/>/);
    expect((await podRequest(page, pod + 'movies/_rs/')).status).toBe(404);

    const fresh = await browser.newContext({ baseURL });
    try {
        const freshPage = await fresh.newPage();
        await open(freshPage);
        await acknowledgeBeta(freshPage);
        await openWidget(freshPage);
        await connectPod(freshPage, 'alice');
        await expect(freshPage.getByRole('button', { name: 'Mark Jaws as watched' })).toBeVisible({ timeout: 30_000 });
        const quads = await storedQuads(freshPage, pod + 'movies/');
        const { parseMovies } = await import('../shared-data-modules/movies/vanilla/build/src/main.js');
        const interpreted = parseMovies(expandedJsonLd(quads));
        const symbol = quads.find(quad => quad.predicate.value === schema + 'name' && quad.object.value === 'Symbol').subject;
        expect(interpreted.listings.map(listing => listing.movie.name).sort()).toEqual(['Jaws', 'Symbol']);
        expect(interpreted.watchActions.some(viewing => viewing.listingId === symbol.value)).toBeTruthy();

        // Changes reach the storage, and both survive a reload.
        await freshPage.getByRole('button', { name: 'Mark Jaws as watched' }).click();
        await expect.poll(async () => parseMovies(expandedJsonLd(await storedQuads(freshPage, pod + 'movies/'))).watchActions.length, { timeout: 30_000 }).toBe(2);
        await freshPage.goto('/movies');
        // Restoring the session can take the page to the Pod and back.
        await expect(async () => expect(await freshPage.evaluate(() => window.ponderStorage.rs.connected)).toBe(true)).toPass({ timeout: 30_000 });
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
        expect((await podRequest(page, pod + 'movies/')).body).toContain('contains');
    } finally {
        await fresh.close();
    }
});

test('someone with a copy from version 0.1 in their Pod keeps using it', async ({ browser, baseURL }) => {
    // Without its service worker, the app asks for app-connection.js where the test can replace it.
    const older = await browser.newContext({ baseURL, serviceWorkers: 'block' });
    await restoreOldStorageData(await older.newPage(), 'bob');
    await older.close();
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
        expect(await freshPage.evaluate(() => window.ponderStorage.api.nativeSolidDocuments)).toBeUndefined();
        expect((await podRequest(freshPage, 'http://localhost:4000/bob/settings/privateTypeIndex')).status).toBe(404);
    } finally {
        await fresh.close();
    }
});

test('edits movies from another app in their original documents', async ({ page, browser, request, baseURL }) => {
    const pod = 'http://localhost:4000/carol/';
    const metropolis = pod + 'films/metropolis.ttl';
    const write = async (page, url, method, type, body) => {
        const { status } = await podRequest(page, url, { method, headers: { 'Content-Type': type }, body });
        expect(status, method + ' ' + url).toBeLessThan(300);
    };

    // Another app registered a folder with a movie that this app did not write.
    await open(page);
    await acknowledgeBeta(page);
    await openWidget(page);
    await connectPod(page, 'carol');
    await expect(page.getByRole('button', { name: 'Open account' })).toBeVisible({ timeout: 30_000 });
    await write(page, metropolis, 'PUT', 'text/turtle', `
        @prefix schema: <https://schema.org/> .
        <#it> a schema:Movie ;
            schema:name "Metropolis" ;
            schema:datePublished "1927-01-10T00:00:00Z"^^<http://www.w3.org/2001/XMLSchema#dateTime> ;
            <https://other.example/shelf> "Top shelf"@en .
        <#note> <https://other.example/text> "Written by another app" .
    `);
    await write(page, pod + 'settings/myTypes.ttl', 'PUT', 'text/turtle', `
        @prefix solid: <http://www.w3.org/ns/solid/terms#> .
        <> a solid:TypeIndex, solid:UnlistedDocument .
        <#films> a solid:TypeRegistration ;
            solid:forClass <https://schema.org/Movie> ;
            solid:instanceContainer <${pod}films/> .
    `);
    await write(page, pod + 'profile/card', 'PATCH', 'application/sparql-update', `INSERT DATA {
        <${pod}profile/card#me> <http://www.w3.org/ns/solid/terms#privateTypeIndex> <${pod}settings/myTypes.ttl> .
    }`);

    const context = await browser.newContext({ baseURL });
    try {
        const app = await context.newPage();
        await open(app);
        await acknowledgeBeta(app);
        await openWidget(app);
        await connectPod(app, 'carol');
        await expect(app.getByRole('button', { name: 'Mark Metropolis as watched' })).toBeVisible({ timeout: 30_000 });
        await app.getByRole('button', { name: 'Mark Metropolis as watched' }).click();

        // The original changed, and kept what the app does not know.
        await expect.poll(async () => (await podRequest(app, metropolis)).body, { timeout: 30_000 }).toContain('WatchAction');
        const edited = (await podRequest(app, metropolis)).body;
        expect(edited).toContain('"Top shelf"@en');
        expect(edited).toContain('Written by another app');
        const { parseMovies } = await import('../shared-data-modules/movies/vanilla/build/src/main.js');
        const interpreted = parseMovies(expandedJsonLd(new Parser({ baseIRI: metropolis }).parse(edited)));
        expect(interpreted.listings.map(listing => listing.movie.name)).toEqual(['Metropolis']);
        expect(interpreted.watchActions).toHaveLength(1);
        expect([401, 403]).toContain((await request.get(metropolis)).status());

        // There is no second copy.
        expect((await podRequest(app, pod + 'movies/')).status).toBe(404);

        // A change by another app arrives.
        // The app takes a change within a second of its own for its own.
        await app.waitForTimeout(1500);
        await write(app, metropolis, 'PATCH', 'application/sparql-update', `
            DELETE DATA { <${metropolis}#it> <https://schema.org/name> "Metropolis" . };
            INSERT DATA { <${metropolis}#it> <https://schema.org/name> "Metropolis restored" . }`);
        await app.goto('/movies');
        await expect(movie(app, 'Metropolis restored (Watched)')).toBeVisible({ timeout: 30_000 });

        // Sharing a list changes who can read the list itself.
        const list = pod + 'lists/silent-films';
        await app.getByRole('link', { name: 'My Lists' }).click();
        await app.getByRole('button', { name: 'New list' }).first().click();
        await app.getByLabel('Name').fill('Silent films');
        await app.getByRole('button', { name: 'Create', exact: true }).click();
        await expect.poll(async () => (await podRequest(app, list)).status, { timeout: 30_000 }).toBe(200);
        expect([401, 403]).toContain((await request.get(list)).status());
        await app.getByRole('button', { name: 'Share', exact: true }).click();
        await app.getByRole('radio', { name: /^Unlisted/ }).click();
        await expect.poll(async () => (await request.get(list)).status(), { timeout: 30_000 }).toBe(200);
        expect([401, 403]).toContain((await request.get(metropolis)).status());
    } finally {
        await context.close();
    }
});
