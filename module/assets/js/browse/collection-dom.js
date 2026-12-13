export const mainCollectionSelector = '[data-slot="main"][data-sortable="true"][data-sort-variant]';

// 只有栏目数据行携带 row-item.html 输出的 data-kind。普通控件也可以使用 data-list-item。
export const collectionRowSelector = ':scope > [data-list-item][data-kind]';

export function collectionEntry(row) {
    return row.matches('[data-list-entry]') ? row : row.querySelector(':scope > [data-list-entry]');
}

export function reorderCollectionRows(list, rows, sortedRows) {
    if (rows.every((row, index) => row === sortedRows[index])) return;

    const scrollTop = list.scrollTop;
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    // 按原有子节点的快照从末尾回填数据行，表头和固定控件始终留在原位。
    let next = null;
    let index = rows.length - 1;
    for (const child of Array.from(list.children).reverse()) {
        if (child === rows[index]) {
            const row = sortedRows[index--];
            if (row.nextElementSibling !== next) list.insertBefore(row, next);
            next = row;
        } else {
            next = child;
        }
    }
    if (focused && document.activeElement !== focused) focused.focus({ preventScroll: true });
    list.scrollTop = scrollTop;
}
