---
title: فحص التنسيق والمسافات
description: اختر نموذجًا من بين خمسة نماذج لفحص التنسيق والمسافات.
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
