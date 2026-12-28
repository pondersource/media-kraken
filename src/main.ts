import { App as AppService, appNamespace, bootstrap } from '@aerogel/core';
import i18n from '@aerogel/plugin-i18n';
import { Storage } from '@noeldemartin/utils';

import '@/assets/css/main.css';
import components from '@/components/overrides';
import StartupEpisodesSyncSetting from '@/components/StartupEpisodesSyncSetting.vue';
import env from '@/lib/env';
import localFirst from '@/lib/local-first';
import solid from '@/lib/solid';
import storage from '@/lib/storage';
import { removeObsoleteCache } from '@/lib/storage/browser-storage';
import routing from '@/pages';
import { services } from '@/services';

import App from './App.vue';

await removeObsoleteCache();

export default await bootstrap(App, {
    env,
    services,
    components,
    settings: [{ component: StartupEpisodesSyncSetting, priority: 50 }],
    plugins: [i18n(), routing(), solid(), localFirst(), storage()],
    resolvePreviousVersion() {
        if (AppService.lastVersion) {
            return AppService.lastVersion;
        }

        return Storage.has(`${appNamespace()}:solid`) ? '0.2.0-beta.2' : null;
    },
});
