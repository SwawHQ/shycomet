---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
layout: page-collection-directory-name-only
# sites: {matrix: {languages: "**"}} # Publish this section in every language.
params:
  # list_icons: true # Show icons in this list and its breadcrumb column.
  # refs: ["/articles/sample/alpha"] # Omit to inherit the default language list, or set [] to clear it.
  slots: [breadcrumb]
  default_sort: name-asc
---
