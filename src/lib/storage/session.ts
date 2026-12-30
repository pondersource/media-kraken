import { LocalFirst } from '@aerogel/plugin-local-first';
import { Solid } from '@aerogel/plugin-solid';
import { debounce } from '@noeldemartin/utils';

import type StorageAuthenticator from './StorageAuthenticator';
import type { PonderStorage, PonderStorageChange, PonderStorageUser } from './types';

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

/** Other devices often change several documents at once. */
const CHANGES_DELAY = 500;

/**
 * Reads what other devices changed. When a change replaced an edit of this device in the storage, this also
 * puts the edit back, because the app keeps the history of its own edits and combines both.
 */
export function watchChanges(storage: PonderStorage): () => void {
    const synchronize = debounce(() => {
        if (LocalFirst.syncing) {
            // The synchronization in progress may have read the document before it changed.
            synchronize();

            return;
        }

        if (!LocalFirst.autoPush || LocalFirst.syncPaused || LocalFirst.setupOngoing) {
            return;
        }

        void LocalFirst.sync();
    }, CHANGES_DELAY);

    // A Pod may already be open here, so listen to the module: it stays the same when another storage is connected.
    const { onChange } = storage.api.adapter ?? storage.api;

    return (
        onChange?.(({ origin }: PonderStorageChange) => {
            (origin === 'remote' || origin === 'conflict') && synchronize();
        }) ?? (() => undefined)
    );
}

/** Starts and ends sessions when the storage is connected or disconnected using the widget. */
export function watchStorage(storage: PonderStorage, authenticator: StorageAuthenticator): () => void {
    return storage.onUser((user: PonderStorageUser | null) => {
        void (user ? resumeSession() : onStorageDisconnected(authenticator));
    });
}
