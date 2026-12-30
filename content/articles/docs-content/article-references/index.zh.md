---
title: 02 怎么在多栏目引用文章？
date: 2026-11-17
lastmod: 2026-11-24
url: p/article-references/
description: 在目标栏目引用已有文章，正文只维护一份。
---

通过栏目文章引用，可以把同一篇文章加入多个分类。

## 添加引用

1. 按[创建栏目](/zh/p/directories/)准备目标栏目，例如 `content/articles/notes/`。
2. 在目标栏目的 `_index.md` 中设置 `params.refs`。如果已有 `params`，在其中添加 `refs` 即可。
3. 保存后运行 `shyc server`，打开目标栏目。

```yaml
params:
  refs:
    - /articles/product-info/shycomet
    - /articles/docs-content/article-references
```

已有 `refs` 时，在原列表中添加路径。内容路径省略语言、域名和文件扩展名。上例中第一条引用对应的中文文件是 `content/articles/product-info/shycomet/index.zh.md`。

栏目通过 `params.aggregate` 汇总文章时，把引用添加到它指向的来源栏目。

## 多语言栏目

各语言只显示本语言已有的文章。若要让所有语言共用一个栏目，在 `_index.md` 顶层添加 `sites: {matrix: {languages: "**"}}`。没有单独译文的语言会共用标题和正文。

栏目译文沿用默认语言的引用列表。要为中文单独设置，可在 `_index.zh.md` 的 `params` 下填写 `refs` 替换整组引用，或写 `refs: []` 清空引用。只有中文的栏目也可以直接在 `_index.zh.md` 中填写。

## 检查结果

在中文目标栏目中打开引用，确认进入原文章，面包屑列显示本次浏览来源。

原文移动后，更新引用路径。保留原文的 `url` 可保持发布网址。含引用的栏目及其祖先使用 `build.list: always` 或 `local`，以便列出内容。

多个子栏目引用同一篇文章时，汇总列表和 RSS 各收录一次。产品展示见[收录产品](/zh/p/products/)。
