import fs from 'node:fs/promises';
import path from 'node:path';
import {filesUnder,localReference,relativeName} from '../../_shared/output.mjs';
import {readPages,pageState} from '../../_shared/html/read.mjs';
import {decodeHtmlAttribute,extractStartTags,extractTagAttribute} from '../../_shared/html/markup.mjs';

export async function inspect(directory) {
  const {root,pages} = await readPages(directory);
  const files = await filesUnder(root,file => path.basename(file).toLowerCase() === 'sitemap.xml');
  const locs = new Map(), alternates = new Map(), issues = [];
  for (const file of files) {
    const text = (await fs.readFile(file,'utf8')).replace(/<!--[\s\S]*?-->/g,'');
    if (!/<urlset\b/i.test(text)) continue;
    const source = relativeName(root,file);
    for (const match of text.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/gi)) locs.set(decodeHtmlAttribute(match[1]),source);
    for (const tag of extractStartTags(text,'xhtml:link')) {
      if (extractTagAttribute(tag,'rel') === 'alternate') alternates.set(extractTagAttribute(tag,'href'),source);
    }
  }
  if (!files.length) issues.push('Missing sitemap.xml.');

  const canonical = new Map(), unnamed = new Map(), eligible = new Set();
  for (const page of pages.map(pageState)) {
    if (page.isRedirect) continue;
    page.disabled = extractStartTags(page.text,'html').some(tag => extractTagAttribute(tag,'data-sitemap-disabled') === 'true');
    if (!page.canonicalHref) {
      unnamed.set(page.relativePath,page);
      continue;
    }
    canonical.set(page.canonicalHref,page);
    if (!page.disabled && !page.isNoindex && !locs.has(page.canonicalHref)) issues.push(`Indexable page must appear as a sitemap loc: ${page.relativePath}`);
  }

  // Missing canonicals belong to check/html/metadata. Use the output path only for those files.
  const sample = canonical.values().next().value;
  const site = sample && URL.parse('../'.repeat(sample.relativePath.split('/').length-1) || './',sample.canonicalHref);
  function byPath(href) {
    if (!unnamed.size) return;
    const url = URL.parse(href);
    if (!url || !/^https?:$/.test(url.protocol) || (site && !url.pathname.startsWith(site.pathname))) return;
    try { return unnamed.get(localReference(href,{siteURL:site || url.origin})); }
    catch { return undefined; }
  }
  for (const [href,source] of locs) {
    const page = canonical.get(href) || byPath(href);
    if (!page) {
      issues.push(`${source} loc has no matching HTML page: ${href}`);
      continue;
    }
    if (page.disabled) issues.push(`Sitemap-disabled page must not appear as a sitemap loc: ${page.relativePath}`);
    if (page.isNoindex) issues.push(`Noindex page must not appear as a sitemap loc: ${page.relativePath}`);
    if (!page.disabled && !page.isNoindex) eligible.add(href);
  }
  for (const [href,source] of alternates) {
    if (!eligible.has(href)) issues.push(`${source} alternate must point to an indexable sitemap loc: ${href}`);
  }
  return {issues};
}
