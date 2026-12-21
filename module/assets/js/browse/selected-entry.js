import { isPlainPrimaryClick } from '../item.js';
import { saveCanvasPosition } from './canvas-position.js';

export function initSelectedEntry(container, selector, parentHref) {
    container?.addEventListener('click', event => {
        const entry = event.target.closest?.(selector);
        if (!entry || !isPlainPrimaryClick(event, entry)) return;
        // Ancestors are highlighted too. Only the current page collapses its column.
        if (entry.pathname !== window.location.pathname) return;
        const href = parentHref(entry);
        if (!href) return;
        event.preventDefault();
        const column = entry.closest('.page-column');
        let clipped = false;
        if (event.detail > 0 && column) {
            const rect = column.getBoundingClientRect();
            const view = window.visualViewport;
            const left = view?.offsetLeft ?? 0;
            const edge = document.documentElement.dir === 'rtl' ? left + (view?.width ?? innerWidth) : left;
            clipped = rect.left < edge && rect.right > edge;
        }
        saveCanvasPosition(href, clipped);
        window.location.assign(href);
    });
}
