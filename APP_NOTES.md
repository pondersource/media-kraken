# Notes on Media Kraken

What is specific to this app. The rules that all our forks share are in
[AGENTS.md](AGENTS.md).

- **Upstream:** [NoelDeMartin/media-kraken](https://github.com/NoelDeMartin/media-kraken)
- **Live site:** <https://media-kraken.pondersource.com>, published on every
  push to `main` (`.github/workflows/solid-acceptance.yml`)
- **TMDB key:** the app looks up movies and shows at
  [The Movie Database](https://developer.themoviedb.org/docs/getting-started).
  The workflow takes the key from the repository secret `TMDB_API_KEY`. Without
  it the app works, except for searching, discovering and importing.

## What we add to upstream

- `src/assets/public/storage/`: the storage widget and the movies data module,
  built in other repositories (see `SOURCES.txt`). `vite.config.ts` loads them
  before the app. `app-connection.js` and `app-route.js` are written here.
- `src/lib/storage/`: connects the app to the widget. The data module presents
  every storage as a Solid Pod. On an actual Pod it gives access to the original
  documents, unless version 0.1 made a copy there. `StorageAuthenticator` hands
  that Pod to Aerogel, the framework of the app. `browser-storage.ts` moves
  movies that version 0.1 kept in the browser.
- `src/components/Account.vue` replaces Aerogel's component of the same name.
- `src/assets/public/service-worker.js` removes the service worker of version
  0.1.
- `patches/soukai-bis.patch` lets the app notice changes that other apps make
  (see `docs/ponder-source.md`). `pnpm-workspace.yaml` fixes the version it is for.
- `acceptance/`, `atomic/`, `docs/ponder-source.md` and the published site.

## Merging from upstream

Merge with a merge commit, not a squash. In `package.json`, keep the
`repository` field, and in `vite.config.ts` the base URL and the storage widget.
After an update of Aerogel, check `session.ts` and `browser-storage.ts`: each
uses one internal of Aerogel or Soukai, explained in the code. An update of
soukai-bis also needs the patch to be made again, or removed if upstream solved it.

## Checks

The app needs the Node.js version in `.node-version` and pnpm.

- `vp build`, `vp check`, `vp run type-check` and `vp test`
- `vp run e2e:test:chromium`: upstream's browser tests. They run without the
  storage widget and use the app's own Solid login.
- `npm --prefix acceptance test`: connecting with the widget, syncing, data from
  version 0.1 and the Atomic version. `collection.spec.cjs` and
  `conflicts.spec.cjs` replace rs.js with
  [acceptance/rs-stub](acceptance/rs-stub/README.md) and need no storage server;
  the others use the real one with a local Solid server. Needs a build in
  `dist`, and [data-modules](https://github.com/pondersource/data-modules) in
  `shared-data-modules` (see `.github/actions/acceptance/action.yml`).

## Changes from other devices

`watchChanges` in `src/lib/storage/session.ts` follows the change events of rs.js
and synchronizes when another device changed something. rs.js keeps one version of
a document. The app keeps the history of its own edits, so it puts an edit that
lost back into the version that won. The original documents of a Solid Pod are not
stored by rs.js, so changes to those arrive when the app synchronizes.
