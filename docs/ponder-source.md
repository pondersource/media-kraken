# Ponder Source distribution

The app is published at https://media-kraken.pondersource.com with GitHub Pages. Pages must use Actions and DNS must point to the Ponder Source Pages service.

The app keeps a copy of the data in the browser and syncs it with a Solid Pod. In this distribution that Pod comes from the storage widget: the movies data module stores the Pod's documents through remoteStorage.js, in whichever storage the person connected. The app's own Solid login is only used in upstream's browser tests.

CI runs the acceptance tests against the production build, and again against the published site. They use disposable accounts on a Community Solid Server, and check that:

- movies that version 0.1 of the app kept in the browser, or stored in a Pod, still open
- data is private in the Pod, reaches a second browser, and is removed from a browser when the storage is disconnected
- the shared movies module, at a pinned revision, can read what the app stored
- the published Atomic bundles are unchanged

Documents of the app are stored inside the module's own folder. Editing the documents that other Solid apps use, in place, is not finished.
