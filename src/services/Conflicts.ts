import { turtleToQuads } from '@noeldemartin/solid-utils';

import { StorageChange, StoredDocument, StoredResource } from '@/types/remote-storage';

import Service from '@/services/Service';
import Services from '@/services';

import SolidAuth from '@/authentication/SolidAuth';

import Errors from '@/utils/Errors';
import EventBus from '@/utils/EventBus';
import Markdown from '@/utils/Markdown';
import Time from '@/utils/Time';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const SCHEMA = 'https://schema.org/';

const CACHE_DELAY = 50;
const CACHE_ATTEMPTS = 60;

interface MovieVersion {
    resource?: StoredResource;
    title?: string;
    watched: boolean;
}

interface Conflict {
    url: string;
    mine: MovieVersion;
    theirs: MovieVersion;
}

function getEtag(document?: StoredDocument): string | null {
    return document?.resource?.etag ?? null;
}

/**
 * Follows what other devices change in the storage. When this device lost its own edit to such a change,
 * a notice says so and offers to put that edit back.
 */
export default class Conflicts extends Service {

    private conflicts: Map<string, Conflict> = new Map();
    private pendingChanges: StorageChange[] = [];
    private queue: Promise<void> = Promise.resolve();
    private snackbarId: string | null = null;

    protected async boot(): Promise<void> {
        await super.boot();

        EventBus.on('media-loaded', () => this.pendingChanges.splice(0).forEach(change => this.enqueue(change)));
        EventBus.on('logout', () => {
            this.pendingChanges = [];
            this.conflicts.clear();
            this.updateNotice();
        });

        window.ponderStorage.api.onChange(change => {
            if (change.origin !== 'conflict' && change.origin !== 'remote')
                return;

            // The worker may already have read the old version of a movie when a change arrives.
            Services.$media.loaded ? this.enqueue(change) : this.pendingChanges.push(change);
        });
    }

    private enqueue(change: StorageChange): void {
        this.queue = this.queue.then(() => this.apply(change)).catch(error => Errors.report(error));
    }

    private async apply({ origin, oldValue, newValue }: StorageChange): Promise<void> {
        const url = (newValue || oldValue || {}).url;

        if (!url || !Services.$media.isMovieDocument(url))
            return;

        const previousTitle = Services.$media.movies.find(movie => movie.getDocumentUrl() === url)?.title;

        if (getEtag(oldValue) !== getEtag(newValue))
            await this.waitUntilReplaced(url, oldValue);

        await Services.$media.refreshDocument(url);

        const theirs = await this.parseVersion(newValue && newValue.resource);
        const mine = origin === 'conflict'
            ? await this.parseVersion(oldValue && oldValue.resource)
            : this.conflicts.get(url)?.mine;

        if (!mine)
            return;

        mine.title = mine.title ?? previousTitle;

        // People can only add, watch and delete movies, so nothing was lost when the versions agree on that.
        if (!mine.resource === !theirs.resource && mine.watched === theirs.watched)
            this.conflicts.delete(url);
        else
            this.conflicts.set(url, { url, mine, theirs });

        this.updateNotice();
    }

    /** rs.js announces changes from other devices shortly before its cache holds them. */
    private async waitUntilReplaced(url: string, oldValue?: StoredDocument): Promise<void> {
        for (let attempt = 0; attempt < CACHE_ATTEMPTS; attempt++) {
            try {
                const response = await SolidAuth.fetch(url);
                const etag = response.status === 404 ? null : response.headers.get('ETag');

                if (etag !== getEtag(oldValue))
                    return;
            } catch (error) {
                // Try again, the document is being replaced.
            }

            await Time.wait(CACHE_DELAY);
        }
    }

    private async parseVersion(resource?: StoredResource): Promise<MovieVersion> {
        const quads = await turtleToQuads((resource?.triples ?? []).join('\n'));

        return {
            resource,
            title: quads.find(quad => quad.predicate.value === `${SCHEMA}name`)?.object.value,
            watched: quads.some(
                quad => quad.predicate.value === RDF_TYPE && quad.object.value === `${SCHEMA}WatchAction`,
            ),
        };
    }

    private updateNotice(): void {
        const conflicts = [...this.conflicts.values()];

        if (conflicts.length === 0) {
            this.snackbarId && Services.$ui.hideSnackbar(this.snackbarId);
            this.snackbarId = null;

            return;
        }

        const message = this.getMessage(conflicts);
        const options = {
            action: {
                text: conflicts.length === 1 ? 'Use my version' : 'Use my versions',
                handler: () => this.useMine(conflicts),
            },
            onDismiss: () => {
                this.conflicts.clear();
                this.updateNotice();
            },
        };

        if (this.snackbarId)
            Services.$ui.updateSnackbar(this.snackbarId, message, options);
        else
            this.snackbarId = Services.$ui.showSnackbar(message, options).id;
    }

    private getMessage(conflicts: Conflict[]): string {
        if (conflicts.length > 1)
            return `**${conflicts.length} movies** were also changed on another device. ` +
                'Those versions are shown now.';

        const [{ mine, theirs }] = conflicts;
        const title = `**${Markdown.escape(theirs.title ?? mine.title ?? 'A movie')}**`;

        if (!theirs.resource)
            return `${title} was deleted on another device, so it is no longer in your collection.`;

        if (!mine.resource)
            return `${title} was also changed on another device, so it is back in your collection.`;

        return `${title} was also changed on another device. That version is shown now.`;
    }

    private async useMine(conflicts: Conflict[]): Promise<void> {
        this.conflicts.clear();
        this.updateNotice();

        for (const { url, mine, theirs } of conflicts) {
            try {
                // Only replace the version that the notice is about.
                const response = await SolidAuth.fetch(url, {
                    method: mine.resource ? 'PUT' : 'DELETE',
                    headers: {
                        'Content-Type': 'text/turtle',
                        ...(theirs.resource ? { 'If-Match': theirs.resource.etag } : { 'If-None-Match': '*' }),
                    },
                    body: mine.resource?.triples?.join('\n'),
                });

                if (response.status === 412) {
                    Services.$ui.showSnackbar(
                        `**${Markdown.escape(theirs.title ?? mine.title ?? 'A movie')}** has changed again, ` +
                        'so your version was not put back.',
                        { transient: true },
                    );

                    continue;
                }

                if (!response.ok)
                    throw new Error(`Restoring ${url} failed with status ${response.status}`);

                await Services.$media.refreshDocument(url);
            } catch (error) {
                Services.$ui.showError(error);
            }
        }
    }

}
