import {
    SORT_VARIANTS,
    compareSortRecords,
    parseSortToken,
    toggleSortOrder
} from './sort-policy.js';
import { isPlainPrimaryClick } from '../item.js';
import { collectionEntry, collectionRowSelector, mainCollectionSelector, readPageCollectionSource } from './collection-source.js';
import { refreshCollectionNavigation } from './collection-navigation.js';
import { readRequestedSortToken } from './collection-items.js';
import { applyFromPathToUrl, readCurrentFromPath, applySortsTokensToUrl, buildCurrentPageSortsTokens } from './navigation-state.js';

function readRowValue(row, fieldConfig) {
    if (!row || !fieldConfig) return '';
    return row.dataset?.[fieldConfig.dataKey] ?? '';
}

function readRowGroup(row) {
    return row?.dataset?.sortGroup ?? 0;
}

function readRowStableKey(row) {
    const href = collectionEntry(row)?.getAttribute('href') || '';
    if (!href) {
        return '';
    }

    try {
        return new URL(href, window.location.href).pathname;
    } catch (error) {
        return href.split(/[?#]/, 1)[0];
    }
}

function applyMainSort() {
    const list = document.querySelector(mainCollectionSelector);
    if (!list) return;
    const variantName = (list.dataset.sortVariant || '').toLowerCase();
    const variant = SORT_VARIANTS[variantName];
    if (!variant) return;

    const pageCollectionSource = readPageCollectionSource(list);
    if (pageCollectionSource && readCurrentFromPath()) {
        const url = new URL(window.location.href);
        applyFromPathToUrl(url, '');
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
    const currentToken = readRequestedSortToken(variantName, pageCollectionSource?.logicalPath, pageCollectionSource?.defaultSort || variant.defaultToken);
    const current = parseSortToken(currentToken);
    if (!variant.fields[current.field]) return;

    const rows = Array.from(list.querySelectorAll(collectionRowSelector));

    const sortedRows = rows.slice().sort((left, right) => {
        return compareSortRecords(left, right, {
            variant,
            field: current.field,
            order: current.order,
            readValue: readRowValue,
            readGroup: readRowGroup,
            readStableKey: readRowStableKey,
        });
    });

    if (sortedRows.some((row, index) => row !== rows[index])) {
        // 从末尾回填原有数据行的位置。固定控件始终留在 DOM 中，保留焦点和自身状态。
        const children = Array.from(list.children);
        let next = null;
        let index = rows.length - 1;
        for (const child of children.reverse()) {
            if (child === rows[index]) {
                const row = sortedRows[index--];
                if (row.nextElementSibling !== next) list.insertBefore(row, next);
                next = row;
            } else {
                next = child;
            }
        }
    }

    refreshCollectionNavigation(list, variantName, currentToken, pageCollectionSource);
}

function initMainSort() {
    applyMainSort();

    document.addEventListener('click', (event) => {
        const control = event.target.closest?.('a[data-sort-control="true"]');
        if (!control || !isPlainPrimaryClick(event, control)) return;
        const list = control.closest('[data-list-header]')?.parentElement;
        if (!list?.matches(mainCollectionSelector)) return;

        const variantName = (list.dataset.sortVariant || '').toLowerCase();
        const variant = SORT_VARIANTS[variantName];
        const field = (control.dataset.sortField || '').toLowerCase();
        const defaultOrder = (control.dataset.sortDefaultOrder || 'asc').toLowerCase();
        const source = readPageCollectionSource(list);
        if (!source || !variant?.fields[field]) return;
        const defaultToken = source.defaultSort || variant.defaultToken;
        const currentToken = readRequestedSortToken(variantName, source.logicalPath, defaultToken);
        const current = parseSortToken(currentToken);
        const nextOrder = current.field === field ? toggleSortOrder(current.order) : defaultOrder;
        const nextToken = `${field}-${nextOrder}`;

        event.preventDefault();
        const url = new URL(window.location.href);
        applySortsTokensToUrl(url, buildCurrentPageSortsTokens(source.logicalPath, nextToken, defaultToken));
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        applyMainSort();
        window.dispatchEvent(new Event('shycomet:sortschange'));
    });
}

document.addEventListener('DOMContentLoaded', initMainSort);
window.addEventListener('hashchange', applyMainSort);
