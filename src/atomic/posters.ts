import Vue from 'vue';

import { getAtomicStore } from './host';

const state = Vue.observable({ images: {} as Record<string, string> });
const requests = new Set<string>();

export function posterImage(url?: string): string | undefined {
    if (!url) return;
    if (/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(url)) return url;
    const ui = getAtomicStore().ui;
    if (!ui?.loadMoviePoster || !/^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[\w.-]+$/.test(url)) return;

    if (!requests.has(url)) {
        requests.add(url);
        ui.loadMoviePoster(url).then(blob => {
            if (blob?.type.match(/^image\/(?:png|jpeg|webp|gif|avif)$/)) {
                Vue.set(state.images, url, URL.createObjectURL(blob));
            }
        }).catch(() => {
            requests.delete(url);
        });
    }

    return state.images[url];
}
