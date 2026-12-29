# ShyComet measurements

## Builds

December 27–28, 2026 · [7e18b322](https://github.com/SwawHQ/shycomet/tree/7e18b322099758b68013a133995f0e40692ea6d3) · Windows x64 · Ryzen 9 7950X3D · Hugo 0.173.2 · Pagefind Extended 1.6.0 · Node.js 24.20.0

Each run added short English articles to the English, Chinese and Arabic reference site. The [fixture](../../.agents/shyc/tasks/dev/bench/fixture.mjs) groups 30 articles per merchant and 30 merchants per region. Two other sections also reference article 456, the edit target.

| Added | Hugo build (ms) | Build with Pagefind (ms) | Body edit (ms) | Dependencies checked | Outputs rendered |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 1,336 | 2,496 | 193 | 11,743 | 16 |
| 2,000 | 2,065 | 3,495 | 313 | 22,083 | 16 |
| 10,000 | 7,715 | 12,742 | 1,881.5 | 104,843 | 16 |
| 20,000 | 14,661 | 23,728 | 3,246 | 208,283 | 16 |
| 30,000 | 23,237 | 37,296 | 5,687.5 | 311,723 | 16 |

- **Build** — One `--minify` run per size, with other activity on the machine. Hugo reports `Total in`. The inclusive timer runs from launching `dev/build` to process exit, including startup and index preparation. Both exclude fixture generation and copying.
- **Preview** — Separate disk output, warm Hugo cache, Fast Render and LiveReload disabled. After search was ready, we took the median Hugo time for three body edits and three undos. This excludes file watching, HTTP verification and reindexing. The last two columns are Hugo counters per body change. At 10,000 articles a separate `lastmod` edit rendered 10,883 outputs.
- **Scope** — Run `shyc dev/bench 1000` in a source checkout for a similar test (maximum 10,000). These runs used an isolated copy with Hugo 0.173.2, additional timers and repeated edits. Each size ran serially in a fresh Node process calling [`benchmark(n)`](../../.agents/shyc/tasks/dev/bench/run.mjs) directly.

## Page sizes

On December 29, 2026 we fetched the Chinese pages on shycomet.com, decoded HTTP compression and gzipped each file separately with .NET `GZipStream` (`Optimal`). Values are bytes. Divide by 1,024 for KiB.

| Page | HTML | Linked CSS | Linked JS | Total |
| --- | ---: | ---: | ---: | ---: |
| [Home](https://shycomet.com/zh/) | 4,503 | 3,971 | 4,474 | 12,948 |
| [Wind animation](https://shycomet.com/zh/home/) | 5,627 | 5,775 | 5,180 | 16,582 |
| [Site configuration](https://shycomet.com/zh/p/site-configuration/) | 11,517 | 5,974 | 13,066 | 30,557 |
| [First article](https://shycomet.com/zh/p/first-article/) | 9,366 | 5,974 | 13,066 | 28,406 |

Both guides linked the same two stylesheets and five scripts. Their default path also shared two navigation files, measured separately at 931 bytes (`/articles/`) and 704 bytes (`/articles/docs-start/`). With those files cached, the second guide adds 9,366 bytes of HTML in this comparison. Totals exclude headers, images, prefetches and other runtime requests.
