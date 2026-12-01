# Media Kraken

Track your movies with Media Kraken: [noeldemartin.github.io/media-kraken](https://noeldemartin.github.io/media-kraken)

Do you want to see how it works? Check out my presentation at Solid World February:

[![Media Kraken @ Solid World](docs/solid-world.png)](https://www.youtube.com/watch?v=cajBTJXmKhA)

To learn more about implementation details and development status, [read the docs](docs).

## Atomic Drive build

`npm run build:atomic` creates `atomic/media-kraken-0.2.0.js` from the same Vue app as the hosted version. The build prints its SHA-384 integrity value. The iframe uses the installed movie table and reads the rows written by 0.1.0. The host supplies storage, so the iframe has no connection screen or rs widget.

The app only uses The Movie Database through optional host APIs. For full title search, enrichment and posters, deploy a host configured for those requests. Collection browsing, watch status and JSON-LD import can run without that service. The host can also supply confirmed external links, collection export and private settings.
