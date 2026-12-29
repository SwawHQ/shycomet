import {test} from 'node:test';
import {inspect} from '../inspect.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {output,write,checked,cli} from '../../_tests/output-fixture.mjs';

test('sitemap checks cross-file indexing and robots validates declared Sitemap URLs',() => {
  const directory = output('empty sitemap');
  write(directory,'sitemap.xml','<urlset></urlset>');
  checked('check/sitemap',directory,/Indexable page must appear/);
  const html = fs.readFileSync(path.join(directory,'index.html'),'utf8');
  write(directory,'index.html',html.replace(/<html\b/,'<html data-sitemap-disabled="true"'));
  assert.equal(cli('check/sitemap',[directory]).status,0);
  write(directory,'sitemap.xml','<urlset><url><loc>https://example.test/</loc></url></urlset>');
  checked('check/sitemap',directory,/Sitemap-disabled page must not appear/);
  write(directory,'index.html',html.replace('</head>','<meta name="robots" content="none"></head>'));
  checked('check/sitemap',directory,/Noindex page must not appear/);
  write(directory,'sitemap.xml','<urlset></urlset>');
  assert.equal(cli('check/sitemap',[directory]).status,0);
  write(directory,'index.html',html);
  assert.equal(cli('check/html/metadata',[directory]).status,0);
  write(directory,'robots.txt','User-agent: *');
  assert.equal(cli('check/robots',[directory]).status,0);
  write(directory,'robots.txt','User-agent: ExampleBot\nSitemap: /sitemap.xml');
  checked('check/robots',directory,/Sitemap is not a valid absolute HTTP\(S\) URL/);
});

test('sitemap checks page locs and alternate URLs across language files below a site subpath',async() => {
  const base = 'https://example.test/manual/';
  const directory = output('sitemap alternates','<link rel=canonical href="'+base+'">');
  write(directory,'zh/index.html','<link rel=canonical href="'+base+'zh/">');
  write(directory,'extra.html','<h1>Extra</h1>');
  write(directory,'hidden/index.html','<link rel=canonical href="'+base+'hidden/"><meta name=robots content=noindex>');
  write(directory,'off/index.html','<html data-sitemap-disabled=true><link rel=canonical href="'+base+'off/">');
  write(directory,'sitemap.xml','<sitemapindex>'+['en','zh'].map(lang=>
    '<sitemap><loc>'+base+lang+'/sitemap.xml</loc></sitemap>').join('')+'</sitemapindex>');
  const entry = (page,alternates=[]) => '<url><loc>'+base+page+'</loc>'+alternates.map(target=>
    '<xhtml:link rel="alternate" hreflang="zh" href="'+base+target+'"/>').join('')+'</url>';
  write(directory,'zh/sitemap.xml','<urlset>'+entry('zh/')+'</urlset>');
  const english = extra => write(directory,'en/sitemap.xml','<urlset>'+entry('',['zh/'])+entry('extra.html')+extra+'</urlset>');
  english('');
  assert.deepEqual((await inspect(directory)).issues,[]);
  english(entry('stale/',['missing/','hidden/','off/']));
  const {issues} = await inspect(directory);
  assert.ok(issues.some(issue=>issue.includes('loc') && issue.includes(base+'stale/')),issues.join('\n'));
  for (const target of ['missing/','hidden/','off/'])
    assert.ok(issues.some(issue=>issue.includes('alternate') && issue.includes(base+target)),issues.join('\n'));
});
