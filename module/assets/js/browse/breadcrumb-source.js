import { normalizeFromPath } from './navigation-state.js';
import { readNavigation, readActiveNavigationRoute } from './navigation-source.js';
import { SORT_VARIANTS } from './sort-policy.js';
import { breadcrumbRequests, breadcrumbResource, requestBreadcrumbText } from './breadcrumb-request.js';
import { scopeColumnIcons } from './breadcrumb-icons.js';

const loadedColumns = new Map();
const loadingColumns = new Map();

function isLocalLink(href) {
    if (typeof href !== 'string' || !href.trim()) return false;
    try {
        const url = new URL(href, window.location.href);
        return /^https?:$/.test(url.protocol) && url.origin === window.location.origin;
    } catch (_) {
        return false;
    }
}

function validSort(variant, token) {
    if (!variant) return !token;
    const field = /^([a-z]+)-(?:asc|desc)$/.exec(token)?.[1];
    return field && Object.hasOwn(SORT_VARIANTS[variant]?.fields || {}, field);
}

function readColumnFragment(text, logicalPath) {
    const template = document.createElement('template');
    template.innerHTML = text;
    const list = template.content.firstElementChild;
    const invalid = () => { throw new Error('Navigation fragment does not match its column'); };
    if (template.content.children.length !== 1
        || [...template.content.childNodes].some(node => node.nodeType !== 1 && node.textContent.trim())
        || !list.matches('div.item-list.item-list--breadcrumb-column')
        || normalizeFromPath(list.dataset.breadcrumbColumnPath) !== logicalPath) invalid();
    const column = readNavigation()?.columns[logicalPath];
    if (!column) invalid();
    const sprite = scopeColumnIcons(list, column.hash, invalid);
    // Keep downloaded markup passive before any cloned nodes enter the page.
    for (const node of [list, ...list.querySelectorAll('*')]) {
        if (sprite?.contains(node)) continue;
        if (!['div', 'span', 'a', 'bdi', 'svg', 'use', 'img'].includes(node.localName)) invalid();
        for (const attribute of node.attributes) {
            if (!/^(?:class|href|title|role|aria-[\w-]+|data-[\w-]+|width|height|focusable|alt|decoding|src)$/.test(attribute.name)) invalid();
            if (attribute.name === 'data-prefetch-slot' && node.localName === 'a') invalid();
            if (attribute.name === 'href' && (!['a', 'use'].includes(node.localName)
                || !isLocalLink(attribute.value) || (node.localName === 'use' && !attribute.value.startsWith('#')))) invalid();
            if (attribute.name === 'src' && (node.localName !== 'img'
                || !/^\/(?!\/)/.test(attribute.value) || !isLocalLink(attribute.value))) invalid();
        }
    }
    const header = list.firstElementChild;
    const label = list.getAttribute('aria-label')?.trim();
    const href = list.dataset.collectionHref;
    // Logical paths repeat across languages. Bind each column to the page's own site root.
    const expected = column.href;
    const sortVariant = list.dataset.sortVariant || '';
    const defaultSort = list.dataset.defaultSort || '';
    if (!header?.matches('div[data-list-header]') || !label || list.getAttribute('role') !== 'group'
        || !expected || !isLocalLink(href)
        || new URL(href, window.location.href).href !== new URL(expected, window.location.origin).href
        || !validSort(sortVariant, defaultSort)) invalid();
    const toggles = list.querySelectorAll('[data-breadcrumb-sort-toggle]');
    if (toggles.length !== (sortVariant ? 1 : 0)) invalid();
    if (sortVariant) {
        const toggle = toggles[0];
        if (!header.contains(toggle) || !toggle.matches('a[data-breadcrumb-sort-toggle="true"][href]')
            || toggle.children.length !== 2
            || !toggle.children[0]?.matches('span.breadcrumb-sort-label')
            || !toggle.children[1]?.matches('span[data-sort-indicator]')) invalid();
    }
    const rows = [...list.children].slice(1).map((node, index) => {
        const titles = node.getElementsByClassName('item-title');
        if (!node.matches('a[data-list-item][data-list-entry][href]') || !['page', 'section'].includes(node.dataset.kind)
            || titles.length !== 1 || !titles[0].matches('span')
            || !titles[0].querySelector(':scope > bdi:only-child')?.textContent.trim()
            || !isLocalLink(node.getAttribute('href'))) invalid();
        const row = { kind: node.dataset.kind, href: node.getAttribute('href'), _originalIndex: index };
        if (!validSort(node.dataset.sortVariant, node.dataset.defaultSort)) invalid();
        if (node.dataset.defaultSort) row.default_sort = node.dataset.defaultSort;
        for (const [key, value] of Object.entries(node.dataset)) {
            if (key.startsWith('sort')) row[key.replace(/([A-Z])/g, '_$1').toLowerCase()] = value;
        }
        return row;
    });
    if (list.querySelectorAll('[data-list-item]').length !== rows.length
        || list.querySelectorAll('[data-list-entry]').length !== rows.length
        || new Set(rows.map(row => row.href)).size !== rows.length) invalid();
    return { provider: 'collection', logicalPath, label, href, sortVariant, defaultSort, rows, template };
}

export function readBreadcrumbColumn(logicalPath) {
    const key = normalizeFromPath(logicalPath);
    const url = breadcrumbResource(readNavigation(), key);
    const cached = loadedColumns.get(url);
    const payload = cached?.logicalPath === key ? cached : null;
    return { key, url, payload };
}

export function readBreadcrumbColumns() {
    return readActiveNavigationRoute().columns.map(column => ({
        ...readBreadcrumbColumn(column.column),
        selected: column.selected || window.location.pathname,
    }));
}

export async function loadBreadcrumbColumn(column, { reload = false } = {}) {
    const key = column.url;
    if (!key) throw new Error('Missing navigation resource');
    const cached = loadedColumns.get(key);
    // A reload bypasses the last validated column. Replace it only after validation.
    if (!reload && cached?.logicalPath === column.key) return cached;
    const url = new URL(key, window.location.href);
    if (!loadingColumns.has(key)) {
        const task = (async () => {
            try {
                const html = await requestBreadcrumbText(url, reload);
                try {
                    const payload = readColumnFragment(html, column.key);
                    loadedColumns.set(key, payload);
                    return payload;
                } catch (error) {
                    // Only the page can validate the DOM and its language-specific links.
                    navigator.serviceWorker?.controller?.postMessage({ type: 'REJECT_COLUMN', url: url.href, html });
                    throw error;
                }
            } finally {
                breadcrumbRequests().delete(url.href);
                loadingColumns.delete(key);
            }
        })();
        loadingColumns.set(key, task);
    }
    return loadingColumns.get(key);
}
