---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
layout: page-collection-directory
# sites: {matrix: {languages: "**"}} # Publish this section in every language.
params:
  # refs: ["/articles/sample/alpha"] # Omit to inherit the default language list, or set [] to clear it.
  slots: [breadcrumb]
  default_sort: name-asc

cascade:
  - target: {kind: page}
    layout: page-article-rss
    params:
      slots: [breadcrumb, meta]
  - target: {kind: section}
    layout: page-collection-directory
    params:
      slots: [breadcrumb]
---
