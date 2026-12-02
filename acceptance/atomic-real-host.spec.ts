import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { before, createFromCatalog, waitForSynced } from './test-utils';

// The shared workflow provisions the real server and browser.
// Seed legacy movie data through the real app RPC, not a mock store.
test('Media Kraken preserves distinct watch states on a real Atomic drive', async ({ page }) => {
  test.setTimeout(240_000);
  await before({ page });
  await createFromCatalog(page, 'App');
  const frame = page.frameLocator('iframe[title="App"]');
  await expect(frame.getByRole('button', { name: 'Add an item' })).toBeVisible({ timeout: 60_000 });
  const bundlePath = process.env.APP_BUNDLE;
  if (!bundlePath) throw new Error('APP_BUNDLE is required');
  const bundle = readFileSync(bundlePath, 'utf8');

  // Follow the upstream apps.spec.ts source replacement mechanism.
  async function setSource(source: string) {
    await page.evaluate(async (next) => {
      const store = window.store;
      const subject = new URL(location.href).searchParams.get('subject');
      if (!subject) throw new Error('Missing app subject');
      const app = await store.getResource(subject);
      for (const value of Object.values(app.getPropVals())) {
        if (typeof value !== 'string' || !value.includes(':')) continue;
        const child = await store.getResource(value).catch(() => undefined);
        if (!child) continue;
        const property = Object.entries(child.getPropVals()).find(
          ([, v]) => typeof v === 'string' && v.includes('export async function view'),
        )?.[0];
        if (!property) continue;
        await child.set(property, next);
        await child.save();
        return;
      }
      throw new Error('Missing app entry point');
    }, source);
    await waitForSynced(page);
    await page.reload();
  }

  await setSource(`export async function view({root, store}) {
    const core = 'https://atomicdata.dev/properties/';
    const {table, rowClass} = await store.getData();
    const button = document.createElement('button');
    button.textContent = 'Seed movies';
    root.append(button);
    button.onclick = async () => {
      for (const [title, data] of [
        ['Metropolis', {year:1927, watchedAt:null}],
        ['Arrival', {year:2016, watchedAt:'2020-01-01T00:00:00.000Z'}]
      ]) {
        await store.newResource({parent:table,isA:[rowClass],propVals:{
          [core+'name']:title,[core+'description']:'media-kraken-movie/v1:'+JSON.stringify(data)
        }});
      }
      button.textContent = 'Movies seeded';
    };
  }`);
  await frame.getByRole('button', { name: 'Seed movies' }).click();
  await expect(frame.getByRole('button', { name: 'Movies seeded' })).toBeVisible({ timeout: 30_000 });
  await waitForSynced(page);
  await setSource('/* export async function view */\n' + bundle);
  await expect(frame.getByRole('link', { name: 'My Collection' })).toBeVisible({ timeout: 90_000 });
  await expect(frame.getByRole('button', { name: 'Connect storage' })).toHaveCount(0);
  await frame.getByRole('link', { name: 'My Collection' }).click();
  await expect(frame.getByRole('link', { name: 'Arrival (Watched)' })).toBeVisible();
  await frame.getByRole('link', { name: 'Metropolis (Watch later)' }).click();
  await frame.getByRole('button', { name: 'Open actions menu' }).click();
  await frame.getByText('Watch', { exact: true }).click();
  await expect(frame.getByText('watched', { exact: true })).toBeVisible();
  await waitForSynced(page);
  await page.reload();
  await expect(frame.getByRole('link', { name: 'My Collection' })).toBeVisible({ timeout: 90_000 });
  await frame.getByRole('link', { name: 'My Collection' }).click();
  await expect(frame.getByRole('link', { name: 'Metropolis (Watched)' })).toBeVisible();
  await expect(frame.getByRole('link', { name: 'Arrival (Watched)' })).toBeVisible();
});
