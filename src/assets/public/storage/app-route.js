// Restore GitHub Pages' nested route before rs.js reads an OAuth callback.
(function () {
    if (location.pathname !== '/') return;
    var saved = localStorage.getItem('media-kraken:static-404-redirect');
    if (!saved) return;
    try {
        var route = JSON.parse(saved);
        var url = new URL(route.path || '/', location.origin + '/');
        if (url.origin !== location.origin) throw new Error('Invalid redirect origin');
        Object.entries(route.query || {}).forEach(function (entry) {
            var values = Array.isArray(entry[1]) ? entry[1] : [entry[1]];
            values.forEach(function (value) { if (value != null) url.searchParams.append(entry[0], value); });
        });
        url.hash = route.hash || '';
        history.replaceState(history.state, '', url.pathname + url.search + url.hash);
        localStorage.removeItem('media-kraken:static-404-redirect');
    } catch (error) {
        localStorage.removeItem('media-kraken:static-404-redirect');
        console.warn('Could not restore the application route.', error);
    }
})();

// Addresses from version 0.1 of the app.
(function () {
    var path = { '/login': '/', '/collection': '/movies' }[location.pathname];
    if (path) history.replaceState(history.state, '', path + location.search + location.hash);
})();
