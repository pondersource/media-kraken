const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test, expect } = require('@playwright/test');
const { acknowledgeBeta, open } = require('./app.cjs');

test('published origin serves assets, old addresses and a root service worker', async ({ page, request, baseURL }) => {
    test.skip(!process.env.ACCEPTANCE_URL, 'Requires the published Pages origin');
    const origin = new URL(baseURL).origin;
    const bundles = join(__dirname, '../atomic');
    for (const name of readdirSync(bundles)) {
        const bundle = await request.get('/atomic/' + name);
        expect(bundle.ok()).toBeTruthy();
        expect(await bundle.body()).toEqual(readFileSync(join(bundles, name)));
    }
    await open(page, '/login');
    await acknowledgeBeta(page);
    await expect(page.getByRole('heading', { name: 'Welcome to Media Kraken!' })).toBeVisible();
    await expect(page).toHaveURL(origin + '/');
    const assets = await page.locator('script[src], link[rel=stylesheet]').evaluateAll(nodes => nodes.map(n => n.src || n.href));
    expect(assets.length).toBeGreaterThan(0);
    for (const asset of assets) {
        expect(new URL(asset).origin).toBe(origin);
        expect((await request.get(asset)).ok()).toBeTruthy();
    }
    const worker = await page.evaluate(() => navigator.serviceWorker.ready.then(r => ({ scope: r.scope, script: r.active.scriptURL })));
    expect(worker.scope).toBe(origin + '/');
    expect(worker.script).toBe(origin + '/sw.js');
    // Removes the service worker of version 0.1 from browsers that still have it.
    expect((await request.get('/service-worker.js')).ok()).toBeTruthy();
    const manifest = await request.get('/manifest.webmanifest');
    expect(manifest.ok()).toBeTruthy();
    expect(new URL((await manifest.json()).start_url, baseURL).origin).toBe(origin);
});
