import { isPlainPrimaryClick } from '../item.js';

const BACK_LINK_SELECTOR = 'a[data-page-action="back"]';

document.querySelectorAll(BACK_LINK_SELECTOR).forEach((link) => {
    link.addEventListener('click', (event) => {
        if (!isPlainPrimaryClick(event, link)) return;
        // history.length includes forward entries. Keep href unless a same-origin back step is available.
        if (!window.navigation?.canGoBack) return;
        event.preventDefault();
        window.history.back();
    });
});
