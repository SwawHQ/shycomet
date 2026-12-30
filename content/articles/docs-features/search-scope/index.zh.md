---
title: 搜索：怎么设置搜索范围？
date: 2026-11-17
lastmod: 2026-12-29
url: p/search-scope/
description: 选择搜索收录的页面和正文范围，并重新生成索引。
---

## 选择页面范围

打开各语言的 `content/search/_index*.md`，修改已有的 `params.index`。参考站按页面布局收录文章。

```yaml
params:
  index:
    source:
      layout: page-article-rss
    selector: ".page-content"
```

搜索从当前语言可列出且生成 HTML 的普通页面中，选取使用指定布局的页面。继承的布局也生效。即使关闭 RSS 或限制订阅条数，按布局收录的范围也保持不变。

通过 `source` 选择布局、[首页订阅](/zh/p/rss-subscriptions/)或发布路径。

| source 示例 | 收录范围 |
| --- | --- |
| `{layout: [page-article-rss, page-article-norss]}` | 当前语言中使用这两种布局的页面 |
| `rss` | 当前语言首页订阅的实际条目，遵循订阅条数限制 |
| `"p/"` | 当前语言发布根目录下 `p/` 中的全部 HTML |
| `"*.html"` | 当前语言发布根目录直属的 HTML |
| `"**/*.html"` | 从当前语言发布根目录递归查找 HTML |
| `["p/", "notes/**/*.html"]` | 合并多个目录或匹配规则 |

路径相对当前语言的发布根目录。例如，中文的 `"p/"` 对应 `/zh/p/`。递归匹配会跳过其他语言的发布目录。

`noindex` 和 sitemap 排除设置不影响站内搜索。要排除某些页面，请调整搜索范围。

## 选择页面中的内容

`selector` 指定提取哪些 HTML 内容。参考站使用 `.page-content`，收录主内容列中的标题和正文，排除导航和文档辅助列。使用现有的 class、id 或属性选择器，各语言保持相同值。

## 隐藏搜索入口或关闭搜索

在对应语言搜索页的前言中设置 `build`，然后重新构建。以 `content/search/_index.zh.md` 为例。

- `build: {list: never}` 隐藏中文根导航中的搜索入口。直接打开中文搜索页，仍可在根导航列顶部输入关键词。
- `build: {render: never}` 关闭中文搜索页和中文索引。其他语言仍按各自的设置收录页面。

关闭所有语言的搜索后，构建会跳过 Pagefind。

## 重新生成索引

在站点根目录运行：

```text
shyc build   #构建页面和搜索索引
shyc server  #启动本地预览并建立搜索索引
```

预览中修改内容后，重启 `shyc server` 更新搜索索引。复用预览目录时会保留旧文件。核对停用效果或正式发布时，请使用空的输出目录完整构建。

## 减少搜索片段文件

在 `assets/deploy/settings.toml` 的 `[pagefind]` 下设置 `max_fragments`。默认值 `0` 表示每个收录页面生成一个片段文件。设为正数时，Pagefind 按语言分别限制片段文件数，收录范围不变。

部署文件数接近平台上限时，可先按每个片段容纳 10～20 页估算。例如，某种语言收录 1 万页时可试 `1000`，收录 10 万页时可试 `5000`。

显示搜索结果时，浏览器会下载命中页面所在的整个片段。短文较多时可以调低上限，进一步减少文件数。长文较多时，建议保留 `0` 或调高上限。调整后，试搜一个能命中多个栏目的词，比较首批结果的下载量和显示时间。

临时测试可用环境变量 [`PAGEFIND_MAX_FRAGMENTS`](https://pagefind.app/docs/config-options/#max-fragments) 覆盖站点设置。shyc 不读取其他 Pagefind 环境变量。

## 检查结果

打开每种语言的搜索页，搜索一篇应被收录的文章，再检查一篇应被排除的页面。确认结果指向当前语言的正确文章。

新增搜索语言时，从参考站复制对应搜索页面，保留 `layout: page-search`、`outputs: [HTML]`、图标和提示文案，再修改译文。
