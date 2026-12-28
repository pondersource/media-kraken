import Aerogel from '@aerogel/vite';
import { fmt, lint } from '@noeldemartin/vite-plus-config';
import Workspace from 'vite-plugin-multi-root-workspace';
import { defineConfig } from 'vite-plus';
import type { Plugin } from 'vite-plus';

// Don't reuse the names restore-route.js and start.js. The service worker of version 0.1 cached those for
// good, so a browser that still has it would combine its old copies with the new app.
const STORAGE_SCRIPTS = ['app-route', 'rs', 'atomic-sdk-loader', 'widget', 'modules', 'app-connection'];

/**
 * Loads the storage widget before the app. The upstream end-to-end tests run in testing mode without
 * it, so that they keep covering the app's own Solid login.
 */
function storageWidget(): Plugin {
    let enabled = true;

    return {
        name: 'media-kraken:storage-widget',
        configResolved(config) {
            enabled = config.mode !== 'testing';
        },
        transformIndexHtml: () =>
            enabled
                ? [
                      { tag: 'div', attrs: { id: 'storage-widget' }, injectTo: 'body-prepend' },
                      ...STORAGE_SCRIPTS.map((name) => ({
                          tag: 'script',
                          attrs: { src: `/storage/${name}.js` },
                          injectTo: 'body-prepend' as const,
                      })),
                  ]
                : [],
    };
}

export default defineConfig({
    plugins: [
        Aerogel({
            baseUrl: 'https://media-kraken.pondersource.com',
            name: 'Media Kraken',
            description: 'Track your movies and shows, never miss a beat!',
            banner: { background: '#fed7d7' },
        }),
        storageWidget(),
        Workspace(),
    ],
    optimizeDeps: { include: ['papaparse'] },
    fmt: {
        ...fmt,
        ignorePatterns: [...(fmt.ignorePatterns ?? []), 'acceptance', 'atomic', 'src/assets/public/storage'],
    },
    lint: {
        extends: [lint],
        ignorePatterns: [...(lint.ignorePatterns ?? []), 'acceptance', 'atomic', 'src/assets/public/storage'],
    },
});
