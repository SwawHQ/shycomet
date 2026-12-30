import { readStorage, writeStorage } from '../preferences/storage.js';

const PREFERENCE_KEY = 'shycomet:document-aside-expanded';
const toggle = document.getElementById('document-aside-toggle');
const aside = document.getElementById('document-aside');

function setExpanded(expanded) {
    // Mobile Chromium anchors the visual viewport to the growing left edge in RTL.
    // Restoring an expanded aside can also move the position carried from a list.
    const view = document.documentElement.dir === 'rtl' ? window.visualViewport : null;
    const x = view?.pageLeft;
    toggle.setAttribute('aria-expanded', String(expanded));
    aside.toggleAttribute('data-expanded', expanded);
    if (view && Math.abs(view.pageLeft - x) > 1) {
        const main = document.querySelector('main.page-content');
        const gap = x + view.width - (scrollX + main.getBoundingClientRect().right);
        main.style.scrollMarginInlineStart = gap + 'px';
        main.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'instant' });
        main.style.scrollMarginInlineStart = '';
    }
}

setExpanded(readStorage(PREFERENCE_KEY) === 'true');

function closeAside() {
    // The #main heading can be above the viewport. Keep the reading column focused.
    if (aside.contains(document.activeElement)) {
        document.querySelector('main.page-content').focus({ preventScroll: true });
    }
    setExpanded(false);
    writeStorage(PREFERENCE_KEY, 'false');
}

toggle.addEventListener('click', () => {
    if (toggle.getAttribute('aria-expanded') === 'true') return closeAside();
    // Like adding a navigation column, disclosure leaves the viewport in place.
    setExpanded(true);
    writeStorage(PREFERENCE_KEY, 'true');
});

function onEscape(event) {
    if (!event.defaultPrevented && event.key === 'Escape') closeAside();
}
toggle.addEventListener('keydown', onEscape);
aside.addEventListener('keydown', onEscape);
document.getElementById('document-aside-close').addEventListener('click', closeAside);
