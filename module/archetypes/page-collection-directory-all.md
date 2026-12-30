---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
layout: page-collection-directory-all
params:
  # list_icons: true # Show icons in this list and its breadcrumb column.
  slots: [breadcrumb]
  aggregate: /articles
  # Add article references to the source section. Use refs: [] here to clear inherited references.
  # time_range: {start: "2025-01-01", end: "2026-01-01"}
---
