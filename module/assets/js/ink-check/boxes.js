// Measure line and block edges relative to the same scrolling origin.
export function collectPairs(article, heading, origin) {
    const pairs = [];
    const column = article.getBoundingClientRect();
    const rtl = getComputedStyle(article).direction === 'rtl';

    function box(node) {
        const rect = node.getBoundingClientRect();
        return {
            node,
            top: rect.top - origin,
            bottom: rect.bottom - origin,
            inset: rtl ? column.right - rect.right : rect.left - column.left,
            framed: node.matches('pre, .highlight, blockquote, table, img, figure, hr, p:has(img:not(.md-inline-image))')
        };
    }

    function join(children) {
        let previous;
        for (const node of children) {
            if (node.matches('.md-spacer')) continue;
            const current = box(node);
            if (current.top === current.bottom) continue;
            if (previous) pairs.push([previous, current]);
            previous = current;
        }
    }

    // The footnote container has no visible edge. Its rule and list do.
    join([heading, ...Array.from(article.children).flatMap(node =>
        node.matches('.footnotes') ? [...node.children] : [node])]);
    for (const node of article.querySelectorAll('ul, ol, dl, blockquote, details[open]')) {
        join(node.children);
    }
    for (const item of article.querySelectorAll('li')) {
        const children = item.querySelectorAll(':scope > :is(p, ul, ol, pre, blockquote, .highlight, table)');
        join(children);
        const first = children[0];
        // A tight list has a text run before the sublist, without a wrapping <p>.
        if (!first?.matches('ul, ol')) continue;
        const range = document.createRange();
        range.setStart(item, 0);
        range.setEndBefore(first);
        if (!range.toString().trim()) continue;
        const line = parseFloat(getComputedStyle(item).lineHeight);
        const parent = box(item);
        const height = range.getBoundingClientRect().bottom - origin - parent.top;
        parent.bottom = parent.top + line * Math.round(height / line);
        pairs.push([parent, box(first)]);
    }

    // Only split plain text lines. Inline formatting can change individual line heights.
    for (const node of article.querySelectorAll('p, li, dt, dd')) {
        if (node.querySelector(':not(br)')) continue;
        const block = box(node);
        const line = parseFloat(getComputedStyle(node).lineHeight);
        const count = (block.bottom - block.top) / line;
        if (!Number.isFinite(count) || Math.abs(count - Math.round(count)) > 0.01) continue;
        for (let i = 1; i < Math.round(count); i++) {
            const y = block.top + i * line;
            pairs.push([{...block, top: y - line, bottom: y}, {...block, top: y, bottom: y + line}]);
        }
    }
    return pairs.sort((a, b) => a[1].top - b[1].top);
}
