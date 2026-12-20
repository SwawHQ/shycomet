import { breadcrumbResource, requestBreadcrumbText, warmBreadcrumb } from '../browse/breadcrumb-request.js';
import { readNavigation, readActiveNavigationRoute } from '../browse/navigation-source.js';

if (document.documentElement.dataset.hasBreadcrumbColumns === 'true') {
    document.documentElement.setAttribute('data-breadcrumb-pending', 'true');
    const navigation = readNavigation();
    for (const { column } of readActiveNavigationRoute().columns) {
        try {
            // Keep the result, including a failure, for the controller to consume once.
            const resource = breadcrumbResource(navigation, column);
            if (resource) requestBreadcrumbText(new URL(resource, window.location.href)).catch(() => {});
        } catch (_) { }
    }
}

// Only a controlling worker can reuse a revalidated column across documents.
if (navigator.serviceWorker?.controller) {
    const target = document.querySelector('meta[name="warm-column"]')?.content;
    if (target) warmBreadcrumb(target).catch(() => {});
}
