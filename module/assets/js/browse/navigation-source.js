import { normalizeFromPath, readCurrentFromPath } from './navigation-state.js';

function directory(path) {
    return typeof path === 'string' && path.startsWith('/') && path.endsWith('/')
        && !/%2f/i.test(path) && !/[\\?#\x00-\x1f\x7f]|\/\/|\/\.{1,2}\//.test(decodeURIComponent(path));
}

export function parseNavigation(rawValue) {
    try {
        const value = JSON.parse(rawValue);
        if (!Array.isArray(value?.columns) || !directory(value.home) || typeof value.default !== 'string') return null;
        const columns = Object.create(null);
        for (const [index, path] of value.columns.entries()) {
            if (!directory(path)) return null;
            const key = normalizeFromPath(path);
            if (columns[key]) return null;
            columns[key] = { index, href: value.home + path.slice(1) };
        }
        return {
            home: value.home, columns,
            default: normalizeFromPath(value.default), listed: value.listed === true,
            error: typeof value.error === 'string' ? value.error : '',
        };
    } catch (_) {
        return null;
    }
}

let cachedValue;
let cachedNavigation;

export function readNavigation() {
    const value = document.documentElement?.dataset.navigation || '';
    if (value !== cachedValue) {
        cachedNavigation = parseNavigation(value);
        cachedValue = value;
    }
    return cachedNavigation;
}

export function selectNavigationRoute(navigation, fromPath, collectionPath = '') {
    const from = normalizeFromPath(fromPath);
    const collection = normalizeFromPath(collectionPath);
    const requested = !collection && from
        && Object.hasOwn(navigation?.columns || {}, from) ? from : '';
    const path = requested || navigation?.default || '';
    const parts = path.split('/').filter(Boolean);
    const keys = (path === '/' ? ['/'] : parts.map((_, index) => `/${parts.slice(0, index + 1).join('/')}/`))
        .filter(key => Object.hasOwn(navigation?.columns || {}, key));
    const columns = keys.map((column, index) => ({ column,
        ...(index + 1 < keys.length ? { selected: navigation.columns[keys[index + 1]].href } : {}) }));
    const href = navigation?.columns[path]?.href || '';
    const first = href ? href.slice(navigation.home.length).split('/')[0] : '';
    return { root: first ? `${navigation.home}${first}/` : (path === '/' || collection === '/' ? navigation.home : ''), columns, lineage: requested || collection || path, from: requested };
}

export function readActiveNavigationRoute() {
    return selectNavigationRoute(readNavigation(), readCurrentFromPath(), document.documentElement?.dataset.collectionPath || '');
}
