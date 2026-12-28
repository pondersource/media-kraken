const { expect } = require('@playwright/test');

const origin = () => new URL(process.env.ACCEPTANCE_URL || 'http://localhost:8080').origin;

/** Opens a page of the app, without the network requests that need a TMDB key. */
async function open(page, path = '/') {
    await page.context().route('https://api.themoviedb.org/**', route => route.fulfill({ json: { genres: [], results: [] } }));
    await page.context().route('https://image.tmdb.org/**', route => route.abort());
    if (process.env.ACCEPTANCE_URL) {
        // Allow this public test origin to reach the disposable localhost Pod.
        await page.context().grantPermissions(['local-network-access'], { origin: origin() });
    }
    await page.goto(path);
}

async function acknowledgeBeta(page) {
    await page.getByRole('button', { name: 'I understand' }).click();
}

/** Logs in to one of the Pods from pod-server.cjs, with the storage widget already open. */
async function connectPod(page, name) {
    await page.locator('.rs-choose-solid').click();
    await page.locator('[name=rs-provider-address]').fill('http://localhost:4000');
    await page.locator('.rs-solid-connect').click();
    await page.locator('#email').fill(name + '@example.com');
    await page.locator('#password').fill('storage-test-password');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.getByRole('button', { name: /consent|authorize/i }).click();
    await expect(page).toHaveURL(url => url.origin === origin());
}

async function openWidget(page) {
    await page.getByRole('button', { name: 'Configuration', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Connect account' }).click();
}

/** Calls the Pod with the account's own session, outside the app, as another app would. */
function podRequest(page, url, options) {
    return page.evaluate(async ([url, options]) => {
        const response = await window.ponderStorage.rs.solid.getSession().fetch(url, { cache: 'no-store', ...options });

        return { status: response.status, body: await response.text() };
    }, [url, options]);
}

module.exports = { acknowledgeBeta, connectPod, open, openWidget, podRequest };
