import { normalizeFromPath } from './navigation-state.js';

export const mainCollectionSelector = '[data-slot="main"][data-sortable="true"][data-sort-variant]';

// 只有栏目数据行携带 row-item.html 输出的 data-kind。普通控件也可以使用 data-list-item。
export const collectionRowSelector = ':scope > [data-list-item][data-kind]';

export function collectionEntry(row) {
    return row.matches('[data-list-entry]') ? row : row.querySelector(':scope > [data-list-entry]');
}

export function normalizeCollectionSource(source) {
    if (!source || typeof source !== 'object') {
        return null;
    }

    const logicalPath = normalizeFromPath(source.logicalPath || '');
    const provider = typeof source.provider === 'string' ? source.provider.trim().toLowerCase() : '';
    const sortVariant = typeof source.sortVariant === 'string'
        ? source.sortVariant.trim().toLowerCase()
        : '';
    const defaultSort = typeof source.defaultSort === 'string'
        ? source.defaultSort.trim().toLowerCase()
        : '';
    const label = typeof source.label === 'string' ? source.label.trim() : '';
    const href = typeof source.href === 'string' ? source.href.trim() : '';

    if (!logicalPath && !provider && !sortVariant && !defaultSort && !label && !href) {
        return null;
    }

    const normalized = {};
    if (logicalPath) normalized.logicalPath = logicalPath;
    if (provider) normalized.provider = provider;
    if (sortVariant) normalized.sortVariant = sortVariant;
    if (defaultSort) normalized.defaultSort = defaultSort;
    if (label) normalized.label = label;
    if (href) normalized.href = href;
    return normalized;
}

export function readPageCollectionSource(list) {
    const logicalPath = normalizeFromPath(document.documentElement?.dataset.collectionPath || '');
    return logicalPath ? { logicalPath, defaultSort: list.dataset.defaultSort || '' } : null;
}
