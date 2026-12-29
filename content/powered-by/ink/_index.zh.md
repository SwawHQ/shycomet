---
title: 排版与留白检查
description: 从五组样张中选择要检查的排版。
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
