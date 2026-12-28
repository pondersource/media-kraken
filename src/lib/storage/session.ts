import { LocalFirst } from '@aerogel/plugin-local-first';
import { Solid } from '@aerogel/plugin-solid';

import type StorageAuthenticator from './StorageAuthenticator';
import type { PonderStorage, PonderStorageUser } from './types';

/**
 * Aerogel only restores sessions while it boots or for accounts it already knows, but the widget can
 * connect at any time and without leaving the page.
 */
interface RestoresSessions {
    restoreSession(options: { force: boolean }): Promise<void>;
}

export async function resumeSession(): Promise<void> {
    await Solid.sessionRestored;

    if (Solid.isLoggedIn() || Solid.loginOngoing) {
        return;
    }

    Solid.setState({ loginOngoing: true });

    try {
        await (Solid as unknown as RestoresSessions).restoreSession({ force: true });
    } finally {
        Solid.setState({ loginOngoing: false });
    }
}

async function onStorageDisconnected(authenticator: StorageAuthenticator): Promise<void> {
    if (!Solid.isLoggedIn()) {
        return;
    }

    if (LocalFirst.dirty) {
        // Some changes only exist in this browser, so keep them until the storage is connected again.
        await authenticator.loseSession();

        return;
    }

    await Solid.logout(true);
}

/** Starts and ends sessions when the storage is connected or disconnected using the widget. */
export function watchStorage(storage: PonderStorage, authenticator: StorageAuthenticator): () => void {
    return storage.onUser((user: PonderStorageUser | null) => {
        void (user ? resumeSession() : onStorageDisconnected(authenticator));
    });
}
