import { isPlainPrimaryClick } from '../item.js';

const BACK_LINK_SELECTOR = 'a[data-page-action="back"]';

document.querySelectorAll(BACK_LINK_SELECTOR).forEach((link) => {
    link.addEventListener('click', (event) => {
        if (!isPlainPrimaryClick(event, link)) return;
        if (window.history.length > 1) {
            event.preventDefault();
            window.history.back();
        }
        // A new tab has no prior page; the link's normal href is its language home.
    });
});
