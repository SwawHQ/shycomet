// Keep these helpers free of page state so the startup scripts can share them.
export function isPlainPrimaryClick(event, link) {
    return !event.defaultPrevented && event.button === 0
        && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        && !link.hasAttribute('download') && (!link.target || link.target === '_self');
}

export function setCurrent(link, current, kind = 'page') {
    link.classList.toggle('is-current', Boolean(current));
    if (current) link.setAttribute('aria-current', kind);
    else link.removeAttribute('aria-current');
}
