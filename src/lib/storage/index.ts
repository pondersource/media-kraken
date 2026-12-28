import { Events } from '@aerogel/core';
import type { Plugin } from '@aerogel/core';

import { importBrowserStorage } from './browser-storage';
import { watchStorage } from './session';
import StorageAuthenticator from './StorageAuthenticator';

export const storageAuthenticator = window.ponderStorage ? new StorageAuthenticator(window.ponderStorage) : null;

export default function storage(): Plugin {
    return {
        async install() {
            if (!window.ponderStorage || !storageAuthenticator) {
                return;
            }

            watchStorage(window.ponderStorage, storageAuthenticator);
            Events.once('application-mounted', () => importBrowserStorage());
        },
    };
}

declare module '@aerogel/plugin-solid' {
    interface Authenticators {
        storage: StorageAuthenticator;
    }
}
