// Version 0.1 of the app registered this file as its service worker, and version 0.2 uses sw.js. Browsers
// that still have the old one would keep opening the old app from its cache, so this one removes itself.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const cacheNames = await caches.keys();

            await Promise.all(cacheNames.map((name) => caches.delete(name)));
            await self.registration.unregister();

            const windows = await self.clients.matchAll({ type: 'window' });

            await Promise.all(windows.map((window) => window.navigate(window.url).catch(() => null)));
        })(),
    );
});
