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

    // Split only uniform line boxes, never the contents of a frame.
    function lines(block) {
        const line = parseFloat(getComputedStyle(block.node).lineHeight);
        const count = (block.bottom - block.top) / line;
        if (!Number.isFinite(count) || Math.abs(count - Math.round(count)) > 0.01) return;
        for (let i = 1; i < Math.round(count); i++) {
            const y = block.top + i * line;
            pairs.push([{...block, top: y - line, bottom: y}, {...block, top: y, bottom: y + line}]);
        }
    }

    // Tight items can start with bare text before a nested list or another block.
    function leadingText(parent, first) {
        const range = document.createRange();
        range.setStart(parent.node, 0);
        range.setEndBefore(first);
        if (!range.toString().trim()) return;
        const line = parseFloat(getComputedStyle(parent.node).lineHeight);
        const height = range.getBoundingClientRect().bottom - origin - parent.top;
        return {...parent, bottom: parent.top + line * Math.round(height / line)};
    }

    function visit(node) {
        const block = box(node);
        if (block.top === block.bottom) return;
        if (node.matches('ul, ol, dl, li, dd, section, blockquote, details, .footnotes')) {
            // Closed details can still report non-zero rectangles for hidden content.
            const children = node.matches('details:not([open])')
                ? node.querySelectorAll(':scope > summary')
                : Array.from(node.children).filter(child => !getComputedStyle(child).display.startsWith('inline'));
            if (children.length) {
                const lead = node.matches('li, dd') && leadingText(block, children[0]);
                join(block, children, lead);
                return block;
            }
        }
        if (!block.framed && node.matches('p, li, dt, dd')) lines(block);
        return block;
    }

    function join(parent, children, lead) {
        let first = lead, previous = lead, spacers = [];
        if (lead) lines(lead);
        for (const node of children) {
            if (node.matches('.md-spacer')) {
                spacers.push(node);
                continue;
            }
            const current = visit(node);
            if (!current) continue;
            if (previous) pairs.push([previous, current, spacers]);
            first ||= current;
            previous = current;
            spacers = [];
        }
        // Keep the container for box mode, but measure ink at its visible children.
        if (parent && !parent.framed && first) {
            parent.first = first.first || first;
            parent.last = previous.last || previous;
        }
    }

    join(null, [heading, ...article.children]);
    return pairs.sort((a, b) => a[1].top - b[1].top);
}
