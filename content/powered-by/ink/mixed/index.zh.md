---
title: 05 块混排、折叠与脚注
description: 排版与留白检查 · 05 块混排、折叠与脚注
url: powered-by/ink/mixed/
---

## 列表与块交错 {#mixed}

- 检查第一条记录。
- 检查下一条记录。

```
status = "ready"
```

1. 看代码之后的第一项。
2. 看最后一项与下方图框的间距。

{{< asset src="site/apple-touch-icon.png" alt="列表与表格之间的图片" width="96" height="96" >}}

| 状态 | 说明 |
| --- | --- |
| 公开 | 可阅读 |

- [x] 已经核对表格。
- [ ] 继续查阅引用。

> 翻过一页，再寻找下一个地名。

地名
: 用来标记地图上的位置。

### 列表项内部的块

1. 先在记录里写下地名。

   ```toml
   place = "渡口"
   ```

   这是代码后的续段。

2. 从笔记中摘录一句。

   > 树影落在书页上。

   引用之后继续这一项。

3. 最后一项回到普通文字。

## 独立内容块相邻 {#blocks}

相邻两块都量到外框。

{{< asset src="site/apple-touch-icon.png" alt="与代码相邻的图片" width="96" height="96" >}}

```toml
draft = false
```

| 位置 | 内容 |
| --- | --- |
| 下游 | 木桥 |

> 这一段在表格和代码之间。

```
第一行
第二行
```

[{{< asset src="site/apple-touch-icon.png" alt="回到图注示例" width="192" height="192" >}}](../media/#caption)

{{< asset src="site/apple-touch-icon.png" alt="连续插入两张图片" width="96" height="96" >}}

{{< md-caption >}}图 4　图注之后直接接代码{{< /md-caption >}}

```
chapter = 4
```

## 折叠内容与脚注 {#end}

下面的折叠项可以展开或收起。[^one]

{{< details-start summary="展开查看检查项" >}}

检查标题与段落的距离。

检查图片、代码和表格的距离。

{{< details-end >}}

折叠项之后的文字恢复普通段落。

这是正文的结尾。最后还有第二条脚注[^two]。

[^one]: 第一条脚注。
[^two]: 第二条脚注用于比较相邻两条脚注的距离。

{{< ink-check >}}
