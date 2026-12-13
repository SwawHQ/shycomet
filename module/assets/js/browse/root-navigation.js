import { setCurrentPage } from '../item.js';
import { readActiveNavigationRoute } from './navigation-source.js';

export function renderRootSelection(rootHref) {
    const navigation = document.querySelector('[data-root-navigation]');
    if (!navigation) return;
    const href = rootHref || navigation.dataset.defaultRootHref || '';
    navigation.querySelectorAll('[data-root-href]').forEach((link) => {
        setCurrentPage(link, link.dataset.rootHref === href);
    });
}

export function refreshRootSelection() {
    renderRootSelection(readActiveNavigationRoute().root);
}

export function initRootNavigation() {
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) refreshRootSelection();
    });
    window.addEventListener('popstate', refreshRootSelection);
    window.addEventListener('hashchange', refreshRootSelection);
}
