import {collectPairs} from './boxes.js';
import {designGaps, measureInk} from './measure.js';

function init(article, template) {
    const main = article.closest('main');
    const heading = main.querySelector('.document-heading > h1');
    const tools = template.content.querySelector('.ink-tools');
    const note = tools.querySelector('.ink-note');
    const layer = document.createElement('div'), sheet = document.createElement('div');
    layer.className = 'ink-overlay';
    layer.setAttribute('aria-hidden', 'true');
    layer.append(sheet);
    document.body.append(layer, tools);
    for (const marker of article.querySelectorAll('template[data-ink-check]')) marker.remove();

    const view = window.visualViewport;
    const rtl = document.documentElement.dir === 'rtl';
    // With horizontal overflow, a mobile RTL canvas can extend left of the root.
    const fixedLeft = x => x + (rtl ? innerWidth - document.documentElement.clientWidth : 0);
    let mode = 'ink', pending = false, fullWidth = 0;
    // A horizontal pan can leave only part of the article on screen.
    // Keep the controls on that part, even with the guides switched off.
    function dock() {
        const column = article.getBoundingClientRect(), bounds = main.getBoundingClientRect();
        const x = view?.offsetLeft ?? 0;
        const left = Math.max(column.left, x);
        const right = Math.min(column.right, x + (view?.width ?? innerWidth));
        const available = right - left - 10;
        note.hidden = fullWidth > available;
        tools.style.visibility = tools.offsetWidth > available ? 'hidden' : '';
        tools.style.left = fixedLeft((left + right) / 2) + 'px';
        tools.style.top = (view ? view.offsetTop + view.height : innerHeight) + 'px';
        layer.style.left = fixedLeft(column.left) + 'px';
        layer.style.top = bounds.top + 'px';
        layer.style.width = column.width + 'px';
        layer.style.height = main.clientHeight + 'px';
    }

    function position() {
        if (layer.hidden) return;
        const offset = heading.getBoundingClientRect().top - main.getBoundingClientRect().top;
        sheet.style.transform = 'translateY(' + offset + 'px)';
    }

    function refresh() {
        pending = false;
        // Recalculate the translated toolbar width when the text or layout changes.
        note.hidden = false;
        fullWidth = tools.offsetWidth;
        dock();
        layer.hidden = mode === 'off';
        sheet.replaceChildren();
        if (layer.hidden) return;
        const origin = heading.getBoundingClientRect().top;
        const boxes = collectPairs(article, heading, origin);
        const targets = mode === 'compare' ? designGaps(article, boxes) : null;
        const pairs = mode === 'box' ? boxes : boxes.map(([a, b]) => [a.last || a, b.first || b]);
        const ink = mode === 'box' ? [] : measureInk(pairs, origin);
        const fragment = document.createDocumentFragment();
        let last = -Infinity;
        pairs.forEach(([a, b], i) => {
            const [start, end] = mode === 'box' ? [a.bottom, b.top] : ink[i] || [];
            if (start == null || end == null || end < start) return;
            const center = (start + end) / 2;
            if (center - last < 15) return;
            last = center;
            const distance = Math.round((end - start) * 100) / 100;
            const estimate = mode !== 'box' && !(a.framed && b.framed);
            const band = document.createElement('div'), label = document.createElement('span');
            band.style.top = start + 'px';
            band.style.height = (end - start) + 'px';
            band.style.insetInlineStart = Math.min(a.inset, b.inset) + 'px';
            const target = targets ? Math.round(targets[i] * 10) / 10 + ' → ' : '';
            label.textContent = target + (estimate ? '≈' : '') + distance;
            band.append(label);
            fragment.append(band);
        });
        sheet.append(fragment);
        position();
    }

    function schedule() {
        if (!pending) requestAnimationFrame(refresh);
        pending = true;
    }

    function select(value) {
        mode = value;
        for (const button of tools.querySelectorAll('button')) {
            button.setAttribute('aria-pressed', button.dataset.mode === mode);
        }
        note.textContent = note.dataset[mode] || '';
        schedule();
    }
    for (const button of tools.querySelectorAll('button')) {
        button.addEventListener('click', () => select(button.dataset.mode));
    }

    view?.addEventListener('scroll', dock);
    view?.addEventListener('resize', dock);
    window.addEventListener('scroll', dock);
    new ResizeObserver(() => {
        main.style.setProperty('--ink-tools-height', tools.offsetHeight + 'px');
    }).observe(tools);
    const column = article.getBoundingClientRect(), left = view?.offsetLeft ?? 0;
    if (!location.hash && (column.left < left || column.right > left + (view?.width ?? innerWidth))
        && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
        main.scrollIntoView({inline: 'start', block: 'nearest', behavior: 'instant'});
    }
    main.addEventListener('scroll', position);
    window.addEventListener('resize', schedule);
    article.addEventListener('load', schedule, true);
    const observer = new ResizeObserver(schedule);
    observer.observe(article);
    observer.observe(heading);
    // 页尾补位会固定正文总高度，需要直接跟踪折叠项的尺寸。
    for (const details of article.querySelectorAll('details')) observer.observe(details);
    document.fonts.ready.then(schedule);
    select(mode);
}

const template = document.querySelector('article.prose template[data-ink-check]');
if (template) init(template.closest('article'), template);
