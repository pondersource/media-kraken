const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test, expect } = require('@playwright/test');

function run(source, exact = false) {
    const core = 'https://atomicdata.dev/properties/';
    const table = 'https://example.test/movies';
    const rowClass = table + '/movie';
    const rows = new Map();
    let next = 0;
    function resource(subject) {
        const values = {...rows.get(subject)};
        return {
            subject,
            get: property => values[property],
            set: (property, value) => { values[property] = value; },
            save: async () => { rows.set(subject, values); },
            destroy: async () => { rows.delete(subject); },
        };
    }
    const store = {
        getData: async () => ({table, rowClass}),
        query: async ({property, value, page = 0, pageSize = 100}) => [...rows]
            .filter(([, row]) => row[property] === value).map(([key]) => key)
            .slice(page * pageSize, (page + 1) * pageSize),
        getResource: async subject => resource(subject),
        getMany: async subjects => subjects.map(resource),
        newResource: async ({parent, isA, propVals}) => {
            const subject = table + '/' + ++next;
            rows.set(subject, {...propVals, [core + 'parent']: parent, [core + 'isA']: isA});
            return resource(subject);
        },
    };

    if (exact) store.ui = {
        openExternal: async url => {
            window.parent.postMessage({ type: 'external', url }, '*');
            return true;
        },
        download: async (blob, name) => {
            window.parent.postMessage({ type: 'download', name, data: await blob.text() }, '*');
        },
        lookupMovieDatabase: async path => {
            const movie = { id: 11, title: 'Star Wars', release_date: '1977-05-25', imdb_id: 'tt0076759' };
            return path === 'search/movie' ? { results: [movie] } : movie;
        },
    };

    window.addEventListener('message', async ({data}) => {
        if (data === 'snapshot') {
            window.parent.postMessage([...rows], '*');
        } else if (Array.isArray(data)) {
            for (const [key, value] of data) rows.set(key, value);
            next = rows.size;
            const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
            const {view} = await import(url);
            URL.revokeObjectURL(url);
            await view({root: document.getElementById('root'), store});
        }
    });
}

test('Media Kraken persists watch status in Atomic’s sandbox', async ({ page }) => {
    const source = readFileSync(join(__dirname, '../atomic/media-kraken-0.1.0.js'), 'utf8');
    const payload = JSON.stringify(source).replace(/</g, '\\u003c');
    const document = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-demo' blob:; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'">
<div id="root"></div><script type="module" nonce="demo">(${run})(${payload})</script>`;
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<iframe id="app" width="1000" height="640" sandbox="allow-scripts allow-modals"></iframe>');
    const iframe = page.locator('#app');
    const frame = page.frameLocator('#app');

    async function open(rows) {
        await iframe.evaluate((element, {document, rows}) => new Promise(resolve => {
            element.addEventListener('load', () => {
                element.contentWindow.postMessage(rows, '*');
                resolve();
            }, {once: true});
            element.srcdoc = document;
        }), {document, rows});
        await expect(frame.getByRole('heading', {name: 'Media Kraken'})).toBeVisible();
    }

    await open([]);
    await frame.getByLabel('Title', {exact: true}).fill('Metropolis');
    await frame.getByLabel('Release year (optional)').fill('1927');
    await frame.getByRole('button', {name: 'Add to Watch later'}).click();
    await expect(frame.getByRole('heading', {name: 'Metropolis (1927)'})).toBeVisible();
    await frame.getByRole('button', {name: 'Mark watched'}).click();
    await expect(frame.getByRole('button', {name: 'Move to Watch later'})).toBeVisible();
    const rows = await iframe.evaluate(element => new Promise(resolve => {
        window.addEventListener('message', event => resolve(event.data), {once: true});
        element.contentWindow.postMessage('snapshot', '*');
    }));
    expect(rows).toHaveLength(1);
    await open(rows);
    await expect(frame.getByRole('button', {name: 'Move to Watch later'})).toBeVisible();
    await frame.getByRole('button', {name: 'Move to Watch later'}).click();
    await expect(frame.getByRole('button', {name: 'Mark watched'})).toBeVisible();
    expect(errors).toEqual([]);
});

test('original Vue app opens inside Atomic and retains existing movies and watch status', async ({ page, request }) => {
    const source = process.env.ACCEPTANCE_URL
        ? await (await request.get('/atomic/media-kraken-0.2.0.js')).text()
        : readFileSync(join(__dirname, '../atomic/media-kraken-0.2.0.js'), 'utf8');
    const payload = JSON.stringify(source).replace(/</g, '\\u003c');
    const srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-demo' blob:; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src 'none'; base-uri 'none'">
<div id="root"></div><script type="module" nonce="demo">(${run})(${payload}, true)</script>`;
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<iframe id="app" width="1000" height="640" sandbox="allow-scripts allow-modals"></iframe>');
    const iframe = page.locator('#app');
    const frame = page.frameLocator('#app');
    const core = 'https://atomicdata.dev/properties/';
    const table = 'https://example.test/movies';
    const legacy = [[`${table}/legacy`, {
        [core + 'parent']: table,
        [core + 'isA']: [table + '/movie'],
        [core + 'name']: 'Metropolis',
        [core + 'description']: 'media-kraken-movie/v1:{"year":1927,"watchedAt":null}',
    }]];

    async function open(rows) {
        await iframe.evaluate((element, args) => new Promise(resolve => {
            element.addEventListener('load', () => {
                element.contentWindow.postMessage(args.rows, '*');
                resolve();
            }, { once: true });
            element.srcdoc = args.srcdoc;
        }), { srcdoc, rows });
        await expect(frame.getByRole('link', { name: 'My Collection' })).toBeVisible();
        await expect(frame.getByRole('button', { name: 'Connect storage' })).toHaveCount(0);
    }

    await open(legacy);
    await expect(frame.getByRole('heading', { name: 'Watch next:' })).toBeVisible();
    await frame.getByRole('link', { name: 'Metropolis (Watch later)' }).click();
    await expect(frame.getByRole('heading', { name: 'Metropolis (1927)' })).toBeVisible();
    await frame.getByRole('button', { name: 'Open actions menu' }).click();
    await frame.getByText('Watch', { exact: true }).click();
    await expect(frame.getByText('watched', { exact: true })).toBeVisible();

    await frame.getByRole('search').getByRole('button').first().click();
    await frame.getByRole('textbox', { name: 'Search box' }).fill('star wars');
    await frame.getByRole('region', { name: 'Search results' }).getByRole('button', { name: /Star Wars/ }).click();
    await expect(frame.getByRole('heading', { name: 'Star Wars (1977)' })).toBeVisible();
    await frame.getByRole('button', { name: 'watch later' }).last().click();
    await expect(frame.getByText(/Star Wars.*has been added to your collection/)).toBeVisible();

    const rows = await iframe.evaluate(element => new Promise(resolve => {
        window.addEventListener('message', event => resolve(event.data), { once: true });
        element.contentWindow.postMessage('snapshot', '*');
    }));
    expect(rows).toHaveLength(2);
    expect(rows[0][0]).toBe(legacy[0][0]);
    expect(JSON.parse(rows[0][1][core + 'description'].split('v1:')[1]).watchedAt).toBeTruthy();
    await open(rows);
    await frame.getByRole('link', { name: 'My Collection' }).click();
    await expect(frame.getByRole('link', { name: 'Metropolis (Watched)' })).toBeVisible();
    await expect(frame.getByRole('link', { name: 'Star Wars (Watch later)' })).toBeVisible();
    expect(errors).toEqual([]);
});
