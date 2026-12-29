# ShyComet <img src="./assets/site/favicon.link.svg" alt="" width="36">

English · [简体中文](README.zh-CN.md)

**ShyComet is a Hugo site template that lets readers browse tens of thousands of docs column by column, like folders in Finder.**

[Live demo](https://shycomet.com/) · [Showcase (swaw.com)](https://swaw.com/) · [Download starter](https://github.com/SwawHQ/shycomet/releases/latest) · [Quick start](#quick-start)

Try opening the ShyComet article from [Product information](https://shycomet.com/p/shycomet/) and from [Website themes](https://shycomet.com/p/shycomet/#from=products/themes), and watch the columns to the left of the article. Whichever section a reader enters from, the navigation reflects that path — while the article itself is written once and keeps a single canonical URL.

![ShyComet multi-column interface browsing the v0.3.0 release notes](./.github/readme/canvas.en.png)

## Navigation built for large doc sets

Each page’s HTML keeps the root navigation alongside the current list or article body. Every section along the way has its own small JSON file, loaded only when a reader opens that column. Opening an article directly shows the text right away without waiting for navigation columns to load. Pages use zero frontend frameworks and zero web fonts.

To make an article in “Product information” also appear under “Website themes”, reference it in the [Website themes section file](content/products/themes/_index.md):

```yaml
params:
  refs:
    - /articles/product-info/shycomet
```

See [Multi-section article references (Chinese)](https://shycomet.com/zh/p/article-references/) for details.

## Fast builds as the site grows

With 10,000 short English articles added to the trilingual reference site, a full Hugo build took **7.72 s** — or **12.74 s** including the Pagefind full-text search index.

| Added English articles | Full Hugo build | Total with search index | Body-only edit in preview (Hugo) |
| ---: | ---: | ---: | ---: |
| 1,000 | 1.34 s | 2.50 s | 0.19 s |
| 10,000 | 7.72 s | 12.74 s | 1.88 s |
| 30,000 | 23.24 s | 37.30 s | 5.69 s |

Each scale ran one full build with `--minify`. The last column is the median Hugo time across three edits and three undos of a single article’s body, excluding file watching and search reindexing. Across every scale in this test, editing only the body rendered 16 outputs as reported by Hugo. Editing `lastmod` or section references renders far more outputs.

Tested on Windows x64 (Ryzen 9 7950X3D) with Hugo 0.173.2 and Pagefind 1.6.0. `shyc dev/bench` in the source checkout caps added articles at 10,000; all five runs here called the underlying function directly. See [Measurement methods and data](.github/readme/measurements.md).

## How much does reading a few pages load?

Using the Chinese pages on shycomet.com as an example, summing the individually gzipped sizes of the HTML and its directly linked CSS and scripts comes to about 12.6 KiB for the [root page](https://shycomet.com/zh/), 16.2 KiB for the [wind-animated welcome page](https://shycomet.com/zh/home/), and 29.8 KiB for [Configure your site](https://shycomet.com/zh/p/site-configuration/). The two navigation columns along that guide’s path add 0.9 and 0.7 KiB.

Continuing to [Write your first article](https://shycomet.com/zh/p/first-article/) reuses the stylesheets, scripts, and both navigation columns, adding about 9.1 KiB of HTML. These figures measure [compressed file sizes](.github/readme/measurements.md#page-sizes); actual wire transfer also depends on encoding, caching, and other requests.

With [offline access (Chinese)](https://shycomet.com/zh/p/offline-access/) enabled, previously visited and cached pages remain readable offline.

Below is a Chrome DevTools Lighthouse run on [this VS Code article on swaw.com](https://swaw.com/p/vscode-shared-env/), scoring 100 across all four categories.

![Lighthouse report for the article scoring 100 in Performance, Accessibility, Best Practices, and SEO](./.github/readme/lighthouse.jpg)

## More than documentation

Within the same site, you can also publish product lists with prices, time-range aggregate article lists, and image walls. Multilingual sites, right-to-left (RTL) layouts, dark mode, and palette switching are built in. RSS, sitemaps, structured data, and `llms.txt` are generated automatically during the build.

ShyComet focuses on static publishing; accounts, payments, comments, and other backend features require separate integration.

## Quick start

Download `shycomet-starter-vX.Y.Z.zip` from the [latest release page](https://github.com/SwawHQ/shycomet/releases/latest), extract it completely including the hidden `.agents/` directory, and open a terminal in the folder containing `hugo.toml`. Stay online on the first run so the launcher can prepare Hugo, Node.js, Pagefind, and other tools on demand.

| Platform | Local preview | Build site and search index |
| --- | --- | --- |
| Windows x64 (PowerShell) | `.\shyc.cmd server` | `.\shyc.cmd build` |
| Linux x64, macOS x64/ARM64 | `sh ./shyc server` | `sh ./shyc build` |

Open the URL printed in the terminal to view the site. Try editing `content/home/index.md`, save it, and open `/home/` to see the updated welcome page. Restart the preview server whenever you want to refresh the search index.

[Run the site locally](https://shycomet.com/p/getting-started/) · [Configure your site (Chinese)](https://shycomet.com/zh/p/site-configuration/) · [Write your first article (Chinese)](https://shycomet.com/zh/p/first-article/) · [Publish the site (Chinese)](https://shycomet.com/zh/p/deploying/) · [Upgrade ShyComet (Chinese)](https://shycomet.com/zh/p/upgrading/) · [Full documentation (Chinese)](https://shycomet.com/zh/articles/docs-start/)

### Deploy with an AI Agent

The bundled `shycomet-helper` Skill helps preview, build, and check your site. On Windows x64, once you install [Swaw Clouds](https://github.com/SwawHQ/swaw-clouds) via the bundled toolchain (`.\shyc.cmd base/node/npx --yes skills add SwawHQ/swaw-clouds --skill swaw-clouds -y`), an Agent can also deploy to Cloudflare Pages or Tencent Cloud EdgeOne Makers. Open your Agent in the site root and try saying:

> Use shycomet-helper to build the site and check the pages and Content Security Policy. Let me verify the target Cloudflare Pages project first, and once I confirm, deploy it with Swaw Clouds. When authorization is needed, open the authorization UI for me.

## Local development

The starter uses the published theme version pinned in `go.mod`. To edit the theme source, clone this repository, keep `module/` and `hugo.work`, preview with `shyc dev`, and verify builds with `shyc dev/build` using your platform’s launcher above. See [Local development (Chinese)](https://shycomet.com/zh/p/local-development/) for details.

## License

[MIT](LICENSE) · Copyright (c) 2026 WY Swaw LLC
