import { AuthenticationCancelledError, Authenticator, Solid } from '@aerogel/plugin-solid';
import type { AuthenticatedIdentity, AuthenticatorCapabilities } from '@aerogel/plugin-solid';
import type { Fetch } from '@noeldemartin/solid-utils';
import { after, urlClean } from '@noeldemartin/utils';

import { openStorageWidget } from './connect';
import { resumeSession } from './session';
import type { PonderStorage, PonderStorageUser } from './types';

const PERSONAL_PROFILE = 'http://xmlns.com/foaf/0.1/PersonalProfileDocument';

/** The movies data module uses addresses under this domain for its own copies. */
const COPY_DOMAIN = '.storage.pondersource.invalid';

/**
 * How long to wait for a connection that the storage library is still restoring, for example while
 * a Solid session is being renewed.
 */
const RESTORE_TIMEOUT = 10000;

/**
 * Connects the app to the storage widget. The movies data module presents every kind of storage as
 * a Pod, and an actual Solid Pod as itself, so the rest of the app doesn't need to know which one was chosen.
 */
export default class StorageAuthenticator extends Authenticator {
    public readonly capabilities: AuthenticatorCapabilities = {
        silentRestoreLeavesPage: false,
        promptLogin: false,
        staticClient: false,
    };

    constructor(
        private storage: PonderStorage,
        private restoreTimeout: number = RESTORE_TIMEOUT,
    ) {
        super();
    }

    public async login(): Promise<void> {
        // The widget connects on its own time, or not at all if it's dismissed. The session starts
        // when the storage announces its user, see watchStorage().
        this.storage.rs.connected ? void after().then(() => resumeSession()) : openStorageWidget(this.storage);

        throw new AuthenticationCancelledError();
    }

    public async logout(): Promise<void> {
        this.clearAuthenticatedFetch();

        await this.disconnectStorage();
    }

    public override async forgetStoredSession(): Promise<void> {
        await this.disconnectStorage();
    }

    public async handleRedirect(): Promise<AuthenticatedIdentity | null> {
        return this.restore();
    }

    /**
     * The app removes the provider's parameters from the address after this. The storage library has to
     * see them first, or it asks the provider again and again.
     */
    public override async dismissRedirect(): Promise<void> {
        const deadline = Date.now() + this.restoreTimeout;

        while (new URL(location.href).searchParams.has('state') && Date.now() < deadline) {
            await after({ ms: 50 });
        }
    }

    public async restore(): Promise<AuthenticatedIdentity | null> {
        const user = await this.waitForUser();

        if (!user) {
            return null;
        }

        this.storage.api.nativeSolidDocuments && this.forgetEmptyCopy();

        const fetch = this.createFetch(user.webId);

        await this.initAuthenticatedFetch(fetch);

        return { webId: user.webId, fetch };
    }

    /** Leaves the app disconnected without removing anything from this device. */
    public async loseSession(): Promise<void> {
        await this.endSession();
    }

    public async hasStoredSession(): Promise<boolean> {
        await this.storage.ready;

        // Waiting holds up the app, unless the account is already known. In that case it opens with the
        // data on this device, and otherwise watchStorage() starts the session.
        return this.storage.rs.connected || (Solid.wasLoggedIn() && this.isReconnecting());
    }

    /**
     * Aerogel only accepts profiles that say what they are, or that name an identity provider. The one
     * from the movies data module has neither. The profile of an actual Pod is left as it is.
     */
    private createFetch(webId: string): Fetch {
        const profileUrl = urlClean(webId, { fragment: false });

        return async (input: RequestInfo, init?: RequestInit) => {
            const url = typeof input === 'string' ? input : input.url;
            const response = await this.storage.fetch(input, init);
            const isProfile = urlClean(url, { fragment: false }) === profileUrl && response.status === 200;

            if (
                this.storage.api.nativeSolidDocuments ||
                !isProfile ||
                !response.headers.get('Content-Type')?.startsWith('text/turtle')
            ) {
                return response;
            }

            const profile = new Response(`${await response.text()}\n<${profileUrl}> a <${PERSONAL_PROFILE}> .`, {
                status: response.status,
                headers: response.headers,
            });

            return Object.defineProperty(profile, 'url', { value: response.url });
        };
    }

    /**
     * Someone who connected this Pod before, but never stored anything in it, was known by the identity of the
     * copy. Aerogel would refuse the WebID as a different account.
     */
    private forgetEmptyCopy(): void {
        const previousWebId = Solid.previousSession?.profile.webId;

        if (previousWebId && new URL(previousWebId).hostname.endsWith(COPY_DOMAIN)) {
            Solid.setState({ previousSession: null });
        }
    }

    private isReconnecting(): boolean {
        const { backend } = this.storage.rs;

        // This is also the default when nothing was ever connected, and it never needs to reconnect.
        return !!backend && backend !== 'remotestorage';
    }

    private async waitForUser(): Promise<PonderStorageUser | null> {
        const connected = this.nextUser((user) => !!user);

        try {
            const user = await this.storage.restore();

            if (user || !this.isReconnecting()) {
                return user;
            }

            return await Promise.race([connected.promise, after(this.restoreTimeout).then(() => null)]);
        } finally {
            connected.cancel();
        }
    }

    private async disconnectStorage(): Promise<void> {
        if (!this.storage.rs.connected) {
            return;
        }

        const disconnected = this.nextUser((user) => !user);

        this.storage.disconnect();

        await Promise.race([disconnected.promise, after(this.restoreTimeout)]);

        disconnected.cancel();
    }

    private nextUser(matches: (user: PonderStorageUser | null) => boolean): {
        promise: Promise<PonderStorageUser | null>;
        cancel: () => void;
    } {
        let cancel = () => {};
        const promise = new Promise<PonderStorageUser | null>((resolve) => {
            cancel = this.storage.onUser((user) => matches(user) && resolve(user));
        });

        return { promise, cancel };
    }
}
