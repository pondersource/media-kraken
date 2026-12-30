import type { SolidUserProfile } from '@noeldemartin/solid-utils';

import type { PonderStorage } from './types';

/**
 * A profile can list several Pods, and it can live outside of all of them. The connection only writes to the
 * Pod that was chosen in the widget, so don't let the app try anything else.
 */
export function limitToConnectedPod(profile: SolidUserProfile, { api }: PonderStorage): void {
    if (!api.nativeSolidDocuments || profile.webId !== api.webId) {
        return;
    }

    profile.storageUrls = [api.root];

    if (!profile.writableProfileUrl?.startsWith(api.root)) {
        profile.writableProfileUrl = null;
    }

    if (!profile.writablePrivateProfileUrl?.startsWith(api.root)) {
        profile.writablePrivateProfileUrl = null;
    }
}
