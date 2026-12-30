import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {skillRoot} from '../../../../_shared/tools/manifest.mjs';
import {workspaceEnvironment} from '../../../../_shared/workspace.mjs';
import {verifyAudit} from '../audit.mjs';

const root=path.resolve(skillRoot,'../..');
const entry=fileURLToPath(new URL('../entry.mjs',import.meta.url));
const article='---\ntitle: Article\nlayout: page-article-norss\nurl: p/article/\n';
const section='---\ntitle: Section\nlayout: page-collection-directory\n';
const hidden='build: {list: always, render: never}\n';
const unlisted='build: {list: never, render: always}\n';

function fixture(t) {
  const parent=path.join(os.tmpdir(),'swaw/shycomet/check-structure-tests');
  fs.mkdirSync(parent,{recursive:true});
  const work=fs.mkdtempSync(path.join(parent,'test-'));
  t.after(()=>fs.rmSync(work,{recursive:true,force:true,maxRetries:3}));
  const site=path.join(work,'test site');
  const write=(name,text)=>{
    const file=path.join(site,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,text);
  };
  write('hugo.toml','baseURL="https://test.invalid/"\ncleanDestinationDir=true\ntaxonomies={}\n'+
    'module.imports=[{path="github.com/SwawHQ/shycomet/module"}]\n[languages]\nen.weight=1\nzh.weight=2\n');
  write('config/_default/hugo.toml','disableKinds=["404","robotstxt"]\n');
  write('config/_default/module.toml','[[mounts]]\nsource="content"\ntarget="content"\n'+
    '[[mounts]]\nsource="extra"\ntarget="content/books"\n[[mounts]]\nsource="layouts"\ntarget="layouts"\n');
  const local=fs.existsSync(path.join(root,'module/go.mod'))&&fs.existsSync(path.join(root,'hugo.work'));
  for(const file of local?['go.mod','go.sum','hugo.work','module']:['go.mod','go.sum']) {
    fs.cpSync(path.join(root,file),path.join(site,file),{recursive:true});
  }
  write('content/_index.md','---\ntitle: Home\nlayout: page-root-navigation\n---\n');
  write('content/_index.zh.md','---\ntitle: RSS\nlayout: page-root-navigation\noutputs: [RSS]\n---\n');
  write('layouts/_shortcodes/probe.html','{{ errorf "Unexpected body render" }}');
  write('layouts/robots.txt','{{ errorf "Unexpected user robots template" }}');
  write('content/child.md',article+'aliases: [/former/]\n---\n{{< probe >}}\n');
  write('extra/_index.md',section+'params: {refs: ["/child"]}\n---\n');
  write('public/robots.txt','existing');
  write('public/untouched.txt','untouched');
  write('resources/existing.txt','resource');
  function check(pattern,args=[],overrides={}) {
    const source=local?{...workspaceEnvironment,GOPROXY:'off',GOSUMDB:'off',HUGO_CACHEDIR:path.join(work,'cache')}:{};
    const env={...process.env,...source,GOMAXPROCS:'1',HUGO_PUBLISHDIR:'public',HUGO_RESOURCEDIR:'resources',...overrides};
    if(!overrides.HUGO_CONFIG)delete env.HUGO_CONFIG;
    const result=spawnSync(process.execPath,[entry,'test site',...args],{cwd:work,env,encoding:'utf8',timeout:30000,windowsHide:true});
    assert.ifError(result.error);
    const log=result.stdout+result.stderr;
    if(pattern) {
      assert.ok(result.status>0,log);
      assert.match(result.stderr,pattern,log);
      assert.doesNotMatch(result.stdout,/0 issues/);
      return result.stderr;
    } else {
      assert.equal(result.status,0,log);
      assert.equal(result.stdout.trim(),'check/content/structure: 0 issues',log);
    }
  }
  return {site,write,check};
}

function adapter(render,{list='always',mirror=false}={}) {
  return `{{ .EnableAllLanguages }}
{{ $build := dict "render" ${render} "list" "${list}" }}
{{ $params := dict "url" "p/guide/"${mirror?' "build" $build':''} }}
{{ .AddPage (dict "path" "guide" "title" "Guide" "date" "2025-02-01" "url" "p/guide/" "layout" "page-article-rss" "build" $build "params" $params) }}`;
}

test('structure rejects an unlisted article under a reserved asset path',t=>{
  const {write,check}=fixture(t);
  write('content/conflict.md',article.replace('p/article/','media/content/article/')+unlisted+'---\n');
  check(/reserved for fingerprinted assets/);
});

test('structure checks adapter navigation targets against this render, including unlisted references',t=>{
  const {write,check}=fixture(t);
  const file='content/docs/_content.gotmpl';
  write('content/_index.zh.md','---\ntitle: Home\nlayout: page-root-navigation\n---\n');
  write('content/docs/_index.md',section+'---\n');
  write('public/p/guide/index.html','stale');
  write(file,adapter('"link"'));
  check(/_content\.gotmpl.*\/docs\/guide \(en\) has no HTML output.*params\.build/,[],{GOMAXPROCS:'4'});
  write(file,adapter('"link"',{mirror:true}));
  check();
  write(file,adapter('"never"'));
  check();
  write(file,adapter('"always"'));
  check();
  write(file,adapter('"link"',{list:'never'}));
  check();
  write('extra/_index.md',section+'params: {refs: ["/docs/guide"]}\n---\n');
  check(/\/docs\/guide \(en\) has no HTML output/);
});

test('structure checks adapter rows only when a read-only breadcrumb column is used',t=>{
  const {write,check}=fixture(t);
  const file='content/docs/_content.gotmpl';
  const plain=section.replace('page-collection-directory','page-article-norss');
  write('content/_index.zh.md','---\ntitle: Home\nlayout: page-root-navigation\n---\n');
  write('content/docs/_index.zh.md',plain+'params: {refs: []}\n---\n');
  write('content/docs/_index.md',plain+'---\n');
  write(file,adapter('"link"'));
  const child=article.replace('p/article/','p/story/');
  write('content/docs/story.md',child+'---\n');
  check();
  write('content/docs/story.md',child+'params: {slots: [breadcrumb]}\n---\n');
  check(/\/docs\/guide \(en\) has no HTML output/);
  write('content/docs/story.md',child+'---\n');
  write('content/docs/_index.md',plain+'params: {refs: ["/child"]}\n---\n');
  check(/\/docs\/guide \(en\) has no HTML output/);
  write(file,adapter('"link"',{mirror:true}));
  check();
});

test('structure distinguishes adapter translations at the same path across languages',t=>{
  const {site,write,check}=fixture(t);
  const config=fs.readFileSync(path.join(site,'hugo.toml'),'utf8');
  const hosts=config+'en.baseURL="https://en.test/"\nzh.baseURL="https://zh.test/"\n';
  write('hosts.toml',hosts);
  const file='content/_content.gotmpl';
  const render='(cond (eq .Site.Language.Lang "en") "always" "link")';
  write(file,adapter(render,{list:'never'}));
  check(/\/guide \(zh\) has no HTML output/,[],{GOMAXPROCS:'4'});
  check(/\/guide \(zh\) has no HTML output/,[],{HUGO_CONFIG:'hosts.toml'});
  write(file,adapter(render,{list:'never',mirror:true}));
  check();
  check(null,[],{HUGO_CONFIG:'hosts.toml'});
});

test('structure checks adapter root links on articles even when the homepage only renders RSS',t=>{
  const {write,check}=fixture(t);
  write('content/story.zh.md',article+'---\n');
  write('content/_content.gotmpl',adapter('(cond (eq .Site.Language.Lang "zh") "link" "never")'));
  check(/\/guide \(zh\) has no HTML output/);
});

test('structure checks adapter targets selected by an aggregate, including its date range',t=>{
  const {write,check}=fixture(t);
  write('content/_index.zh.md','---\ntitle: Home\nlayout: page-root-navigation\n---\n');
  for(const suffix of ['','.zh'])write('content/docs/_index'+suffix+'.md',section+'outputs: [RSS]\n---\n');
  write('content/docs/_content.gotmpl',adapter('"link"'));
  const aggregate=range=>write('content/all/_index.md',
    section.replace('page-collection-directory','page-collection-directory-all')+
    'params:\n  aggregate: /docs\n'+range+'---\n');
  aggregate('  time_range: {start: 2024-01-01, end: 2025-01-01}\n');
  check();
  aggregate('');
  check(/\/docs\/guide \(en\) has no HTML output/);
});

test('structure keeps custom shortcodes and checks mounted references without touching existing output',t=>{
  const {site,write,check}=fixture(t);
  write('config/_default/build.toml','[buildStats]\nenable=true\n');
  write('hugo_stats.json','{"original":true}');
  const before=fs.readdirSync(site,{recursive:true}).sort();
  check();
  write('config/_default/build.toml','writeStats=true\n');
  check();
  write('extra/_index.md',section+'params: {refs: ["/missing"]}\n---\n');
  check(/params\.refs cannot resolve ref/);
  assert.deepEqual(fs.readdirSync(site,{recursive:true}).sort(),before);
  for(const [name,value] of Object.entries({'public/robots.txt':'existing','public/untouched.txt':'untouched','resources/existing.txt':'resource','hugo_stats.json':'{"original":true}'}))
    assert.equal(fs.readFileSync(path.join(site,name),'utf8'),value);
});

test('structure checks hidden and RSS-only pages and respects draft selection',t=>{
  const {write,check}=fixture(t);
  write('content/hidden.zh.md',article+hidden+'draft: true\nparams: {icon: missing-draft-icon}\n---\n');
  check();
  check(/undefined icon "missing-draft-icon"/,['--buildDrafts']);
  write('content/hidden.zh.md',article+hidden+'params: {icon: missing-hidden-icon}\n---\n');
  check(/undefined icon "missing-hidden-icon"/);
  write('content/hidden.zh.md',article+hidden+'---\n');
  write('content/archive/_index.zh.md',section+hidden+'url: invalid/\n---\n');
  check(/Column URL: .*_index\.zh\.md must not set url/);
});

test('the site audit reports each article under a hidden ancestor',t=>{
  const {write,check}=fixture(t);
  write('content/archive/_index.md',section+hidden+'---\n');
  for(const name of ['first','second'])
    write('content/archive/'+name+'.md',article.replace('p/article/','p/'+name+'/')+'params: {slots: [breadcrumb]}\n---\n');
  const errors=check(/requires an HTML page/);
  assert.match(errors,/first\.md requires an HTML page/);
  assert.match(errors,/second\.md requires an HTML page/);
  write('content/archive/_index.md',section+'---\n');
  check();
});

test('structure still inspects rendered pages absent from the site listing',t=>{
  const {write,check}=fixture(t);
  write('content/private.md',article.replace('url: p/article/\n','')+unlisted+'---\n');
  check(/private\.md.*requires a non-empty url/);
  write('content/private.md',article.replace('p/article/','p/private/')+unlisted+'params: {icon: missing-private-icon}\n---\n');
  check(/undefined icon "missing-private-icon"/);
  write('content/private.md',article.replace('p/article/','p/private/')+unlisted+'---\n');
  write('content/archive/_index.md',section+unlisted+'slug: invalid\n---\n');
  check(/Column URL: .*must not set slug/);
});

test('structure checks unlisted list icons and rejects list-only fields on articles',t=>{
  const {write,check}=fixture(t);
  write('content/archive/_index.md',section+unlisted+'params: {list_icon_folder: missing-folder}\n---\n');
  check(/undefined icon "missing-folder"/);
  write('content/archive/_index.md',section+'build: {list: local}\nparams: {list_icon_file: missing-file}\n---\n');
  check(/undefined icon "missing-file"/);
  write('content/archive/_index.md',section+'---\n');
  write('content/private.md',article.replace('p/article/','p/private/')+unlisted+'params: {list_icon_file: book}\n---\n');
  check(/list_icon_file.*only supported on list pages/);
});

test('structure checks URLs independently of the selected page template',t=>{
  const {write,check}=fixture(t);
  write('layouts/custom.html','Custom page');
  write('content/custom.md','---\ntitle: Custom\nlayout: custom\n---\n');
  check(/custom\.md.*requires a non-empty url/);
  write('content/custom.md','---\ntitle: Missing layout\n---\n');
  check(/custom\.md.*requires a non-empty url/);
});

test('structure checks unlisted articles independently of the page layout',t=>{
  const {write,check}=fixture(t);
  write('layouts/custom.html','{{ errorf "Unexpected custom page render" }}');
  for(const layout of ['custom','missing']) {
    const page='---\ntitle: Custom\nlayout: '+layout+'\n'+unlisted;
    write('content/custom.md',page+'---\n');
    check(/custom\.md.*requires a non-empty url/);
    write('content/custom.md',page+'url: p/custom/\n---\n');
    check();
  }
});

test('structure checks locally listed articles in a mounted section layout',t=>{
  const {write,check}=fixture(t);
  write('views/custom.html','{{ errorf "Unexpected mounted page render" }}');
  write('config/_default/module.toml','[[mounts]]\nsource="content"\ntarget="content"\n'+
    '[[mounts]]\nsource="views"\ntarget="layouts/news"\n[[mounts]]\nsource="layouts"\ntarget="layouts"\n');
  write('content/news/_index.md',section+'---\n');
  write('content/news/custom.md','---\ntitle: Custom\nlayout: custom\nbuild: {list: local}\n---\n');
  check(/custom\.md.*requires a non-empty url/);
});

test('structure retains site partials, shortcodes and their mount filters',t=>{
  const {write,check}=fixture(t);
  write('config/_default/module.toml','[[mounts]]\nsource="content"\ntarget="content"\n'+
    '[[mounts]]\nsource="views"\ntarget="layouts"\nfiles=["! _partials/unused.html","**"]\n');
  write('views/_shortcodes/probe.html','{{ errorf "Unexpected body render" }}');
  write('views/_partials/unused.html','{{ brokenUnselectedTemplate }}');
  write('views/_partials/entry-baseof/audit-column-urls.html','{{ errorf "Selected site partial" }}');
  write('views/news/custom.html','{{ errorf "Unexpected standalone render" }}');
  write('content/news/_index.md',section+'---\n');
  write('content/news/private.md',article.replace('page-article-norss','custom').replace('p/article/','p/private/')+unlisted+'---\n');
  check(/Selected site partial/);
  write('views/_partials/entry-baseof/audit-column-urls.html','{{ return true }}');
  check();
});

test('structure checks unlisted sections with a standalone layout',t=>{
  const {write,check}=fixture(t);
  write('layouts/archive.html','{{ errorf "Unexpected custom section render" }}');
  write('content/standalone/_index.md','---\ntitle: Archive\nlayout: archive\n'+unlisted+'slug: invalid\n---\n');
  check(/Column URL: .*must not set slug/);
});

test('layout folders with square brackets are literal paths',t=>{
  const {write,check}=fixture(t);
  write('layouts/archive[1]/custom.html','{{ errorf "Unexpected standalone render" }}');
  write('content/archive[1]/_index.md',section+'---\n');
  write('content/archive[1]/custom.md','---\ntitle: Custom\nlayout: custom\n'+unlisted+'---\n');
  check(/custom\.md.*requires a non-empty url/);
});
test('unlisted pages using standalone templates from an imported module still require a URL',t=>{
  const {site,write,check}=fixture(t);
  if(!fs.existsSync(path.join(site,'module/go.mod')))return t.skip('Requires the local Module');
  write('module/layouts/thirdparty.html','{{ errorf "Unexpected imported layout render" }}');
  write('content/other.md','---\ntitle: other\nlayout: thirdparty\n'+unlisted+'---\n');
  check(/other\.md.*requires a non-empty url/);
});

test('structure preserves Hugo output path diagnostics for overlapping HTML pages',t=>{
  const {write,check}=fixture(t);
  write('config/_default/hugo.toml','panicOnWarning=true\nprintPathWarnings=true\n');
  write('content/other.md',article+unlisted+'---\n');
  check(/Duplicate target paths: .*p[\\/]article[\\/]index\.html/);
});

test('structure isolates the validation segment from named site segments',t=>{
  const {write,check}=fixture(t);
  write('config/_default/segments.toml','[shycstructure]\nincludes=[{kind="robotstxt"}]\n');
  write('content/private.md',article.replace('url: p/article/\n','')+unlisted+'---\n');
  check(/private\.md.*requires a non-empty url/);
});

test('structure resolves the aggregate source as an ordinary section',t=>{
  const {write,check}=fixture(t);
  const aggregate=target=>write('content/all/_index.md',
    section.replace('page-collection-directory','page-collection-directory-all')+'params: {aggregate: '+target+'}\n---\n');
  aggregate('/books');
  check();
  aggregate('/absent');
  check(/cannot resolve aggregate.*\/absent/);
  aggregate('/child');
  check(/must reference an ordinary section/);
});

test('structure runs once even if the default language is not first in single and multi-host sites',t=>{
  const {site,write,check}=fixture(t);
  const original=fs.readFileSync(path.join(site,'hugo.toml'),'utf8');
  const reversed=original.replace('en.weight=1','en.weight=3');
  write('hugo.toml',reversed);
  check();
  write('selected.toml',reversed+'en.baseURL="https://en.test/"\nzh.baseURL="https://zh.test/"\n');
  write('hugo.toml','[invalid\n');
  check(null,[],{HUGO_CONFIG:'selected.toml'});
});

test('structure reads a configuration directory without a root configuration file',t=>{
  const {site,write,check}=fixture(t);
  const config=path.join(site,'hugo.toml');
  write('config/_default/hugo.toml',fs.readFileSync(config,'utf8'));
  fs.unlinkSync(config);
  check();
  write('extra/_index.md',section+'params: {refs: ["/missing"]}\n---\n');
  check(/params\.refs cannot resolve ref/);
});

test('the audit hook must run exactly once across all hosts',t=>{
  const {site,write}=fixture(t);
  const output=path.join(site,'public');
  assert.throws(()=>verifyAudit(output,'probe'),/found 0/);
  write('public/en/robots.txt','probe');
  verifyAudit(output,'probe');
  write('public/zh/robots.txt','probe');
  assert.throws(()=>verifyAudit(output,'probe'),/found 2/);
});
