const { readFileSync } = require('node:fs');
const { test, expect } = require('@playwright/test');

function run(source) {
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
        query: async ({property, value}) => [...rows].filter(([, row]) => row[property] === value).map(([key]) => key),
        getResource: async subject => resource(subject),
        getMany: async subjects => subjects.map(resource),
        newResource: async ({parent, isA, propVals}) => {
            rows.set(table + '/' + ++next, {...propVals, [core + 'parent']: parent, [core + 'isA']: isA});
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
    const source = readFileSync('../atomic/media-kraken-0.1.2.js', 'utf8');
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

    // Rows typed in the table show, and a damaged one does not hide the rest.
    const core = 'https://atomicdata.dev/properties/';
    const table = 'https://example.test/movies';
    const row = values => ({...values, [core + 'parent']: table, [core + 'isA']: [table + '/movie']});
    await open([
        ...rows,
        ['typed', row({[core + 'name']: 'Typed in the table'})],
        ['damaged', row({[core + 'name']: 'Damaged', [core + 'description']: 'media-kraken-movie/v1:{oops'})],
        ['empty', row({})],
    ]);
    await expect(frame.getByRole('heading', {level: 3})).toHaveText(['Damaged', 'Typed in the table', 'Metropolis (1927)']);
    const damaged = frame.getByRole('listitem').filter({hasText: 'The saved data of this movie cannot be read.'});
    await expect(damaged.getByRole('button')).toHaveText(['Remove']);
    page.once('dialog', dialog => dialog.accept());
    await damaged.getByRole('button').click();
    await expect(damaged).toHaveCount(0);
    const typed = frame.getByRole('listitem').filter({hasText: 'Typed in the table'});
    await typed.getByRole('button', {name: 'Mark watched'}).click();
    await expect(typed.getByText('Watched')).toBeVisible();
    expect(errors).toEqual([]);
});
