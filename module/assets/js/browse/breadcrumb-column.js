export function createBreadcrumbColumn(path, index) {
    const column = document.createElement('nav');
    column.className = 'page-column breadcrumb-column';
    column.dataset.breadcrumbColumn = String(index + 1);
    column.dataset.breadcrumbColumnPath = path;
    column.setAttribute('aria-hidden', 'true');
    return column;
}
