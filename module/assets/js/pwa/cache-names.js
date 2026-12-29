export function cacheNames(scopePath) {
    // CacheStorage is shared by the origin. A literal '?' cannot occur in the
    // scope pathname, so even nested registrations have disjoint prefixes.
    const prefix = 'shycomet:' + scopePath + '?';
    const navigation = prefix + 'nav-html-';
    const assets = prefix + 'asset-versioned-';
    const fingerprint = prefix + 'asset-fingerprint';
    const state = prefix + 'sw-content-state';
    const isVersioned = key => key.startsWith(navigation) || key.startsWith(assets);
    return {
        navigation: version => navigation + version,
        assets: version => assets + version,
        fingerprint,
        state,
        isVersioned,
        isManagedCacheKey: key => key === state || key === fingerprint || isVersioned(key),
    };
}
