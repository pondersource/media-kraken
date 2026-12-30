import type { Fetch } from '@noeldemartin/solid-utils';

export interface PonderStorageUser {
    webId: string;
    name: string;
}

export interface PonderStorageChange {
    /** Another device made the change when this is `remote`, or `conflict` when it replaced an edit of this one. */
    origin: 'window' | 'local' | 'remote' | 'conflict';
}

type PonderStorageOnChange = (listener: (change: PonderStorageChange) => unknown) => () => void;

/**
 * The connection that `storage/app-connection.js` creates before the app starts. The scripts it uses are built
 * in the data-modules and remotestorage.js repositories, see `SOURCES.txt` in the same folder.
 */
export interface PonderStorage {
    rs: { connected: boolean; backend?: string };
    api: {
        /** Everything the connection can write is under this URL. */
        root: string;
        webId: string;
        /** Whether these are the original documents of a Solid Pod, instead of the module's own copy. */
        nativeSolidDocuments?: boolean;
        /** Missing for original documents, which rs.js doesn't store. */
        onChange?: PonderStorageOnChange;
        /** The module itself, when these are original documents. */
        adapter?: { onChange: PonderStorageOnChange };
    };
    ready: Promise<void>;
    fetch: Fetch;
    open(): void;
    disconnect(): void;
    restore(): Promise<PonderStorageUser | null>;
    onUser(listener: (user: PonderStorageUser | null) => unknown): () => void;
}

declare global {
    interface Window {
        /** Missing in unit tests, Storybook and the upstream end-to-end tests. */
        ponderStorage?: PonderStorage;
    }
}
