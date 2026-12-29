---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
layout: page-collection-wall-all
params:
  # list_icons: true # Applies to the breadcrumb column. Cards keep their folder markers.
  slots: [breadcrumb]
  aggregate: /articles
  wall:
    size: {width: 300, height: 125}
    details: title
    scroll: horizontal
---
