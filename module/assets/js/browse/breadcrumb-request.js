// The inline startup and deferred controller share the initial requests.
export function breadcrumbResource(navigation, key) {
    const hash = navigation?.columns[key]?.hash;
    return typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)
        ? `${navigation.resources}${hash}.json` : '';
}

export function breadcrumbRequests() {
    return document.shycometBreadcrumbRequests ||= new Map();
}

async function fetchColumn(url, { warm = false, reload = false } = {}) {
    if (!/^https?:$/.test(url.protocol) || url.origin !== location.origin
        || !/\/columns\/by-path-[a-f0-9]{64}\.json$/.test(url.pathname) || url.search || url.hash) {
        throw new Error('Invalid navigation resource');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(url, {
            mode: 'same-origin', redirect: 'error', cache: reload ? 'reload' : 'no-cache', signal: controller.signal,
        });
        if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') || '')) {
            throw new Error('Missing navigation column');
        }
        if (warm) return;
        const html = await response.json();
        if (typeof html !== 'string') throw new Error('Expected HTML');
        return html;
    } finally {
        clearTimeout(timer);
    }
}

export function requestBreadcrumbText(url, reload = false) {
    if (reload) return fetchColumn(url, { reload });
    const requests = breadcrumbRequests();
    if (!requests.has(url.href)) requests.set(url.href, fetchColumn(url));
    return requests.get(url.href);
}

export async function warmBreadcrumb(target) {
    await fetchColumn(new URL(target, window.location.href), { warm: true });
}
