---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
layout: page-collection-wall
# sites: {matrix: {languages: "**"}} # Publish this section in every language.
params:
  # list_icons: true # Applies to the breadcrumb column. Cards keep their folder markers.
  # refs: ["/articles/sample/alpha"] # Omit to inherit the default language list, or set [] to clear it.
  slots: [breadcrumb]
  wall:
    size: {width: 300, height: 125}
    details: title
    scroll: horizontal
---
