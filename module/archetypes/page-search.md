---
title: Search
layout: page-search
weight: 25
outputs: [HTML]
# Use build: {list: never} to hide the link or build: {render: never} to turn off search for this language.
params:
  icon: search
  robots: noindex, follow
  slots: []
  # Run shyc build to update the search index; Hugo alone does not update it.
  index:
    # layout: one layout or a list, e.g. [page-article-rss, page-article-norss].
    # source: rss follows this language's homepage feed and its item limit.
    # "**/*.html": recursive HTML match; "*.html": root files only.
    # Arrays form a union, e.g. ["p/", "docs/**/*.html"]. End directories with /.
    # Paths use the language output root, not content/. Directories match HTML recursively.
    # Recursive matches skip the output directories of other languages.
    source:
      layout: page-article-rss
    # Content scope: existing classes, IDs or attributes. Keep equal across languages.
    selector: ".page-content"
  labels:
    prompt: "Type to search this language."
    loading: "Searching…"
    count: "{count} results"
    empty: "No results."
    error: "Search is unavailable. Retry or reload the page."
    more: "More results"
    no_script: "Enable JavaScript to search."
---
