# Acceptance tests

These tests run the built app with the storage widget, against disposable accounts on a local Community Solid Server. They cover editing the documents of a Pod in place, a copy that an earlier version made, connecting, syncing, a second browser, disconnecting, data from version 0.1, expired sessions, the Atomic bundles and the publication. No personal Pod or account is used, and requests to TMDB are answered by the tests.

`collection.spec.cjs` runs without a storage server. It replaces rs.js with [rs-stub](rs-stub/README.md), and checks what the app saves, a second device, and changes made offline or before connecting.

Build the app first, and put a compiled checkout of [data-modules](https://github.com/pondersource/data-modules) in `shared-data-modules`. `.github/actions/acceptance/action.yml` has the pinned revision and every step. Ports 8080 and 4000 must be free.

Set `ACCEPTANCE_URL=https://media-kraken.pondersource.com` to test the published app instead. The workflow does that after each deployment.

`fixtures/` holds data that version 0.1 of the app wrote, taken from a browser and from a Pod.
