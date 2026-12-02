const { readFileSync, writeFileSync } = require('fs');
const { execFileSync } = require('child_process');
const { createHash } = require('crypto');
const path = require('path');

const root = path.join(__dirname, '..');
const cli = require.resolve('@vue/cli-service/bin/vue-cli-service.js');
const env = { ...process.env, VUE_APP_ATOMIC_BUILD: 'true', NODE_ENV: 'production' };
// The iframe uses host facilities for optional services. Keep deployment
// credentials and telemetry configuration out of the signed view bundle.
delete env.VUE_APP_TMDB_API_KEY;
delete env.VUE_APP_SENTRY_DSN;
execFileSync(process.execPath, [cli, 'build'], { cwd: root, env, stdio: 'inherit' });

const source = readFileSync(path.join(root, '.atomic-build/media-kraken.js'), 'utf8');
// Legacy regenerator assigns to this binding. In a strict module an absent
// binding sends it to a Function constructor fallback, refused by Atomic CSP.
const output = `const module = { exports: {} };\nlet regeneratorRuntime;\n${source}\nexport const view = module.exports.view;\n`;
const file = path.join(root, 'atomic/media-kraken-0.2.0.js');
writeFileSync(file, output);
console.log(`sha384-${createHash('sha384').update(output).digest('base64')}  ${path.relative(root, file)}`);
