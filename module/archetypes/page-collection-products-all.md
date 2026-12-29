---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
layout: page-collection-products-all
params:
  # list_icons: true # Show icons in this list and its breadcrumb column.
  slots: [breadcrumb]
  aggregate: /products
  list_icon_file: product
---
