# ShyComet <img src="./assets/site/favicon.link.svg" alt="" width="36">

[English](README.md) · 简体中文

**ShyComet 是一个 Hugo 建站模板，让上万篇文档也能像在 Finder 里翻文件夹一样，一栏一栏找到。**

[在线体验](https://shycomet.com/zh/) · [应用展示 swaw.com](https://swaw.com/) · [下载参考包](https://github.com/SwawHQ/shycomet/releases/latest) · [快速开始](#快速开始)

试试分别从[产品说明](https://shycomet.com/zh/p/shycomet/)和[网站主题](https://shycomet.com/zh/p/shycomet/#from=products/themes)打开 ShyComet 这篇文章，看看正文左边的栏目。读者从哪个栏目进来，导航就显示哪条路径。正文只写一份，文章的规范网址也只有一个。

![ShyComet 多栏浏览界面，逐栏打开图片墙设置文档](./.github/readme/canvas.zh.png)

## 为大量文档设计的导航

页面 HTML 里保留根导航和当前列表或正文。沿途每一级栏目各有一个小文件，读者点到哪一栏才加载哪一栏。直接打开文章，不用等导航加载完就能读正文。页面不用前端框架，也不加载网络字体。

要让「产品说明」里的文章也出现在「网站主题」里，只需在[网站主题的栏目文件](content/products/themes/_index.md)中引用它。

```yaml
params:
  refs:
    - /articles/product-info/shycomet
```

详见[多栏目文章引用](https://shycomet.com/zh/p/article-references/)。

## 规模变大，构建依然很快

在三语言示例站上新增 1 万篇英文短文，Hugo 全量构建用了 **7.72 秒**，连同 Pagefind 全文索引在内共用 **12.74 秒**。

| 新增英文短文 | Hugo 全量构建 | 含索引总耗时 | 预览时只改正文（Hugo） |
| ---: | ---: | ---: | ---: |
| 1,000 | 1.34 s | 2.50 s | 0.19 s |
| 10,000 | 7.72 s | 12.74 s | 1.88 s |
| 30,000 | 23.24 s | 37.30 s | 5.69 s |

每档全量构建一次（开启 `--minify`）。最后一列取同一篇文章正文三次修改、三次撤销的耗时中位数，不含文件监听和搜索索引。这组测试中，每次只改正文，Hugo 都报告渲染了 16 个输出。改动 `lastmod` 或栏目引用时，渲染的输出会多得多。

测试环境为 Windows x64（Ryzen 9 7950X3D）、Hugo 0.173.2、Pagefind 1.6.0。源码仓库的 `shyc dev/bench` 最多新增 1 万篇，这次五档实验都直接调用了底层函数。详见[测试方法和数据](.github/readme/measurements.md)。

## 连着读几篇，要加载多少内容？

以本站中文版为例，把 HTML 和页面直接引用的 CSS、脚本分别用 Gzip 压缩后相加，[首页](https://shycomet.com/zh/)约 12.6 KiB，[文字随风飘动的欢迎页](https://shycomet.com/zh/home/)约 16.2 KiB，[设置自己的站点](https://shycomet.com/zh/p/site-configuration/)约 29.8 KiB。文档沿途的两栏导航另占 0.9 和 0.7 KiB。

接着读[写第一篇文章](https://shycomet.com/zh/p/first-article/)，样式、脚本和两栏导航都能复用，新增的 HTML 约 9.1 KiB。这里算的是[文件压缩后的大小](.github/readme/measurements.md#page-sizes)，实际传输量还取决于压缩方式、缓存和其他请求。

开启[离线访问](https://shycomet.com/zh/p/offline-access/)后，看过并已缓存的页面断网也能读。

下图是用 Chrome DevTools Lighthouse 测试 [swaw.com 上这篇 VS Code 文章](https://swaw.com/p/vscode-shared-env/)的一次结果，四项都是 100 分。

![这篇文章的 Lighthouse 报告，性能、无障碍、最佳实践和 SEO 各 100 分](./.github/readme/lighthouse.jpg)

## 不只是文档

同一个站点里，还可以放产品列表和价格、按时间汇总的文章列表、图片墙。多语言、从右到左排版、深色模式和配色切换都已内置。RSS、sitemap、结构化数据和 `llms.txt` 会随构建自动生成。

ShyComet 只做静态发布，账号、支付、评论等功能需要另行接入。

## 快速开始

从[最新发布页](https://github.com/SwawHQ/shycomet/releases/latest)下载 `shycomet-starter-vX.Y.Z.zip`，连同隐藏的 `.agents/` 目录一起解压，在 `hugo.toml` 所在目录打开终端。首次运行时保持联网，启动器会按需准备 Hugo、Node.js、Pagefind 等工具。

| 系统 | 本地预览 | 构建站点和搜索索引 |
| --- | --- | --- |
| Windows x64（PowerShell） | `.\shyc.cmd server` | `.\shyc.cmd build` |
| Linux x64、macOS x64/ARM64 | `sh ./shyc server` | `sh ./shyc build` |

打开终端显示的网址即可看到站点。试着改改 `content/home/index.zh.md`，保存后打开 `/zh/home/` 查看中文欢迎页的变化。要更新搜索索引，重启预览即可。

[设置自己的站点](https://shycomet.com/zh/p/site-configuration/) · [写第一篇文章](https://shycomet.com/zh/p/first-article/) · [发布站点](https://shycomet.com/zh/p/deploying/) · [更新 ShyComet](https://shycomet.com/zh/p/upgrading/) · [完整文档](https://shycomet.com/zh/articles/docs-start/)

### 让 AI Agent 帮忙发布

参考包附带的 `shycomet-helper` Skill 能帮你预览、构建和检查站点。在 Windows x64 上，用内置工具装好 [Swaw Clouds](https://github.com/SwawHQ/swaw-clouds)（`.\shyc.cmd base/node/npx --yes skills add SwawHQ/swaw-clouds --skill swaw-clouds -y`）后，还可以让 Agent 发布到 Cloudflare Pages 或腾讯云 EdgeOne Makers。在站点根目录打开 Agent，试着说一句：

> 用 shycomet-helper 构建站点，检查页面和内容安全策略。先让我核对 Cloudflare Pages 的目标项目，等我确认后再用 Swaw Clouds 发布。需要授权时，请打开授权界面让我操作。

## 本地开发

参考包使用 `go.mod` 锁定的已发布版本。要修改主题源码，请克隆本仓库，保留 `module/` 和 `hugo.work`，用 `shyc dev` 预览，`shyc dev/build` 构建验收。各系统的启动方式同上。详见[本地开发](https://shycomet.com/zh/p/local-development/)。

## 许可证

[MIT](LICENSE) · Copyright (c) 2026 WY Swaw LLC
