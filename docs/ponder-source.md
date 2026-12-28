# Ponder Source distribution

The app is published at https://media-kraken.pondersource.com with GitHub Pages. Pages must use Actions and DNS must point to the Ponder Source Pages service.

The app keeps a copy of the data in the browser and syncs it with a Solid Pod. In this distribution that Pod comes from the storage widget. For a Solid Pod, the app edits the original documents. For any other storage, the movies data module presents the storage as a Pod and keeps the documents through remoteStorage.js. The app's own Solid login is only used in upstream's browser tests.

CI runs the acceptance tests against the production build, and again against the published site. They use disposable accounts on a Community Solid Server, and check that:

- movies from another app are edited in their original documents, and changes by that app arrive
- movies that version 0.1 of the app kept in the browser, or stored in a Pod, still open
- data is private in the Pod, reaches a second browser, and is removed from a browser when the storage is disconnected
- the shared movies module, at a pinned revision, can read what the app stored
- the published Atomic bundles are unchanged

## Movies in a Solid Pod

The app opens the movies, shows and lists that the Pod's type indexes register, and edits those documents, so other Solid apps see the changes. In an empty Pod it creates `movies/`, `shows/` and `lists/` and registers them. Sharing a list changes who can read the list itself.

Version 0.1 imported a copy into `movies/_rs/` and edited that. A Pod that already holds such a copy keeps using it, and its originals stay as they were. The app can't move a copy back yet.

The app's data library, soukai-bis, only notices changes by other apps in resources that have a history of operations. `patches/soukai-bis.patch` makes it take over changes in the others too, as long as this device has no changes of its own to the same resource.
