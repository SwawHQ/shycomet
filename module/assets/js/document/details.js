// 收起靠近页尾的折叠项时，保留当前滚动位置所需的最小正文高度。
function pinDetails(prose) {
    const main = prose.closest('main');
    let heldAt = 0, floor = 0;

    function release() {
        heldAt = 0;
        prose.style.removeProperty('--details-floor');
    }

    prose.addEventListener('click', event => {
        const summary = event.target.closest('details[open] > summary');
        if (!summary || !main.scrollTop || event.target.closest('a, button, input, select, textarea')) return;
        const free = main.scrollHeight - main.clientHeight - main.scrollTop;
        if (free >= summary.parentElement.getBoundingClientRect().height - summary.getBoundingClientRect().height) return;
        heldAt = main.scrollTop;
        floor = prose.getBoundingClientRect().height - free;
        prose.style.setProperty('--details-floor', floor + 'px');
    });

    // 向上阅读时逐步释放补位，避免再次滚到空白处。
    main.addEventListener('scroll', () => {
        const top = main.scrollTop;
        if (!heldAt || top >= heldAt) return;
        if (top <= 0 || prose.getBoundingClientRect().height > floor + 0.1) return release();
        floor -= heldAt - top;
        heldAt = top;
        prose.style.setProperty('--details-floor', floor + 'px');
    });
    window.addEventListener('resize', release);
}

const prose = document.querySelector('main .prose');
if (prose) pinDetails(prose);
