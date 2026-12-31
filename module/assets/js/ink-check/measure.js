// At high pixel densities the rasterized edge can differ from the font metrics.
// Draw only the local text run. No page capture or external image is needed.
function measureRun(ctx, text, scale) {
    const m = ctx.measureText(text);
    const metrics = {up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent};
    if (scale === 1) return metrics;

    const width = Math.ceil((m.width + 8) * scale);
    const baseline = Math.ceil((Math.max(m.fontBoundingBoxAscent || 0, metrics.up) + 8) * scale);
    const height = 2 * baseline;
    if (!Number.isFinite(height) || width * height > 2_000_000) return metrics;
    const {canvas, font} = ctx;
    if (canvas.width < width) canvas.width = width;
    if (canvas.height < height) canvas.height = height;
    ctx.font = font;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width / scale, height / scale);
    ctx.fillText(text, 2, baseline / scale);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    // Ignore antialiasing below about 10% opacity.
    let first = 3, last = pixels.length - 1;
    while (first < pixels.length && pixels[first] < 25) first += 4;
    while (last > 0 && pixels[last] < 25) last -= 4;
    if (first > last) return metrics;
    return {
        up: (baseline - Math.floor(first / (4 * width))) / scale,
        down: (Math.floor(last / (4 * width)) + 1 - baseline) / scale
    };
}

function eachLine(text, emit) {
    const range = document.createRange();
    range.selectNodeContents(text);
    const boxes = range.getClientRects();
    if (!boxes.length) return;
    if (boxes.length === 1) return emit(text.data, boxes[0]);

    // Use the actual line breaks, including those chosen by the browser.
    let offset = 0, rect, run = '';
    for (const char of text.data) {
        range.setStart(text, offset);
        offset += char.length;
        range.setEnd(text, offset);
        const part = range.getClientRects()[0];
        if (!part?.width) continue;
        if (rect && Math.abs(part.top - rect.top) > 1) {
            emit(run, rect);
            run = '';
        }
        rect = part;
        run += char;
    }
    if (rect) emit(run, rect);
}

export function measureInk(pairs, origin) {
    const ctx = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
    if (!ctx) return [];
    const scale = window.devicePixelRatio || 1;
    const snap = x => Math.round(x * scale) / scale;
    const offsets = new Map(), metrics = new Map(), blocks = new Map();

    // The empty inline block sits on the baseline. Keep it outside the real article.
    const probe = document.createElement('div'), dot = document.createElement('span');
    probe.className = 'ink-probe';
    probe.append('Hg 正文', dot);
    document.body.append(probe);
    const sample = document.createRange();
    sample.selectNodeContents(probe.firstChild);

    function runs(node) {
        if (blocks.has(node)) return blocks.get(node);
        const lines = [];
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const text = walker.currentNode;
            if (!text.data.trim()) continue;
            const css = getComputedStyle(text.parentElement);
            const font = [css.fontStyle, css.fontWeight, css.fontSize, css.fontFamily].join(' ');
            ctx.font = font;
            if (!offsets.has(font)) {
                probe.style.font = font;
                probe.style.lineHeight = css.lineHeight;
                offsets.set(font, dot.getBoundingClientRect().top - sample.getBoundingClientRect().top);
            }
            eachLine(text, (run, rect) => {
                if (!run.trim() || !rect.width) return;
                const baseline = snap(rect.top - origin + offsets.get(font));
                const key = font + '\n' + run;
                if (!metrics.has(key)) metrics.set(key, measureRun(ctx, run, scale));
                const {up, down} = metrics.get(key);
                if (Number.isFinite(up)) lines.push({
                    mid: rect.top + rect.height / 2 - origin,
                    top: baseline - up, bottom: baseline + down
                });
            });
        }
        const bounds = node.getBoundingClientRect();
        for (const el of node.querySelectorAll('code:not(pre code), input[type=checkbox]')) {
            for (const rect of el.getClientRects()) {
                if (rect.right <= bounds.left || rect.left >= bounds.right) continue;
                lines.push({
                    mid: rect.top + rect.height / 2 - origin,
                    top: snap(rect.top - origin), bottom: snap(rect.bottom - origin)
                });
            }
        }
        blocks.set(node, lines);
        return lines;
    }

    function edge(block, first) {
        if (block.framed) return snap(first ? block.top : block.bottom);
        const lines = runs(block.node).filter(line => line.mid >= block.top && line.mid < block.bottom);
        if (!lines.length) return null;
        return first ? Math.min(...lines.map(r => r.top)) : Math.max(...lines.map(r => r.bottom));
    }

    try {
        return pairs.map(([a, b]) => [edge(a, false), edge(b, true)]);
    } finally {
        probe.remove();
    }
}

// Resolve the declared spacing tokens, independently of used margins and measured edges.
export function designGaps(article, pairs) {
    const probe = document.createElement('div');
    probe.className = 'ink-probe';
    document.body.append(probe);
    const lengths = new Map([['', 0]]);
    function value(node, name = '--flow-gap') {
        const token = getComputedStyle(node).getPropertyValue(name).trim();
        if (!lengths.has(token)) {
            probe.style.paddingTop = token;
            lengths.set(token, parseFloat(getComputedStyle(probe).paddingTop));
        }
        return lengths.get(token);
    }

    try {
        const edge = value(article, '--prose-edge-compensation');
        const paragraph = block => !block.framed && block.node.matches('p:not(.md-caption)');
        return pairs.map(([a, b, spacers]) => {
            // Adjacent text paragraphs use their own line height, including inside quotes.
            if (a.node === b.node || (!spacers.length && paragraph(a) && paragraph(b))) {
                const style = getComputedStyle(b.node);
                const leading = parseFloat(style.lineHeight) - parseFloat(style.fontSize);
                return a.node === b.node ? leading : leading + value(b.node);
            }
            if (b.node.matches('.md-caption')) return edge;
            // A definition or section can expose the margins of its nested blocks.
            // Adjacent margins collapse, while explicit spacers add to the gap.
            const tail = a.last && a.node.matches('dd, section') ? value(a.node.lastElementChild, '--flow-tail') : 0;
            let head = 0;
            if (b.node.matches('dd, section')) {
                if (b.first && b.first.node !== b.node) head = value(b.node.firstElementChild);
            } else if (!b.node.matches('dt')) {
                head = value(b.node);
            }
            return 2 * edge + Math.max(tail, head) + spacers.reduce((sum, node) => sum + value(node), 0);
        });
    } finally {
        probe.remove();
    }
}
