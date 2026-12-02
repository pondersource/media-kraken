const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
    testDir: '.',
    testMatch: '**/atomic.spec.cjs',
    workers: 1,
    use: {
        baseURL: process.env.ACCEPTANCE_URL,
        launchOptions: { executablePath: process.env.CHROMIUM_PATH },
        trace: 'retain-on-failure',
    },
});
