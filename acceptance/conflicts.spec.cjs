// These tests replace rs.js with the stand-in from rs-stub/, so they need no storage server.
const { join } = require('node:path');
const { test: base, expect } = require('@playwright/test');
const { fixtures } = require('./rs-stub/playwright.cjs');

const test = base.extend(fixtures);
test.use({ rsScript: '**/storage/rs.js', serviceWorkers: 'block' });

const jaws = '/movies/jaws-1975';
const symbol = '/movies/symbol-2009';
const dismiss = page => page.getByRole('button', { name: 'Dismiss' });
const useMine = page => page.getByRole('button', { name: 'Use my version', exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });

/** The path and contents of a stored movie, by its address inside the Pod that the data module presents. */
function document(storage, pathname) {
    const path = storage.paths('/movies/_rs/resources/').find(path => new URL(storage.json(path).url).pathname === pathname);
    return path && { path, ...storage.json(path) };
}

const triples = (storage, pathname) => (document(storage, pathname)?.resource.triples || []).join('\n');

/** Changes a movie as another device does, without telling this one yet. */
function changeElsewhere(storage, pathname, change) {
    const { path, url, resource } = document(storage, pathname);
    const body = { url, resource: { ...resource, etag: `"${pathname}-elsewhere"`, triples: change(resource.triples) } };
    storage.set(path, { type: 'application/json; charset=UTF-8', text: JSON.stringify(body) });
}

const rename = name => triples => triples.map(triple => triple.includes('schema.org/name>') ? triple.replace(/".*"/, JSON.stringify(name)) : triple);

/** Waits until this device has stored its edit of a movie. The page already shows an edit before that. */
async function storedHere(page, storage, pathname, isEdited) {
    const { path } = document(storage, pathname);
    await expect.poll(async () => {
        const copy = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), `rs-stub:file:${path}`);
        return isEdited(copy && copy.text);
    }).toBe(true);
}

const watched = text => !!text && text.includes('WatchAction');
const deleted = text => text === null;

async function reconnect(storage) {
    storage.offline = false;
    await storage.notify();
}

async function markWatched(page, title) {
    await page.getByRole('button', { name: `Mark ${title} as watched` }).click();
    await expect(link(page, `${title} (Watched)`)).toBeVisible();
}

async function confirmDeletion(page) {
    await page.getByRole('button', { name: 'Open actions menu' }).click();
    await page.getByText('Delete', { exact: true }).click();
    await page.getByRole('button', { name: 'OK', exact: true }).click();
}

test.beforeEach(async ({ page, storage }) => {
    await page.context().route(url => !['localhost', 'storage.test'].includes(url.hostname), route => route.abort());
    await page.goto('/');
    await page.getByText("Yes, I have some movies I'd like to import", { exact: true }).click();
    await page.getByRole('button', { name: 'Import from JSON-LD', exact: true }).click();
    await page.locator('#file-picker').setInputFiles(join(__dirname, '../cypress/fixtures/collection.json'));
    await page.getByText('OK', { exact: true }).click();
    await page.getByText('My Collection', { exact: true }).click();
    await expect(link(page, 'Jaws (Watch later)')).toBeVisible();
    await expect.poll(() => triples(storage, jaws)).toContain('"Jaws"');
});

test('a lost edit is replaced on the screen and can be put back', async ({ page, storage }) => {
    storage.offline = true;
    await markWatched(page, 'Jaws');
    await storedHere(page, storage, jaws, watched);
    changeElsewhere(storage, jaws, rename('Jaws *restored*'));
    await reconnect(storage);

    await expect(link(page, 'Jaws *restored* (Watch later)')).toBeVisible();
    await expect(page.getByText('Jaws *restored* was also changed on another device. That version is shown now.')).toBeVisible();
    await link(page, 'Jaws *restored* (Watch later)').click();
    await expect(page.getByRole('heading', { name: 'Jaws *restored*' })).toBeVisible();
    expect(triples(storage, jaws)).not.toContain('WatchAction');

    // The movie page that is open follows as well. On a phone, the storage widget must not cover the notice.
    const size = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await useMine(page).click();
    await page.setViewportSize(size);
    await expect(page.getByRole('heading', { name: 'Jaws (1975)' })).toBeVisible();
    await expect(useMine(page)).toHaveCount(0);
    await expect.poll(() => triples(storage, jaws)).toContain('WatchAction');
    expect(triples(storage, jaws)).toContain('"Jaws"');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Jaws (1975)' })).toBeVisible();
    await page.getByText('My Collection', { exact: true }).click();
    await expect(link(page, 'Jaws (Watched)')).toBeVisible();
});

test('an edit after a conflict builds on the version from the other device', async ({ page, storage }) => {
    storage.offline = true;
    await markWatched(page, 'Jaws');
    await storedHere(page, storage, jaws, watched);
    changeElsewhere(storage, jaws, rename('Jaws restored'));
    await reconnect(storage);
    await markWatched(page, 'Jaws restored');
    await expect.poll(() => triples(storage, jaws)).toContain('WatchAction');
    expect(triples(storage, jaws)).toContain('"Jaws restored"');

    await useMine(page).click();
    await expect(page.getByText('Jaws restored has changed again, so your version was not put back.')).toBeVisible();
    expect(triples(storage, jaws)).toContain('"Jaws restored"');
});

test('a movie that was deleted elsewhere disappears and can be put back', async ({ page, storage }) => {
    storage.offline = true;
    await markWatched(page, 'Jaws');
    await storedHere(page, storage, jaws, watched);
    storage.set(document(storage, jaws).path, null);
    await reconnect(storage);
    await expect(page.getByText('Jaws was deleted on another device, so it is no longer in your collection.')).toBeVisible();
    await expect(link(page, 'Jaws (Watched)')).toHaveCount(0);
    await expect(link(page, 'Symbol (Watched)')).toBeVisible();
    expect(document(storage, jaws)).toBeUndefined();

    await useMine(page).click();
    await expect(link(page, 'Jaws (Watched)')).toBeVisible();
    await expect.poll(() => triples(storage, jaws)).toContain('WatchAction');
});

test('a movie that was deleted here and changed elsewhere comes back and can be deleted again', async ({ page, storage }) => {
    storage.offline = true;
    await link(page, 'Jaws (Watch later)').click();
    await confirmDeletion(page);
    await expect(link(page, 'Jaws (Watch later)')).toHaveCount(0);
    await storedHere(page, storage, jaws, deleted);
    changeElsewhere(storage, jaws, rename('Jaws restored'));
    await reconnect(storage);
    await expect(link(page, 'Jaws restored (Watch later)')).toBeVisible();
    await expect(page.getByText('Jaws restored was also changed on another device, so it is back in your collection.')).toBeVisible();

    await useMine(page).click();
    await expect(link(page, 'Jaws restored (Watch later)')).toHaveCount(0);
    await expect.poll(() => document(storage, jaws)).toBeUndefined();
});

test('several lost edits share one notice, which can be dismissed', async ({ page, storage }) => {
    storage.offline = true;
    await markWatched(page, 'Jaws');
    await storedHere(page, storage, jaws, watched);
    await link(page, 'Symbol (Watched)').click();
    await confirmDeletion(page);
    await storedHere(page, storage, symbol, deleted);
    changeElsewhere(storage, jaws, rename('Jaws restored'));
    changeElsewhere(storage, symbol, rename('Symbol restored'));
    await reconnect(storage);
    await expect(page.getByText('2 movies were also changed on another device. Those versions are shown now.')).toBeVisible();
    await dismiss(page).click();
    await expect(dismiss(page)).toHaveCount(0);
    await expect(link(page, 'Jaws restored (Watch later)')).toBeVisible();
    await expect(link(page, 'Symbol restored (Watched)')).toBeVisible();
});

test('other changes from another device show without a notice', async ({ page, storage }) => {
    changeElsewhere(storage, symbol, rename('Symbol restored'));
    await storage.notify();
    await expect(link(page, 'Symbol restored (Watched)')).toBeVisible();

    // Both devices marked it as watched, so no edit was lost.
    storage.offline = true;
    await markWatched(page, 'Jaws');
    await storedHere(page, storage, jaws, watched);
    changeElsewhere(storage, jaws, triples => rename('Jaws restored')([
        ...triples,
        `<${document(storage, jaws).url}#elsewhere> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://schema.org/WatchAction> .`,
        `<${document(storage, jaws).url}#elsewhere> <https://schema.org/object> <${document(storage, jaws).url}#it> .`,
    ]));
    await reconnect(storage);
    await expect(link(page, 'Jaws restored (Watched)')).toBeVisible();
    await expect(dismiss(page)).toHaveCount(0);
});

test('a version that arrives while this device saves is kept, together with the edit', async ({ page, storage }) => {
    const { path } = document(storage, jaws);
    await page.evaluate(path => {
        const storage = globalThis.__rsStub;
        const put = storage.put;
        storage.put = async function(target, ...rest) {
            if (target === path && !globalThis.saveStarted) {
                globalThis.saveStarted = true;
                await new Promise(resolve => globalThis.continueSave = resolve);
            }

            return put.call(this, target, ...rest);
        };
    }, path);

    await markWatched(page, 'Jaws');
    await page.waitForFunction(() => globalThis.continueSave);
    changeElsewhere(storage, jaws, rename('Jaws restored'));
    await storage.notify();
    await storedHere(page, storage, jaws, text => text.includes('Jaws restored'));
    await page.evaluate(() => globalThis.continueSave());

    await expect(link(page, 'Jaws restored (Watched)')).toBeVisible();
    await expect.poll(() => triples(storage, jaws)).toContain('WatchAction');
    expect(triples(storage, jaws)).toContain('"Jaws restored"');
    await expect(dismiss(page)).toHaveCount(0);

    await page.reload();
    await expect(link(page, 'Jaws restored (Watched)')).toBeVisible();
});

test('an edit shows when another version arrives just before it is saved', async ({ page, storage }) => {
    await page.evaluate(() => {
        const api = globalThis.ponderStorage.api;
        const fetch = api.fetch;
        api.fetch = async function(input, init) {
            if (init && init.method === 'PATCH' && !globalThis.saveStarted) {
                globalThis.saveStarted = true;
                await new Promise(resolve => globalThis.continueSave = resolve);
            }

            return fetch.call(this, input, init);
        };
    });

    await markWatched(page, 'Jaws');
    await page.waitForFunction(() => globalThis.continueSave);
    changeElsewhere(storage, jaws, rename('Jaws restored'));
    await storage.notify();
    await expect(link(page, 'Jaws restored (Watch later)')).toBeVisible();
    await page.evaluate(() => globalThis.continueSave());await page.waitForTimeout(1500);console.log('C',JSON.stringify(await page.evaluate(()=>globalThis.LG)), triples(storage,jaws).includes('WatchAction'));

    await expect(link(page, 'Jaws restored (Watched)')).toBeVisible();
    await expect.poll(() => triples(storage, jaws)).toContain('WatchAction');
    expect(triples(storage, jaws)).toContain('"Jaws restored"');
});
