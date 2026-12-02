import { atomicBuild, getAtomicStore } from '@/atomic/host';

class Storage {

    private atomicValues = new Map<string, string>();

    public async loadAtomicPreferences(): Promise<void> {
        try {
            const values = await getAtomicStore().ui?.getPreferences?.();
            this.atomicValues = new Map(Object.entries(values || {}));
        } catch {
            // Older hosts do not implement preferences.
        }
    }

    private persistAtomicPreference(key: string, value: string | null): void {
        getAtomicStore().ui?.setPreference?.(key, value).catch(() => {
            // The value still takes effect for this iframe session.
        });
    }

    public set(key: string, value: any): void {
        if (typeof value === 'undefined')
            value = '__undefined__';

        const encoded = JSON.stringify(value);
        if (atomicBuild) {
            this.atomicValues.set(key, encoded);
            this.persistAtomicPreference(key, encoded);
        } else localStorage.setItem(key, encoded);
    }

    public get(key: string, defaultValue: any = null): any {
        const value = atomicBuild ? this.atomicValues.get(key) ?? null : localStorage.getItem(key);

        if (value === null)
            return defaultValue;

        const decoded = JSON.parse(value);

        return decoded === '__undefined__' ? undefined : decoded;
    }

    public has(key: string): boolean {
        return atomicBuild ? this.atomicValues.has(key) : localStorage.getItem(key) !== null;
    }

    public remove(key: string): void {
        if (atomicBuild) {
            this.atomicValues.delete(key);
            this.persistAtomicPreference(key, null);
        } else localStorage.removeItem(key);
    }

    public pull(key: string, defaultValue: any = null): any {
        if (!this.has(key))
            return defaultValue;

        const value = this.get(key);

        this.remove(key);

        return value;
    }

}

export default new Storage();
