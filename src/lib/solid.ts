import solid from '@aerogel/plugin-solid';
import { arrayUnique } from '@noeldemartin/utils';

import { storageAuthenticator } from './storage';
import { limitToConnectedPod } from './storage/profile';

// oxlint-disable-next-line typescript/explicit-module-boundary-types
export default function () {
    return solid({
        ...(storageAuthenticator && {
            authenticators: { storage: storageAuthenticator },
            defaultAuthenticator: 'storage' as const,
        }),
        onUserProfileLoaded(profile, store) {
            window.ponderStorage && limitToConnectedPod(profile, window.ponderStorage);

            profile.knows = arrayUnique(
                store
                    .statements(profile.webId, 'foaf:knows')
                    .filter((statement) => statement.object.termType === 'NamedNode')
                    .map((statement) => statement.object.value),
            );
        },
    });
}

declare module '@noeldemartin/solid-utils' {
    interface SolidUserProfileBase {
        knows?: string[];
    }
}
