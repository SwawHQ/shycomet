---
title: 04 怎么选择列表显示方式？
date: 2026-11-06
lastmod: 2026-12-13
url: p/collection-lists/
description: 选择普通列表或名称列表，按需要进入汇总和产品教程。
---

## 修改栏目布局

打开目标栏目的 `_index*.md`，修改 `layout`。保留页面标题和已有参数。

| 想显示什么 | layout 或教程 |
| --- | --- |
| 名称、更新时间、数量或大小 | `page-collection-directory` |
| 只显示名称和图标 | `page-collection-directory-name-only` |
| 汇总下级文章 | [文章汇总](/zh/p/aggregate-list/) |
| 产品名称和价格 | [产品展示](/zh/p/products/) |
| 图片封面 | [图片墙](/zh/p/image-wall/) |

## 只显示名称

例如，在已有栏目中修改：

```yaml
layout: page-collection-directory-name-only
```

名称列表显示直属子栏目、文章和引用，默认按名称升序排列。同名条目按网址排序。点击名称列头可切换升序和降序。普通文章沿用文章布局。

例如，产品按地区、商家分栏时，可在产品根栏目和各地区栏目使用名称列表，在商家栏目使用[产品列表](/zh/p/products/)。这样，地区和商家的顺序只取决于名称和网址，可减少更新产品时需要重新部署的详情页。

若读者还要按数量或更新时间排序，请用普通列表。`default_sort: name-asc` 只设置初始顺序。

## 检查结果

运行 `shyc server`，打开栏目，确认条目仍可访问且列内容已改变。栏目正文显示在列表之后。

后续设置：[默认排序](/zh/p/list-sorting/) · [文章日期](/zh/p/article-dates/) · [条目图标](/zh/p/item-icons/)。
