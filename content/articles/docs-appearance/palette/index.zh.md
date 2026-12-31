---
title: 06 怎么修改配色？
date: 2026-11-17
lastmod: 2026-12-30
url: p/palette/
description: 选择配色文件，调整颜色、字体和列宽，检查浅色与深色外观。
---

先完成[站点设置](/zh/p/site-configuration/)，再选择或复制一套配色。

## 配色 {#palette}

编辑 `hugo.toml` 中已有的配色设置；文件路径相对于 `assets/`：

```toml
[params.appearance]
palette = "site/theme.css"
```

Module 在 `assets/site/` 提供三套完整配色。
默认使用 `site/theme.css`。需要高对比外观时，把上面的值改为 `site/theme.high-contrast.css`。
三套参考配色（默认、高对比度、Rose）都包含浅色和深色，不改变彩色图片。标题线的定制示例见各配色文件中的变量注释。
自定义文件如 `assets/site/theme-custom.css`，配置为 `palette = "site/theme-custom.css"`。
修改后重新构建并部署；外观页继续在所选配色中切换跟随系统、浅色和深色。

### 字体与列宽

复制完整配色文件，将 `palette` 指向副本。同路径文件会整体替换。在副本的 `:root` 中修改或添加以下变量。

| 变量 | 用途 | 默认值 |
| --- | --- | --- |
| `--font-size-base` | 全站基础字号 | `15px` |
| `--font-family-base` | 正文和界面字体 | 系统界面字体 |
| `--font-family-code` | 行内代码和代码块字体 | 等宽字体 |
| `--reading-inline` | 正文最大宽度 | `88ch` |
| `--navigation-column-inline` | 导航列、面包屑列和单字段列表宽度 | `15rem` |
| `--item-row-gap` | 列表条目之间的额外间距 | `0` |

例如，把基础字号调到 `16px`，缩短正文行长，给导航名称留出更多空间。

```css
:root {
    --font-size-base: 16px;
    --reading-inline: 72ch;
    --navigation-column-inline: 17rem;
}
```

行高与段落间距跟随基础字号缩放。`ch` 取决于字体中数字 0 的宽度，换字体后请一并检查正文行长。

### 自定义配色

在 `.item-control` 中设置条目圆角 `--item-radius` 和当前项起始边线颜色 `--item-current-marker`。将边线颜色设为 `transparent` 可隐藏边线并保留宽度。

在 `:root` 中设置 `--list-header-border`，控制所有列表的表头下边框。默认值为 `none`。要单独调整某个表头，可在对应的 `.list-header` 上设置该变量。

在 `.prose, .document-heading` 中设置 `--prose-heading-border`，统一调整正文一级标题和文章标题的下边框。单独调整文章标题时，使用 `.document-heading`。单独调整正文内的列标题时，使用 `.prose > h1.column-heading`。

两个变量都使用完整的边框声明。`none` 取消线条和占位，`1px solid transparent` 隐藏线条并保留占位，`1px solid #888` 显示线条。

| 作用域 | 颜色用途 |
| --- | --- |
| `:root` | 页面背景、正文、弱化文字、边框、表头线、强调色、链接和焦点 |
| `.icon` | 彩色图标的强调色和阴影；线条图标仍使用 `currentColor` |
| `.item-control` | 普通、悬停、焦点和当前项的文字、背景及边框 |
| `.prose` | 标题、分隔线、删除文字、代码、引用、图片、表格和语法高亮 |
| `.home-art-wind` | 风场短代码中的锚点、地平线、信号和风向袋 |

无模式限定的作用域用于浅色和深色；深色规则只覆盖不同的值。
在对应作用域中修改颜色，并同时检查浅色和深色规则。
例如，修改表头背景时，替换已有的两处声明：

```css
.prose {
    --table-header-bg: #F4F4F4;
}
[data-theme="dark"] .prose {
    --table-header-bg: #252525;
}
```

正文表面和边框由 `--bg`、`--fg` 派生，需要色调时再混入 `--accent`。
内层混色控制与页面背景的差异，外层混色控制强调色的比例。例如：

```css
--code-block-bg: color-mix(in srgb, var(--accent) 3%, color-mix(in srgb, var(--fg) 3%, var(--bg)));
```

颜色角色可以使用固定值、别名或混色公式，不需修改组件 CSS。
不同用途保留独立角色，即使当前默认值相同。更换基础颜色后，检查两种模式中的文字、代码、
高亮行及其背景；固定的混色比例不能保证任意颜色组合都清晰。
升级主题时，将新增角色补入站点的配色副本，并对照上游检查已有角色。

## 检查结果

重新预览，分别选择浅色和深色，检查正文、链接、代码和当前导航项。确认文字清晰后重新构建并部署。
