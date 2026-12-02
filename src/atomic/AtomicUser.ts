import User from '@/models/users/User';
import MediaContainer from '@/models/soukai/MediaContainer';

export default class AtomicUser extends User {
    constructor() {
        super('Atomic Drive', null);
    }

    public initSoukaiEngine(): void {
        // AtomicCollection handles persistence through the host's store.
    }

    public toJSON(): object {
        return { atomic: true };
    }

    protected async getCachedMoviesContainer(): Promise<null> {
        return null;
    }

    protected async initMoviesContainer(): Promise<MediaContainer> {
        throw new Error('Atomic Drive uses the installed movie table.');
    }
}
