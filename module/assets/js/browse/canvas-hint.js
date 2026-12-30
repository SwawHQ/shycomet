export function canvasColumns() {
    return [...document.querySelectorAll('.page-shell > .page-column')].filter(column => column.offsetWidth > 0);
}

export function initCanvasHint() {
    const root = document.documentElement;
    const previous = Number(root.dataset.previousColumns);
    delete root.dataset.previousColumns;

    function show(column) {
        const view = window.visualViewport;
        const left = view?.offsetLeft ?? 0;
        const right = left + (view?.width ?? root.clientWidth);
        const rect = column.getBoundingClientRect();
        const rtl = root.dir === 'rtl';
        if (rtl ? rect.left >= left - 1 : rect.right <= right + 1) return;

        const hint = document.createElement('div');
        hint.className = 'canvas-hint';
        // On mobile a fixed edge can sit outside the visual viewport.
        hint.style.left = (scrollX + (rtl ? left : right)) + 'px';
        const lifecycle = new AbortController();
        const options = { passive: true, signal: lifecycle.signal };
        function clear() {
            lifecycle.abort();
            hint.remove();
        }
        // Reduced motion shows the same gradient without pulsing.
        setTimeout(clear, 1550);
        for (const event of ['scroll', 'pointerdown', 'keydown', 'pagehide']) {
            window.addEventListener(event, clear, options);
        }
        view?.addEventListener('scroll', clear, options);
        document.body.append(hint);
    }

    // Wait for the initial canvas position and persisted aside state before measuring.
    if (previous > 0) requestAnimationFrame(() => {
        const columns = canvasColumns();
        if (columns.length > previous) show(columns.at(-1));
    });
    const toggle = document.getElementById('document-aside-toggle');
    toggle?.addEventListener('click', () => {
        requestAnimationFrame(() => {
            if (toggle.getAttribute('aria-expanded') === 'true') show(document.getElementById('document-aside'));
        });
    });
}
