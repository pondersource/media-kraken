import { AtomicStore, setAtomicStore } from './host';
import { posterImage } from './posters';
import Storage from '@/utils/Storage';
import { start } from '@/bootstrap';

export async function view({ root, store }: { root: HTMLElement; store: AtomicStore }): Promise<void> {
    setAtomicStore(store, posterImage);
    await Storage.loadAtomicPreferences();
    const mount = document.createElement('div');
    root.textContent = '';
    root.appendChild(mount);

    root.addEventListener('click', event => {
        const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[target]');
        if (!link || link.hasAttribute('download')) return;
        event.preventDefault();
        if (!/^https?:$/.test(link.protocol)) return;
        store.ui?.openExternal?.(link.href).catch(() => {
            // Older hosts do not implement external links.
        });
    }, true);

    await start(mount);
}
