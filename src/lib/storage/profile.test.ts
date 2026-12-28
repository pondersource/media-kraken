import type { SolidUserProfile } from '@noeldemartin/solid-utils';
import { describe, expect, it } from 'vitest';

import { limitToConnectedPod } from './profile';
import type { PonderStorage } from './types';

const webId = 'https://id.example/alice#me';
const storage = (api: Partial<PonderStorage['api']> = {}) =>
    ({ api: { root: 'https://pod.example/alice/', webId, nativeSolidDocuments: true, ...api } }) as PonderStorage;
const profile = (attributes: Partial<SolidUserProfile> = {}) =>
    ({
        webId,
        storageUrls: ['https://other.example/', 'https://pod.example/alice/'],
        writableProfileUrl: 'https://id.example/alice',
        ...attributes,
    }) as SolidUserProfile;

describe('Profile of the connected Pod', () => {
    it('only offers the Pod that is connected', () => {
        const user = profile();

        limitToConnectedPod(user, storage());

        expect(user.storageUrls).toEqual(['https://pod.example/alice/']);
        expect(user.writableProfileUrl).toBeNull();
    });

    it('keeps a profile that is in the Pod writable', () => {
        const user = profile({ writableProfileUrl: 'https://pod.example/alice/profile/card' });

        limitToConnectedPod(user, storage());

        expect(user.writableProfileUrl).toEqual('https://pod.example/alice/profile/card');
    });

    it('leaves other people and copies alone', () => {
        const friend = profile({ webId: 'https://id.example/bob#me' });
        const copy = profile();

        limitToConnectedPod(friend, storage());
        limitToConnectedPod(copy, storage({ nativeSolidDocuments: undefined }));

        expect(friend).toEqual(profile({ webId: 'https://id.example/bob#me' }));
        expect(copy).toEqual(profile());
    });
});
