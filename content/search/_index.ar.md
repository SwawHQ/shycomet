---
title: بحث
layout: page-search
weight: 25
outputs: [HTML]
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
    # At the site root, ** also includes other language subdirectories.
    source:
      layout: page-article-rss
    # Content scope: existing classes, IDs or attributes. Keep equal across languages.
    selector: ".page-content"
  labels:
    prompt: "اكتب للبحث في محتوى هذه اللغة."
    loading: "جارٍ البحث…"
    count: "{count} نتيجة"
    empty: "لا توجد نتائج."
    error: "البحث غير متاح. أعد المحاولة أو حدّث الصفحة."
    more: "المزيد من النتائج"
    no_script: "فعّل JavaScript لاستخدام البحث."
---
