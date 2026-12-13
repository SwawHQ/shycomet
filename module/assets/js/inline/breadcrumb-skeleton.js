import { readActiveNavigationRoute } from '../browse/navigation-source.js';
import { createBreadcrumbColumn } from '../browse/breadcrumb-column.js';

try {
    const { columns } = readActiveNavigationRoute();
    if (columns.length) {
        document.currentScript.before(...columns.map(({ column }, index) => createBreadcrumbColumn(column, index)));
    } else {
        document.documentElement.removeAttribute('data-breadcrumb-pending');
    }
} catch (_) { }
