import {
    buildBreadcrumbRowHref,
    buildBreadcrumbSortToggleHref,
    getBreadcrumbSortState,
    readRequestedSortState,
} from './breadcrumb-links.js';
import { sortItemsRows } from './collection-items.js';
import { normalizePathname } from './navigation-state.js';
import { initAutoScrollbar } from './auto-scrollbar.js';
import { readCollectionSortCopy, formatSortAction } from './collection-sort-copy.js';
import { createBreadcrumbColumn } from './breadcrumb-column.js';
import { setCurrent } from '../item.js';

export function readBreadcrumbRows(payload) {
    const state = getBreadcrumbSortState(payload);
    // Hugo 已按默认顺序生成片段。首次填充和后续刷新共用同一份排序规则。
    const rows = state && state.sortToken !== payload.defaultSort
        ? sortItemsRows(payload.rows, state.sortVariant, payload.logicalPath, state.defaultSort).rows
        : payload.rows;
    return { rows, state, linkState: state || readRequestedSortState(payload, '', '') };
}

export function updateBreadcrumbColumnHeader(header, source, state, lineageLogicalPath) {
    const copy = readCollectionSortCopy();
    const toggle = header.querySelector('[data-breadcrumb-sort-toggle]');
    toggle.href = buildBreadcrumbSortToggleHref(source, window.location.href, lineageLogicalPath);
    const fieldLabel = copy.fields[state.field] || state.field;
    const actionLabel = formatSortAction(copy, state.field, state.order === 'asc' ? 'desc' : 'asc');
    toggle.title = actionLabel;
    toggle.setAttribute('aria-label', actionLabel);
    toggle.querySelector('.breadcrumb-sort-label').textContent = fieldLabel;
    toggle.querySelector('[data-sort-indicator]').textContent = state.order === 'asc' ? '↓' : '↑';
}

export function renderBreadcrumbColumn(column, payload, { selectedPathname = '', lineageLogicalPath = '' } = {}) {
    if (!(column instanceof Element) || !payload?.template) return;
    // Clone only the validated contents. Keep the live scroll column and the cached source intact.
    const source = payload.template.content.firstElementChild;
    const range = source.ownerDocument.createRange();
    range.selectNodeContents(source);
    const list = range.cloneContents();
    const elements = [...list.querySelectorAll('[data-list-item]')];
    const { rows, state, linkState } = readBreadcrumbRows(payload);
    for (const row of rows) {
        const link = elements[row._originalIndex];
        link.href = buildBreadcrumbRowHref(row, payload, linkState);
        const current = selectedPathname && normalizePathname(new URL(row.href, window.location.origin).pathname) === selectedPathname;
        setCurrent(link, current);
        if (rows !== payload.rows) list.appendChild(link);
    }
    if (state) updateBreadcrumbColumnHeader(list.querySelector('[data-list-header]'), payload, state, lineageLogicalPath);
    column.removeAttribute('data-breadcrumb-failed');
    column.dataset.breadcrumbColumnPath = payload.logicalPath;
    column.dataset.sortVariant = payload.sortVariant;
    column.dataset.defaultSort = payload.defaultSort;
    column.dataset.breadcrumbCollectionHref = payload.href;
    column.setAttribute('aria-label', `${column.dataset.breadcrumbColumn} · ${payload.label}`);
    initAutoScrollbar(column);
    column.classList.add('item-list', 'item-list--breadcrumb-column');
    column.replaceChildren(list);
    column.removeAttribute('aria-hidden');
    column.tabIndex = 0;
}

export function fillBreadcrumbColumn(column, model, error = '', lineageLogicalPath = '') {
    column.dataset.breadcrumbColumnPath = model.key;
    column.toggleAttribute('data-breadcrumb-failed', !model.payload);
    if (!model.payload) {
        column.classList.remove('item-list', 'item-list--breadcrumb-column');
        delete column.dataset.breadcrumbCollectionHref;
        delete column.dataset.sortVariant;
        delete column.dataset.defaultSort;
        const message = document.createElement('p');
        message.setAttribute('role', 'status');
        message.textContent = error;
        column.replaceChildren(message);
        column.setAttribute('aria-label', `${column.dataset.breadcrumbColumn} · ${model.key}`);
        column.removeAttribute('aria-hidden');
        return;
    }
    const selectedPathname = normalizePathname(new URL(model.selected, window.location.origin).pathname);
    renderBreadcrumbColumn(column, model.payload, { selectedPathname, lineageLogicalPath });
}

export function prepareBreadcrumbColumns(models) {
    const shell = document.querySelector('.page-shell');
    const main = shell.querySelector(':scope > main');
    // Keep the reserved scroll containers attached. Replacing them resets the
    // horizontal canvas in WebKit even when the new columns have identical sizes.
    const columns = shell.querySelectorAll(':scope > [data-breadcrumb-column]');
    const slots = models.map((model, index) => {
        const column = columns[index];
        if (!column) {
            const added = createBreadcrumbColumn(model.key, index);
            shell.insertBefore(added, main);
            return added;
        }
        if (column.dataset.breadcrumbColumnPath !== model.key) {
            column.classList.remove('item-list', 'item-list--breadcrumb-column');
            column.replaceChildren();
            column.removeAttribute('tabindex');
            column.removeAttribute('aria-label');
            column.setAttribute('aria-hidden', 'true');
            column.removeAttribute('data-breadcrumb-failed');
            delete column.dataset.breadcrumbCollectionHref;
            delete column.dataset.sortVariant;
            delete column.dataset.defaultSort;
            column.dataset.breadcrumbColumnPath = model.key;
        }
        return column;
    });
    for (let index = models.length; index < columns.length; index++) columns[index].remove();
    return slots;
}
