import { defineEnv } from '@aerogel/core';
import { z } from 'zod';

const EnvSchema = z.object({
    // Without a key the app opens, but it can't look up movies and shows.
    VITE_TMDB_API_KEY: z.string().default(''),
});

export default defineEnv(import.meta.env, EnvSchema);

declare module '@aerogel/core' {
    interface Env extends z.infer<typeof EnvSchema> {}
}
