import { readAnchor } from '../browse/navigation-state.contract.js';
import { setCurrent } from '../item.js';

const content = document.querySelector('.page-content');

if (content) {
    // 阅读进度取决于正文中的锚点顺序，章节链接放在哪一列都一样。
    const links = new Map(Array.from(document.querySelectorAll('a.document-toc[href]'),
        link => [readAnchor(link.hash), link]));
    const headings = [...content.querySelectorAll('[id]')].filter(heading => links.has(heading.id));
    let current;
    let pending = false;

    function update() {
        pending = false;
        const top = content.getBoundingClientRect().top + 24;
        let target;
        for (const heading of headings) {
            if (heading.getBoundingClientRect().top <= top) target = heading;
        }
        if (content.scrollTop > 0 && content.scrollHeight - content.scrollTop - content.clientHeight <= 1) {
            target = headings.at(-1);
        }
        const next = links.get(target?.id);
        if (next === current) return;
        if (current) setCurrent(current, false);
        if (next) setCurrent(next, true, 'location');
        current = next;
    }

    function schedule() {
        if (pending) return;
        pending = true;
        requestAnimationFrame(update);
    }

    window.addEventListener('pageshow', schedule);
    window.addEventListener('hashchange', schedule);
    content.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = new ResizeObserver(schedule);
    for (const block of content.querySelectorAll('.document-heading, .article')) observer.observe(block);
    schedule();
}
