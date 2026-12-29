---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
url: "{{ .File.ContentBaseName | urlize }}/"
description: ""
layout: page-article-norss
draft: true
params:
  # icon: false # Use blank to reserve the icon space instead.
  slots: [breadcrumb]
---
