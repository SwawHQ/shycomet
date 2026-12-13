import { isPlainPrimaryClick } from '../item.js';

// Carry the source's published translations only when opening the language picker.
document.addEventListener('click', event => {
    const entry = event.target.closest?.('a[data-language-entry]');
    if (!entry || !isPlainPrimaryClick(event, entry)) return;
    if (entry.matches('[aria-current="page"]')) return;
    const fields = new URLSearchParams();
    for (const alternate of document.querySelectorAll('link[rel="alternate"][hreflang]:not([hreflang="x-default"])')) {
        fields.set(alternate.hreflang, new URL(alternate.href).pathname);
    }
    fields.set(document.documentElement.lang, location.pathname);
    if (location.search) fields.set('_query', location.search);
    if (location.hash) fields.set('_hash', location.hash);
    const target = new URL(entry.href);
    target.hash = 'languages&' + fields;
    event.preventDefault();
    location.assign(target);
});
