---
title: RSS：怎么提供文章订阅？
date: 2026-11-17
lastmod: 2026-12-13
url: p/rss-subscriptions/
description: 启用全站和栏目订阅，选择订阅中的文章。
---

## 启用订阅输出

编辑 `hugo.toml` 中已有的 `[outputs]`，为首页和栏目保留 `RSS`。例如：

```toml
[outputs]
page = ["HTML"]
section = ["HTML", "RSS"]
home = ["HTML", "RSS", "LLMS"]
```

保留本站使用的其他输出。单个栏目已声明 `outputs` 时，在该栏目的 `_index*.md` 中加入 `RSS`；设为 `outputs: [HTML]` 可关闭该栏目的订阅。

## 选择文章

参考站在各语言首页的 `cascade` 中为普通页面设置 `layout: page-article-rss`。栏目可以覆盖这个默认布局。要让关于页等说明页面退出订阅，在单页中设置 `layout: page-article-norss`。两种布局的正文呈现相同。

首页订阅从当前语言可列出的文章中，选取使用 `page-article-rss` 且生成 HTML 的文章。栏目订阅按同样的条件筛选下级文章和栏目文章引用。同一篇正文在同一订阅中出现一次。

订阅按文章日期从新到旧排列。参考站每份订阅最多保留最新 100 篇。要调整条数，修改 `hugo.toml` 中已有的设置。

```toml
[services.rss]
limit = 100
```

参考站的搜索按布局收录文章，较早的文章仍可搜到。要让[搜索范围](/zh/p/search-scope/)跟随首页订阅，在搜索页的 `params.index` 中设置 `source: rss`。

## 提供订阅入口

编辑各语言的 `content/rss/index*.md`，在正文使用以下短代码显示当前语言的全站订阅地址：

```text
{{</* rss-link */>}}
```

栏目订阅地址为栏目网址加 `index.xml`，例如 `/zh/articles/index.xml`。删除订阅说明页后，订阅输出仍由上述配置控制。

## 检查结果

运行 `shyc build`，打开订阅地址，确认文章标题和链接正确。将地址加入 RSS 阅读器，检查是否出现预期文章。
