---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
layout: page-collection-products
# sites: {matrix: {languages: "**"}} # Publish this section in every language.
params:
  # list_icons: true # Show icons in this list and its breadcrumb column.
  # refs: ["/articles/sample/alpha"] # Omit to inherit the default language list, or set [] to clear it.
  slots: [breadcrumb]
  list_icon_file: product
  # Set params.offer on each product article (amount, currency and optional version).

cascade:
  - target: {kind: page}
    layout: page-article-rss
    params:
      slots: [breadcrumb, meta]
  - target: {kind: section}
    layout: page-collection-products
    params:
      slots: [breadcrumb]
---
