import {
    applyBreadcrumbRowSort,
    buildCollectionPageHref,
    buildBreadcrumbSortToggleHref,
    readRequestedSortState,
} from './breadcrumb-links.js';
import { readBreadcrumbColumns, readBreadcrumbColumn } from './breadcrumb-source.js';
import { readActiveNavigationRoute } from './navigation-source.js';
import { readBreadcrumbRows, renderBreadcrumbColumn, updateBreadcrumbColumnHeader } from './breadcrumb-render.js';
import { refreshMainCollectionNavigation } from './collection-navigation.js';
import { readPageCollectionSource } from './collection-source.js';
import { collectionRowSelector, reorderCollectionRows } from './collection-dom.js';
import { initSelectedEntry } from './selected-entry.js';
import { isPlainPrimaryClick, setCurrent } from '../item.js';
import { normalizePathname } from './navigation-state.js';

function visibleLineage(columns) {
    return readActiveNavigationRoute().lineage || columns.at(-1)?.key || '';
}

export function refreshBreadcrumbParentLinks() {
    const payloads = new Map(readBreadcrumbColumns().filter(column => column.payload).map(({ payload }) => [
        normalizePathname(new URL(payload.href, window.location.origin).pathname), payload,
    ]));
    document.querySelectorAll('[data-root-navigation] a[data-root-href], [data-breadcrumb-column] > a[data-kind][data-list-entry][href]').forEach(link => {
        // Root entries keep a native URL so leaving a lineage also clears its sort.
        const href = link.dataset.rootHref || link.getAttribute('href');
        const payload = payloads.get(normalizePathname(new URL(href, window.location.origin).pathname));
        if (!payload && !link.dataset.rootHref) return;
        const next = payload
            ? buildCollectionPageHref(href, payload.logicalPath, payload.sortVariant, payload.defaultSort) : href;
        if (link.getAttribute('href') !== next) link.setAttribute('href', next);
    });
}

function refreshEntryHref(link, linkState) {
    const url = new URL(link.href);
    if (url.origin !== window.location.origin) return;
    // Preserve the existing from, fragment and unrelated query fields.
    applyBreadcrumbRowSort(url, linkState);
    const href = `${url.pathname}${url.search}${url.hash}`;
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}

export function refreshBreadcrumbColumns(changedLogicalPath = '', { headersOnly = false } = {}) {
    const wrappers = document.querySelectorAll('.page-shell > [data-breadcrumb-column]');
    const columns = readBreadcrumbColumns();
    const lineageLogicalPath = visibleLineage(columns);
    const changedIndex = columns.findIndex(column => column.key === changedLogicalPath);
    wrappers.forEach((wrapper, index) => {
        const column = columns.find(item => item.key === wrapper.dataset.breadcrumbColumnPath);
        const payload = column?.payload;
        if (!payload) return;
        // 表头保留整条路径的排序，行链接只继承本列和上级的排序。
        if (headersOnly || (changedIndex >= 0 && index !== changedIndex)) {
            const toggle = wrapper.querySelector('[data-breadcrumb-sort-toggle]');
            if (toggle) toggle.href = buildBreadcrumbSortToggleHref(payload, window.location.href, lineageLogicalPath);
            if (!headersOnly && index > changedIndex) {
                const state = readRequestedSortState(payload, payload.sortVariant, payload.defaultSort);
                wrapper.querySelectorAll(collectionRowSelector).forEach(link => refreshEntryHref(link, state));
            }
            return;
        }
        if (wrapper.hasAttribute('data-breadcrumb-failed')) {
            let selectedPathname = '';
            try { selectedPathname = normalizePathname(new URL(column.selected, window.location.origin).pathname); } catch (_) { }
            renderBreadcrumbColumn(wrapper, payload, { selectedPathname, lineageLogicalPath });
            return;
        }
        const header = wrapper.querySelector(':scope > [data-list-header]');
        if (!header) return;
        const { rows, state, linkState } = readBreadcrumbRows(payload);
        const links = [...wrapper.querySelectorAll(collectionRowSelector)];
        const pathname = href => normalizePathname(new URL(href, window.location.origin).pathname);
        const elementsByPath = new Map(links.map(link => [pathname(link.href), link]));
        const rowElements = rows.map(row => elementsByPath.get(pathname(row.href)));
        if (rowElements.length !== links.length || rowElements.some(row => !row)) return;
        rows.forEach((row, i) => {
            const link = rowElements[i];
            refreshEntryHref(link, linkState);
            setCurrent(link, pathname(row.href) === pathname(column.selected));
        });
        reorderCollectionRows(wrapper, links, rowElements);
        if (state) updateBreadcrumbColumnHeader(header, payload, state, lineageLogicalPath);
    });
    if (headersOnly) return;
    refreshBreadcrumbParentLinks();
    const wall = document.querySelector('[data-wall]');
    if (wall) {
        // 图片墙顺序固定，只将上级排序带到栏目和文章。
        const state = readRequestedSortState(readPageCollectionSource(wall), '');
        wall.querySelectorAll('a.wall-cover[href], .wall-info h2 a[href]').forEach(link => refreshEntryHref(link, state));
    }
}

export function initBreadcrumbSort() {
    initSelectedEntry(document.querySelector('.page-shell'), '[data-breadcrumb-column] > a[data-kind][data-list-entry][aria-current="page"]', entry => {
        const column = entry.closest('[data-breadcrumb-column]');
        if (!column) return '';
        const { breadcrumbCollectionHref, breadcrumbColumnPath, sortVariant, defaultSort } = column.dataset;
        return buildCollectionPageHref(breadcrumbCollectionHref, breadcrumbColumnPath, sortVariant, defaultSort);
    });
    document.addEventListener('click', event => {
        const toggle = event.target instanceof Element ? event.target.closest('a[data-breadcrumb-sort-toggle="true"]') : null;
        if (!(toggle instanceof HTMLAnchorElement) || !isPlainPrimaryClick(event, toggle)) return;
        const wrapper = toggle.closest('[data-breadcrumb-column]');
        const payload = readBreadcrumbColumn(wrapper?.dataset.breadcrumbColumnPath).payload;
        if (!payload) return;
        const nextHref = buildBreadcrumbSortToggleHref(payload, window.location.href, visibleLineage(readBreadcrumbColumns()) || payload.logicalPath);
        if (!nextHref) return;
        event.preventDefault();
        // replaceState 不触发 hashchange；主动刷新列与链接，让新标签也取得最新排序。
        window.history.replaceState(window.history.state, '', nextHref);
        refreshBreadcrumbColumns(payload.logicalPath);
        refreshMainCollectionNavigation();
    });
}
