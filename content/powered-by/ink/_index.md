---
title: Typography and spacing
description: Choose one of five samples to check its typography and spacing.
layout: page-collection-directory-name-only
outputs: [HTML]
build:
  list: never
params:
  robots: noindex, follow
  slots: [breadcrumb, meta]
  default_sort: name-asc
cascade:
  layout: page-article-norss
  build:
    list: local
  params:
    slots: [breadcrumb, meta]
    robots: noindex, follow
---
