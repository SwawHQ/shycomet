---
title: 08 栏目和文章图标怎么改？
date: 2026-11-17
lastmod: 2026-12-29
url: p/item-icons/
description: 为条目设置图标，并设置栏目的默认图标。
---

## 显示或隐藏整列图标

参考站在各语言首页的 `cascade` 中关闭了列表图标。要让某个栏目显示图标，在它的 `_index*.md` 的 `params` 中设置 `list_icons: true`。该栏目作为主列或面包屑列时都使用这个设置。

要为下级栏目统一设置，在首页或上级栏目的 `cascade` 中添加或修改对应的规则。

```yaml
cascade:
  - target: {kind: section}
    params:
      list_icons: false
```

未设置时，主题默认显示列表图标。这个开关不影响第一列导航入口和图片墙卡片。

## 设置单个条目

在文章的 `index*.md` 或栏目的 `_index*.md` 中编辑 `params.icon`。列表开启图标时，省略此项会使用列表默认图标。设为 `false` 会让文字前移，设为 `blank` 会用透明图标占位，保持文字对齐。

内联 SVG 使用图标名，例如 `icon: folder`。字符使用 `icon: {text: "©"}`，图片使用 `icon: {image: "0.webp"}`。

要增改内联图标，将 Module 的 `assets/site/inline-icons.toml` 完整复制到站点同路径，编辑对应的 `[icons.folder]` 等条目。页面和面包屑列各自内嵌用到的图标。文件开头的 `max_icon_bytes` 默认限制每个完整的 `<symbol>` 在压缩前不超过 1024 字节。较大或需要渐变、滤镜的图标建议使用独立图片。

例如，在产品栏目的 `content/products/_index.zh.md` 中设置自身图标和列表默认图标。

```yaml
layout: page-collection-directory
params:
  icon: product
  list_icons: true
  list_icon_folder: folder
  list_icon_file: product
```

`icon` 设置产品栏目自身的图标。`list_icon_folder` 和 `list_icon_file` 分别设置列表中子栏目和文章的默认图标。两者沿当前列表的真实祖先继承，最终默认为 `folder` 和 `file`。

图片先查声明页面的页面包，再查全站 `assets/`。例如 `icon: {image: "badge.webp"}` 使用页面包图片，`icon: {image: "site/favicon.link.svg"}` 使用全站资源；`./badge.webp` 只查页面包。图片默认值从声明目录解析后再继承，不会改为读取子目录的同名图片。

需要单色图标跟随外观时，使用 `icon: {image: "site/favicon.link.svg", monochrome: true}`。浅色显示黑色，深色显示白色；适合透明背景的单色图形，多色细节会合并。省略 `monochrome` 时保留原色。此设置不改变共用该文件的 favicon 或正文图片。

`aggregate` 只选择成员，不继承来源栏目的图标设置。`products-all` 与 `products` 是兄弟入口，需要分别声明列表默认图标；普通文章只设置自身 `icon`。

## 检查结果

运行 `shyc server`，查看目标条目和子条目，再切换浅色、深色外观检查图标。
