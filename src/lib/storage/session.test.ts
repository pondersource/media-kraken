import { describe, expect, it, vi } from 'vitest';

import { watchChanges } from './session';
import type { PonderStorage } from './types';

describe('Changes from other devices', () => {
    it('are followed when the original documents of a Pod are already open', () => {
        const stop = vi.fn();
        const onChange = vi.fn(() => stop);
        const storage = { api: { nativeSolidDocuments: true, adapter: { onChange } } } as unknown as PonderStorage;

        expect(watchChanges(storage)).toBe(stop);
        expect(onChange).toHaveBeenCalledOnce();
    });
});
