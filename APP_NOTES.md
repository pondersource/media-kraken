# Notes on Media Kraken

What is specific to this app. The rules that all our forks share are in
[AGENTS.md](AGENTS.md).

- **Upstream:** [NoelDeMartin/media-kraken](https://github.com/NoelDeMartin/media-kraken)
- **Live site:** <https://media-kraken.pondersource.com>, published on every
  push to `main` (`.github/workflows/solid-acceptance.yml`)

## Checks

The app itself needs Node.js 14 (`.nvmrc`). The acceptance tests need Node.js
22; `.github/workflows/solid-acceptance.yml` shows how the two are combined.

- `npm test -- --runInBand`
- `npm run build`
- `npm --prefix acceptance test` for syncing and the Atomic version. It includes
  `conflicts.spec.cjs`, which replaces rs.js with
  [acceptance/rs-stub](acceptance/rs-stub/README.md) and needs no storage server

## Changes from other devices

`src/services/Conflicts.ts` follows the change events of rs.js. A movie that
changed elsewhere is read again, and a notice offers to put back an edit that
was lost to it.
