// A fragment may supply only passive SVG shapes. Keep drawing attributes and IDs
// inside its sprite, and never resolve a downloaded <use> against the host page.
const shapes = new Set(['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline']);
const drawing = /^(?:d|points|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|opacity|fill-rule|fill-opacity|stroke-(?:width|linecap|linejoin|miterlimit|dasharray|dashoffset|opacity)|transform)$/;
const paint = /^(?:[a-z]+|#[a-f\d]{3,8}|rgba?\([\d.,%+\s/-]+\)|var\(--icon-[\w-]+\))$/i;

export function scopeColumnIcons(list, hash, invalid) {
    const sprite = list.querySelector(':scope > div[data-list-header] > span[data-item-field="name"] > svg.icon-sprite-root');
    const ids = new Set();
    // Use the path hash already checked by breadcrumbResource. Scope once on
    // the inert template so sorting and route changes clone the same local IDs.
    const prefix = `column-${hash}-`;
    if (sprite) {
        for (const attr of sprite.attributes) {
            if (!['class', 'width', 'height', 'aria-hidden', 'focusable'].includes(attr.name)) invalid();
        }
        for (const node of sprite.querySelectorAll('*')) {
            const symbol = node.parentElement === sprite;
            if (symbol ? node.localName !== 'symbol' : !shapes.has(node.localName)) invalid();
            // Snapshot the live attributes so removal cannot skip the next security check.
            for (const attr of [...node.attributes]) {
                const { name, value } = attr;
                if (symbol && (name === 'id' || name === 'viewBox')) continue;
                if (drawing.test(name) || (name === 'vector-effect' && value === 'non-scaling-stroke')) continue;
                if ((name === 'fill' || name === 'stroke') && paint.test(value)) continue;
                if (attr.namespaceURI || /^on|^(?:style|href|src|id)$/i.test(name) || /url\s*\(/i.test(value)) invalid();
                console.warn('Ignoring unsupported SVG attribute', node.closest('symbol').id.replace(prefix, ''), name);
                node.removeAttributeNode(attr);
            }
            if (symbol) {
                if (!/^icon-[a-z0-9_-]+$/.test(node.id) || ids.has(node.id)) invalid();
                ids.add(node.id);
                node.id = prefix + node.id;
            }
        }
    }
    for (const use of list.querySelectorAll('use')) {
        const href = use.getAttribute('href');
        if (!href?.startsWith('#') || !ids.has(href.slice(1))) invalid();
        use.setAttribute('href', '#' + prefix + href.slice(1));
    }
    return sprite;
}
