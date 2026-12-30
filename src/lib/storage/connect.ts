import { UI } from '@aerogel/core';
import { AccountLoginModal } from '@aerogel/plugin-local-first';

import type { PonderStorage } from './types';

/** Opens the widget after the current click, because the widget closes on any click outside of it. */
export function openStorageWidget(storage: PonderStorage): void {
    setTimeout(() => storage.open());
}

/** Opens the storage widget, or the Solid login form where the widget isn't loaded. */
export function connectStorage(): void {
    window.ponderStorage ? openStorageWidget(window.ponderStorage) : void UI.modal(AccountLoginModal);
}
