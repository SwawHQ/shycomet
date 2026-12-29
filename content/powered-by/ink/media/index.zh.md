---
title: 04 图片、图注与代码
description: 排版与留白检查 · 04 图片、图注与代码
url: powered-by/ink/media/
---

## 图片与图注 {#caption}

图片框到注释采用半档 6px。先看直接插入的图片，再看带链接的图片。

{{< asset src="site/apple-touch-icon.png" alt="第一张站点图标" width="112" height="112" >}}

{{< md-caption >}}图 1　站点图标{{< /md-caption >}}

图注之后回到普通段落。

[{{< asset src="site/apple-touch-icon.png" alt="跳到标题与图框" width="192" height="192" >}}](#framed)

{{< md-caption >}}图 2　点击图标跳到下一节。图注足够长时会自然换行，可以观察它与图片以及后面标题之间的距离。{{< /md-caption >}}

### 三级标题与独立图片

{{< asset src="site/apple-touch-icon.png" alt="由短代码插入的图片" width="112" height="112" >}}

### 三级标题与段落内图片

[{{< asset src="site/apple-touch-icon.png" alt="回到图注示例" width="192" height="192" >}}](#caption)

#### 四级标题与图片

{{< asset src="site/apple-touch-icon.png" alt="独立图标" width="96" height="96" >}}

{{< md-caption >}}图 3　图注之后接列表{{< /md-caption >}}

- 观察轮廓。
- 观察边框。

## 标题直接接图框 {#framed}

{{< asset src="site/apple-touch-icon.png" alt="二级标题后直接接图片" width="96" height="96" >}}

### 三级标题与纯文本代码

```
title = "河边的旧书店"
```

#### 四级标题与高亮代码

```toml
title = "河边的旧书店"
date = 2026-12-12
```

##### 五级标题与表格

| 位置 | 地标 |
| --- | --- |
| 岸边 | 书店 |
| 街口 | 路牌 |

###### 六级标题与引用

> 旧地图上还保留着渡口原来的名字。

这里恢复普通段落。

{{< ink-check >}}
