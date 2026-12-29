import { normalizePathname, applyFromPathToUrl, readCurrentFromPath } from './navigation-state.js';
import { loadBreadcrumbColumn, readBreadcrumbColumns, readBreadcrumbColumn } from './breadcrumb-source.js';
import { readNavigation, readActiveNavigationRoute } from './navigation-source.js';
import { prepareBreadcrumbColumns, fillBreadcrumbColumn } from './breadcrumb-render.js';
import { refreshBreadcrumbColumns, refreshBreadcrumbParentLinks } from './breadcrumb-sort.js';
import { refreshRootSelection } from './root-navigation.js';
import { refreshMainCollectionNavigation } from './collection-navigation.js';

let initialization = 0;
let defaultRowCheck;

async function ensureArticleRow(column, payload) {
    const pathname = normalizePathname(window.location.pathname);
    const containsArticle = data => data.rows.some(row => row.kind === 'page'
        && normalizePathname(new URL(row.href, window.location.origin).pathname) === pathname);
    if (containsArticle(payload)) return true;
    // New HTML can arrive before the worker notices a content update.
    if (!navigator.serviceWorker?.controller) return false;
    // Offline, the validated ancestor can still be part of the default path.
    const refreshed = await loadBreadcrumbColumn(column, { reload: true }).catch(() => payload);
    return containsArticle(refreshed);
}

export async function initializeBreadcrumbNavigation() {
    const request = ++initialization;
    const html = document.documentElement;
    const entryPending = html.getAttribute('data-breadcrumb-pending') === 'true';
    const renderColumns = async () => {
        const columns = readBreadcrumbColumns();
        const slots = prepareBreadcrumbColumns(columns);
        const { lineage, from } = readActiveNavigationRoute();
        let invalid = false;
        refreshBreadcrumbColumns();
        await Promise.allSettled(columns.map(async (column, index) => {
            try {
                const payload = await loadBreadcrumbColumn(column);
                if (request !== initialization) return;
                if (from === column.key) {
                    const check = ensureArticleRow(column, payload);
                    if (from === readNavigation()?.default) defaultRowCheck = check;
                    invalid = !await check;
                } else if (!from && index === columns.length - 1
                    && readNavigation()?.listed && navigator.serviceWorker?.controller) {
                    // Share the one default-row check across sort changes, even while it is pending.
                    await (defaultRowCheck ??= ensureArticleRow(column, payload));
                }
            } finally {
                const current = readBreadcrumbColumn(column.key);
                if (request === initialization && (column.payload !== current.payload || !slots[index].querySelector('[data-list-header]'))) {
                    fillBreadcrumbColumn(slots[index], { ...column, ...current }, readNavigation()?.error || '', lineage);
                    refreshBreadcrumbParentLinks();
                }
            }
        }));
        return invalid;
    };
    try {
        if (html.dataset.hasBreadcrumbColumns !== 'true' || !document.querySelector('.page-shell')) return;
        const route = readActiveNavigationRoute();
        const requested = readCurrentFromPath();
        if (requested && !route.from) {
            const url = new URL(window.location.href);
            applyFromPathToUrl(url, '');
            window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        }
        const invalid = await renderColumns();
        // A later source selection owns the DOM, even if this request finishes last.
        if (request !== initialization) return;
        if (invalid && readCurrentFromPath() === route.from) {
            const url = new URL(window.location.href);
            applyFromPathToUrl(url, '');
            window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
            await renderColumns();
            if (request !== initialization) return;
            refreshRootSelection();
        }
        refreshMainCollectionNavigation();
    } finally {
        if (request === initialization && entryPending) html.removeAttribute('data-breadcrumb-pending');
    }
}
