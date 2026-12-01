import Vue from 'vue';
import VueRouter from 'vue-router';

import { routes, initRouter } from '@/routing';
import { atomicBuild } from '@/atomic/host';

Vue.use(VueRouter);

const router = new VueRouter({
    mode: atomicBuild ? 'abstract' : 'history',
    base: process.env.VUE_APP_PUBLIC_PATH,
    routes,
});

if (!atomicBuild) initRouter(router);

export default router;
