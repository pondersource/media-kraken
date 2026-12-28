import { SolidUserProfile } from '@noeldemartin/solid-utils';

/** How the movies data module stores a document of the Pod that it presents. */
export interface StoredResource {
    kind: 'container' | 'rdf' | 'file';
    etag: string;
    triples?: string[];
}

export interface StorageChange {
    origin: 'window' | 'local' | 'remote' | 'conflict';
    oldValue?: { url: string; resource: StoredResource };
    newValue?: { url: string; resource: StoredResource };
}

declare global {
    interface Window {
        ponderStorage: {
            api: {
                onChange(callback: (change: StorageChange) => void): () => void;
            };
            fetch: typeof fetch;
            open(): void;
            disconnect(): void;
            restore(): Promise<SolidUserProfile | null>;
            onUser(callback: (user: SolidUserProfile | null) => void): () => void;
        };
    }
}
