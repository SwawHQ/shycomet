import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {listenOnLoopback} from '../../../check/browser/_shared/server.mjs';
import {fixtureEnvironment,fixtureSiteFiles,fixtureSitePages,directoryPage,setSearchSource,setRefs} from '../fixtures/site.mjs';
import {toolExecutable} from '../../../_shared/tools/operations.mjs';
import {readBreadcrumbData} from '../../../_shared/html/breadcrumb.mjs';
import {extractBlocks} from '../../../_shared/html/blocks.mjs';
import {extractTagAttribute as attr,extractStartTags} from '../../../_shared/html/markup.mjs';

const repository=fileURLToPath(new URL('../../../../../../',import.meta.url));
const parent=path.join(os.tmpdir(),'swaw/shycomet/rss-tests');
let work,source,output,limited;
const write=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
function build(name,extra='',sources={}) {
  const configuration=path.join(work,name+'.toml');write(configuration,extra);
  const destination=path.join(work,name);
  try {
    for(const [suffix,selection] of Object.entries(sources))
      setSearchSource(path.join(source,'content'),selection,[suffix]);
    const result=spawnSync(toolExecutable('hugo'),['--minify','--noBuildLock','--config','hugo.toml,'+configuration,'--destination',destination],
      {cwd:source,env:fixtureEnvironment(path.join(work,name+'-tools')),encoding:'utf8',timeout:60000,windowsHide:true});
    assert.ifError(result.error);assert.equal(result.status,0,result.stdout+result.stderr);return destination;
  } finally {
    if(Object.keys(sources).length)fixtureSitePages(source,['search']);
  }
}
const read=(directory,prefix,route)=>fs.readFileSync(path.join(directory,prefix,route),'utf8');
const urls=xml=>[...xml.matchAll(/<guid>([^<]+)<\/guid>/g)].map(match=>match[1]);
const limitOne='[services.rss]\nlimit=1\n';
const noFeeds='ignoreFiles=["/rss/"]\n[outputs]\nhome=["HTML"]\nsection=["HTML"]\n';
const rssSources={'':'rss','.zh':'rss','.ar':'rss'};
function searchGroups(destination) {
  const {groups,disabledRoots}=JSON.parse(read(destination,'site','search-index.json'));
  assert.deepEqual(disabledRoots,[]);
  assert.equal(groups.length,3);
  return Object.fromEntries(groups.map(group=>[group.root,group]));
}

before(()=>{
  fs.mkdirSync(parent,{recursive:true});work=fs.mkdtempSync(path.join(parent,'run-'));
  source=path.join(work,'site');fixtureSiteFiles(source);fixtureSitePages(source,['rss','search']);
  fs.cpSync(path.join(repository,'module'),path.join(source,'themes/shycomet'),{recursive:true});
  // Identical writes leave one file even when every language rebuilds the global manifest.
  const manifest=path.join(source,'themes/shycomet/layouts/_partials/feature-search/manifest.html');
  fs.appendFileSync(manifest,`
    {{- if not hugo.IsServer -}}
      {{- $counter := hugo.Sites.Default.Store -}}
      {{- $counter.Add "test.search.manifests" 1 -}}
      {{- if gt ($counter.Get "test.search.manifests") 1 -}}{{ errorf "Repeated search manifest" }}{{- end -}}
    {{- end -}}`);
  write(path.join(source,'hugo.toml'),[
    'theme="shycomet"','baseURL="https://example.test/base/"','defaultContentLanguage="en"','panicOnWarning=true',
    '[taxonomies]','[[cascade]]','build.publishResources=false',
    '[[cascade]]','target.path="/shared"','outputs=["RSS"]','[minify]','disableJS=true',
    '[markup.highlight]','noClasses=false',
    '[params.appearance]','palette="site/theme.css"',
    '[languages.en]','label="English"','locale="en-US"','weight=1',
    '[languages.zh]','label="中文"','locale="zh-Hans"','weight=2',
    '[languages.ar]','label="العربية"','locale="ar"','direction="rtl"','weight=3',
    '[outputs]','home=["HTML","RSS"]','section=["HTML","RSS"]','page=["HTML"]'
  ].join('\n'));
  for(const suffix of ['','.zh','.ar']) {
    write(path.join(source,'content/_index'+suffix+'.md'),'---\ntitle: Fixture\ndescription: RSS fixture.\nlayout: page-root-navigation\n---\n');
    for(const name of ['posts','posts/nested','category','empty','no-feed'])
      write(path.join(source,'content',name,'_index'+suffix+'.md'),directoryPage(name,name==='no-feed'?'outputs: [HTML]\n':''));
  }
  for(const suffix of ['','.zh'])for(const [name,date] of [['alpha','2026-01-01'],['nested/beta','2026-02-01'],['note','2026-03-01']])
    write(path.join(source,'content/posts',name,'index'+suffix+'.md'),'---\ntitle: '+name+'\nurl: p/'+path.basename(name)+'/\ndate: '+date+
      (name==='note'?'\nlayout: page-article-norss':'')+
      (name==='alpha'&&!suffix?'\naliases: [/old-alpha/]':'')+'\n---\nArticle.\n');
  for(const [name,fields] of Object.entries({unlisted:'build: {list: never}',draft:'draft: true',
    never:'build: {render: never}',linked:'build: {render: link}'}))
    write(path.join(source,'content/posts',name,'index.md'),'---\ntitle: '+name+'\nurl: p/'+name+'/\n'+fields+'\n---\nArticle.\n');
  setRefs(path.join(source,'content/category/_index.md'),["/posts/alpha"]);
  // .Pages can return the English fallback instead of the automatic Chinese section.
  write(path.join(source,'content/shared/_index.md'),directoryPage('Shared','sites: {matrix: {languages: [en]}, complements: {languages: [zh]}}'));
  write(path.join(source,'content/shared/links/_index.zh.md'),directoryPage('Links','outputs: [RSS]','refs: [/posts/alpha]'));
  output=build('normal');limited=build('limited',limitOne);
});
after(()=>{if(work){assert.equal(path.dirname(fs.realpathSync(work)),fs.realpathSync(parent));fs.rmSync(work,{recursive:true,force:true});}});

test('RSS instructions use actual language roots under a base path without enumerating categories',()=>{
  for(const prefix of ['','zh/','ar/']) {
    const html=read(output,prefix,'rss/index.html'),root='https://example.test/base/'+prefix;
    assert.deepEqual(extractBlocks(html,'h2').map(h=>attr(h.open,'id')),['all-articles','by-section']);
    assert.doesNotMatch(html,/HAHAHUGOSHORTCODE/);
    const code=extractBlocks(html,'pre')[0]?.inner||'';
    for(const suffix of ['','#...','?...','index.xml'])assert.ok(code.includes(root+'category1/category2/'+suffix));
    const anchors=extractStartTags(html,'a');
    assert.equal(anchors.filter(tag=>attr(tag,'href').endsWith('.xml')).length,1,'RSS page links only to the all-articles feed.');
    const feed=anchors.find(tag=>attr(tag,'href')==='/base/'+prefix+'index.xml');
    assert.ok(feed);assert.equal(attr(feed,'target'),'_blank');assert.equal(attr(feed,'rel'),'noopener noreferrer');
    assert.ok(!anchors.some(tag=>attr(tag,'href').includes('category1/category2')));
    assert.equal(fs.existsSync(path.join(output,prefix,'rss/index.xml')),false);
  }
});
test('aggregate sections reject local and inherited references but allow clearing them',()=>{
  const file=path.join(source,'content/category/_index.zh.md'),original=fs.readFileSync(file,'utf8');
  try {
    write(file,directoryPage('Combined','','aggregate: /posts/nested').replace('page-collection-directory','page-collection-directory-all'));
    const invalid=/params\.refs.*aggregate.*\/posts\/nested/;
    assert.throws(()=>build('inherited-aggregate-refs'),invalid);
    setRefs(file,['/posts/alpha']);
    assert.throws(()=>build('local-aggregate-refs'),invalid);
    setRefs(file,[]);
    const destination=build('clear-aggregate-refs');
    assert.deepEqual(urls(read(destination,'zh','category/index.xml')),['https://example.test/base/zh/p/beta/']);
  } finally {write(file,original);}
});

test('category feeds retain nested articles and references while excluding information pages',()=>{
  for(const prefix of ['','zh/']) {
    const url=name=>'https://example.test/base/'+prefix+'p/'+name+'/';
    for(const route of ['index.xml','posts/index.xml'])assert.deepEqual(urls(read(output,prefix,route)),['beta','alpha'].map(url));
    assert.deepEqual(urls(read(output,prefix,'posts/nested/index.xml')),['beta'].map(url));
    assert.deepEqual(urls(read(output,prefix,'category/index.xml')),['alpha'].map(url));
    assert.deepEqual(urls(read(output,prefix,'empty/index.xml')),[]);
    for(const route of ['no-feed/index.xml','p/alpha/index.xml'])assert.equal(fs.existsSync(path.join(output,prefix,route)),false);
  }
});
test('RSS item limits apply to home, parent and nested category feeds',()=>{
  for(const prefix of ['','zh/']) {
    for(const route of ['index.xml','posts/index.xml','posts/nested/index.xml'])
      assert.deepEqual(urls(read(limited,prefix,route)),['https://example.test/base/'+prefix+'p/beta/']);
    assert.deepEqual(urls(read(limited,prefix,'category/index.xml')),['https://example.test/base/'+prefix+'p/alpha/']);
  }
});

test('a local article can fill a section feed without displacing the homepage selection',()=>{
  const file=path.join(source,'content/posts/nested/local.md');
  try {
    write(file,'---\ntitle: Local\nurl: p/local/\ndate: 2026-04-01\nbuild: {list: local}\n---\nArticle.\n');
    const destination=build('local-limit',limitOne,rssSources);
    for(const feed of ['posts/index.xml','posts/nested/index.xml'])
      assert.deepEqual(urls(read(destination,'',feed)),['https://example.test/base/p/local/'],feed);
    assert.deepEqual(urls(read(destination,'','index.xml')),['https://example.test/base/p/beta/']);
    assert.deepEqual(searchGroups(destination)['/base/'].urls,['/base/p/beta/']);
  } finally {fs.rmSync(file,{force:true});}
});

test('limited feeds skip hidden articles and keep the order and dates of selected entries',()=>{
  const refs=path.join(source,'content/category/_index.md'),original=fs.readFileSync(refs);
  const post=name=>path.join(source,'content/posts',name+'.md');
  const articles={
    hidden:'date: 2026-05-01\nbuild: {render: link}',
    second:'date: 2026-04-01\npublishDate: 2026-03-05\nlastmod: 2026-04-10',
    first:'date: 2026-04-01\npublishDate: 2026-03-04\nlastmod: 2026-04-09',
    older:'date: 2026-03-01\nlastmod: 2026-06-01'
  };
  try {
    for(const [name,fields] of Object.entries(articles))
      write(post(name),'---\ntitle: '+name+'\nurl: p/'+name+'/\n'+fields+'\n---\nBody.\n');
    setRefs(refs,["/posts/second", "/posts/first", "/posts/older"]);
    const all=build('tie-all','[services.rss]\nlimit=0\n');
    const capped=build('tie-limited','[services.rss]\nlimit=2\n',rssSources);
    for(const feed of ['index.xml','posts/index.xml','category/index.xml']) {
      const xml=read(capped,'',feed);
      assert.deepEqual(urls(xml),urls(read(all,'',feed)).slice(0,2),feed);
      assert.deepEqual(urls(xml).map(u=>new URL(u).pathname).sort(),['/base/p/first/','/base/p/second/']);
      assert.match(xml,/<lastBuildDate>[^<]*10 Apr 2026/);
      assert.match(xml,/<pubDate>[^<]*05 Mar 2026/);
    }
    assert.deepEqual(urls(read(capped,'','category/index.xml')).map(u=>new URL(u).pathname),
      ['/base/p/second/','/base/p/first/']);
    assert.deepEqual(searchGroups(capped)['/base/'].urls,urls(read(capped,'','index.xml')).map(u=>new URL(u).pathname));
  } finally {
    write(refs,original);
    for(const name of Object.keys(articles))fs.rmSync(post(name),{force:true});
  }
});

test('preview rebuilds update limited feeds and transfer search indexing between languages',()=>previewSearch(''));
test('managed preview validates edits without publishing another Pagefind input',()=>previewSearch('managed-preview'));

async function previewSearch(session) {
  const probe=net.createServer();
  await listenOnLoopback(probe);
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const preview=path.join(work,session||'preview'),file=path.join(source,'content/posts/edge.md');
  const article=(date,fields='')=>'---\ntitle: Edge\nurl: p/edge/\ndate: '+date+'\n'+fields+'\n---\nArticle.\n';
  // Keep the most recent date in the tree unchanged. A new maximum can invalidate unrelated outputs.
  const older=article('2026-01-15'),newer=article('2026-02-15');
  write(file,older);
  const server=spawn(toolExecutable('hugo'),['server','--noBuildLock','--config','hugo.toml,'+path.join(work,'limited.toml'),
    '--destination',preview,'--renderToMemory=false','--disableLiveReload','--disableFastRender',
    '--bind','127.0.0.1','--port',String(port),'--baseURL','http://127.0.0.1:'+port+'/base/'],
    {cwd:source,env:{...fixtureEnvironment(path.join(work,'preview-tools')),HUGO_SHYC_SEARCH_SESSION:session},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let logs='',launchError;
  server.on('error',error=>{launchError=error;});
  for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs+=chunk;});
  const entry=path.join(source,'content/search/_index.md'),english=fs.readFileSync(entry,'utf8');
  const translation=path.join(source,'content/posts/alpha/index.zh.md'),chinese=fs.readFileSync(translation,'utf8');
  async function waitFor(name,disabled=false,slug='alpha') {
    const deadline=Date.now()+15000;let last;
    while(Date.now()<deadline) {
      if(launchError)throw launchError;
      assert.equal(server.exitCode,null,logs);
      try {
        for(const route of ['index.xml','posts/index.xml'])
          assert.deepEqual(urls(read(preview,'',route)).map(url=>new URL(url).pathname),['/base/p/'+name+'/'],route);
        const {groups,disabledRoots}=JSON.parse(read(preview,'site','search-index.json'));
        assert.deepEqual(disabledRoots,disabled?['/base/']:[]);
        assert.deepEqual(groups.map(g=>g.root),disabled?['/base/zh/','/base/ar/']:['/base/','/base/zh/','/base/ar/']);
        const zh=groups.find(g=>g.root==='/base/zh/');
        assert.deepEqual(zh.urls.sort(),['/base/zh/p/beta/','/base/zh/p/'+slug+'/'].sort());
        return;
      }catch(error){last=error;}
      await delay(100);
    }
    assert.fail('RSS or search did not update for '+name+'.\n'+last+'\n'+logs);
  }
  try {
    await waitFor('beta');
    assert.deepEqual(urls(read(preview,'zh','shared/index.xml')).map(url=>new URL(url).pathname),['/base/zh/p/alpha/']);
    if(session) {
      const manifest=path.join(preview,'site/search-index.json');
      assert.equal(JSON.parse(fs.readFileSync(manifest,'utf8')).previewSession,session);
      fs.unlinkSync(manifest); // indexSite consumes the startup manifest.
      async function edit(target,text,expected=/Total in \d+ ms/) {
        const offset=logs.length,deadline=Date.now()+15000;
        write(target,text);
        while(!expected.test(logs.slice(offset))) {
          assert.equal(server.exitCode,null,logs);
          assert.ok(Date.now()<deadline,logs);
          await delay(100);
        }
        assert(!fs.existsSync(manifest),'Preview published a second search manifest');
      }
      await edit(file,newer);
      assert.deepEqual(urls(read(preview,'','index.xml')).map(url=>new URL(url).pathname),['/base/p/edge/']);
      await edit(entry,english.replace('outputs: [HTML]','outputs: [HTML]\nbuild: {render: never}'));
      await edit(entry,english.replace('layout: page-article-rss','layout: []'),/requires params\.index\.source\.layout/);
      await edit(entry,english);
      return;
    }
    write(file,newer);await waitFor('edge');
    for(const render of ['link','never']) {
      write(file,article('2026-02-15','build: {render: '+render+'}'));await waitFor('beta');
      write(file,newer);await waitFor('edge');
    }
    write(file,older);await waitFor('beta');
    write(entry,english.replace('outputs: [HTML]','outputs: [HTML]\nbuild: {render: never}'));
    await waitFor('beta',true);
    write(translation,chinese.replace('url: p/alpha/','url: p/moved/'));
    await waitFor('beta',true,'moved');
    write(entry,english);await waitFor('beta',false,'moved');
    write(translation,chinese);await waitFor('beta');
  } finally {
    if(server.pid&&server.exitCode===null) {
      const closed=new Promise(resolve=>server.once('close',resolve));
      server.kill();await closed;
    }
    fs.unlinkSync(file);
    write(entry,english);write(translation,chinese);
  }
}

test('layout search keeps listed HTML articles when feeds are limited or disabled',()=>{
  const disabled=build('no-feeds',noFeeds);
  assert(!fs.existsSync(path.join(disabled,'index.xml')));
  assert(fs.existsSync(path.join(output,'old-alpha/index.html')));
  assert(fs.existsSync(path.join(output,'p/unlisted/index.html')));
  for(const destination of [output,limited,disabled]) {
    const groups=searchGroups(destination);
    for(const root of ['/base/','/base/zh/','/base/ar/']) {
      const group=groups[root];
      assert.deepEqual(group.source,{layout:'page-article-rss'});
      assert.deepEqual(group.urls.sort(),root==='/base/ar/'?[]:[root+'p/alpha/',root+'p/beta/']);
    }
  }
});

test('search preserves escaped paths and selection order across languages',()=>{
  const file=path.join(source,'content/posts/escaped.md');
  write(file,'---\ntitle: Escaped\nurl: p/文档/\ndate: 2026-01-15\n---\nArticle.\n');
  try {
    for(const sources of [{},rssSources]) {
      const groups=searchGroups(build(sources===rssSources?'escaped-rss':'escaped-layout','',sources));
      assert.deepEqual(groups['/base/'].urls,['/base/p/beta/','/base/p/%E6%96%87%E6%A1%A3/','/base/p/alpha/']);
      assert.deepEqual(groups['/base/zh/'].urls,['/base/zh/p/beta/','/base/zh/p/alpha/']);
      assert.deepEqual(groups['/base/ar/'].urls,[]);
    }
  } finally {fs.rmSync(file);}
});

const searchEntry=suffix=>path.join(source,'content/search/_index'+suffix+'.md');
const configureSearch=(suffix,fields)=>write(searchEntry(suffix),fs.readFileSync(searchEntry(suffix),'utf8').replace('outputs: [HTML]',fields));
test('only rendered search entries enable indexing and WebAssembly for their language',()=>{
  function check(destination,roots,disabledRoots) {
    if(roots.length) {
      const manifest=JSON.parse(read(destination,'site','search-index.json'));
      assert.deepEqual(manifest.groups.map(group=>group.root),roots);
      assert.deepEqual(manifest.disabledRoots,disabledRoots);
    } else {
      for(const name of ['site/search-index.json','pagefind','js/search'])
        assert.equal(fs.existsSync(path.join(destination,name)),false,name);
    }
    for(const root of [...roots,...disabledRoots])
      assert.equal(fs.existsSync(path.join(destination,root.slice('/base/'.length),'search/index.html')),roots.includes(root),root);
    const expected=roots.map(root=>root+'search/');
    if(roots.length)expected.push('/base/pagefind/pagefind-worker.js');
    const cloudflare=read(destination,'','_headers').split(/\r?\n\r?\n/)
      .filter(block=>block.includes('wasm-unsafe-eval')).map(block=>block.split(/\r?\n/)[0]);
    const edgeone=JSON.parse(read(destination,'','edgeone.json')).headers
      .filter(route=>route.headers.some(header=>header.value.includes('wasm-unsafe-eval'))).map(route=>route.source);
    assert.deepEqual(cloudflare.sort(),expected.sort());
    assert.deepEqual(edgeone.sort(),expected);
  }
  const custom=path.join(source,'layouts/page-search.en.html');
  try {
    write(custom,'{{ define "head-extra" }}<meta name="custom-search" content="en">{{ end }}');
    const overridden=build('search-custom-head');
    assert.match(read(overridden,'','search/index.html'),/custom-search/);
    check(overridden,['/base/','/base/zh/','/base/ar/'],[]);
  } finally {fs.rmSync(custom,{force:true});}
  const rssOnly=build('search-rss-only','[languages.ar]\ndisableKinds=["404","section","page"]\n[languages.ar.outputs]\nhome=["RSS"]\n');
  assert.ok(fs.existsSync(path.join(rssOnly,'ar/index.xml')));
  assert.equal(fs.existsSync(path.join(rssOnly,'ar/index.html')),false);
  check(rssOnly,['/base/','/base/zh/'],['/base/ar/']);
  try {
    configureSearch('','outputs: [HTML]\nbuild: {list: never}');
    configureSearch('.zh','outputs: [HTML]\nbuild: {render: never}');
    configureSearch('.ar','outputs: [HTML]\nbuild: {render: link}');
    check(build('search-unlisted'),['/base/'],['/base/zh/','/base/ar/']);
    fixtureSitePages(source,['search']);
    configureSearch('','outputs: [RSS]');
    fs.rmSync(searchEntry('.zh'));
    check(build('search-missing'),['/base/ar/'],['/base/','/base/zh/']);
    configureSearch('.ar','outputs: [HTML]\nbuild: {render: never}');
    check(build('search-disabled'),[],['/base/','/base/zh/','/base/ar/']);
  } finally {fixtureSitePages(source,['search']);}
});

test('content adapters contribute only rendered articles to feeds and search',()=>{
  const adapter=path.join(source,'content/posts/_content.gotmpl');
  write(adapter,`{{ range slice "always" "link" "never" }}
    {{ $name := printf "adapter-%s" . }}
    {{ $url := printf "p/%s/" $name }}
    {{ $.AddPage (dict "path" $name "title" $name "url" $url "params" (dict "url" $url)
      "layout" "page-article-rss" "build" (dict "render" . "list" "always")) }}
  {{ end }}`);
  try {
    const expected=['/base/p/adapter-always/','/base/p/alpha/','/base/p/beta/'];
    const layout=build('adapter-layout');
    for(const mode of ['always','link','never'])
      assert.equal(fs.existsSync(path.join(layout,'p/adapter-'+mode+'/index.html')),mode==='always');
    // A preview directory can retain an HTML file from an earlier render.
    const stale=path.join(work,'adapter-rss/p/adapter-link/index.html');
    write(stale,'Earlier article');
    for(const destination of [layout,build('adapter-rss','',rssSources)]) {
      assert.deepEqual(searchGroups(destination)['/base/'].urls.sort(),expected);
      for(const route of ['index.xml','posts/index.xml'])
        assert.deepEqual(urls(read(destination,'',route)).map(url=>new URL(url).pathname).sort(),expected);
    }
    assert.equal(fs.readFileSync(stale,'utf8'),'Earlier article');
  } finally {fs.rmSync(adapter);}
});

test('sharing the adapter build map keeps directory counts, breadcrumbs and language links in sync',()=>{
  const adapter=path.join(source,'content/posts/nested/_content.gotmpl');
  write(adapter,`{{ .EnableAllLanguages }}
  {{ $lang := .Site.Language.Lang }}
  {{ range slice "always" "link" "never" "translated" }}
    {{ $name := printf "adapter-%s" . }}
    {{ $url := printf "p/%s/" $name }}
    {{ $mode := . }}
    {{ if eq . "translated" }}{{ $mode = cond (eq $lang "zh") "always" "link" }}{{ end }}
    {{ $build := dict "render" $mode "list" "always" }}
    {{ $params := dict "url" $url "build" $build "slots" (slice "breadcrumb" "meta") }}
    {{ $.AddPage (dict "path" $name "title" $name "url" $url "params" $params "date" "2026-06-01"
       "layout" "page-article-rss" "build" $build) }}
  {{ end }}`);
  try {
    const directory=build('adapter-navigation');
    for(const prefix of ['','zh/']) {
      const base='/base/'+prefix;
      const expected=[base+'p/adapter-always/',base+'p/beta/'];
      if(prefix==='zh/')expected.push(base+'p/adapter-translated/');
      expected.sort();
      const rows=extractStartTags(read(directory,prefix,'posts/nested/index.html'),'a')
        .filter(tag=>tag.includes('data-list-entry')).map(tag=>attr(tag,'href')).filter(href=>href.startsWith(base+'p/'));
      assert.deepEqual(rows.sort(),expected);
      const entry=extractBlocks(read(directory,prefix,'posts/index.html'),'div',tag=>attr(tag,'data-kind')==='section')
        .find(row=>row.inner.includes(base+'posts/nested/'));
      assert.equal(attr(entry.open,'data-sort-count'),String(expected.length));
      const pagePath=prefix+'p/adapter-always/index.html';
      const {columns,error}=readBreadcrumbData(read(directory,'',pagePath),{directory,pagePath});
      assert.equal(error,'');
      assert.deepEqual(columns['/posts/nested/'].rows.map(row=>row.href).sort(),expected);
    }
    const links=extractStartTags(read(directory,'zh/','p/adapter-translated/index.html'),'link')
      .filter(tag=>attr(tag,'hreflang')).map(tag=>[attr(tag,'hreflang'),new URL(attr(tag,'href')).pathname]);
    assert.deepEqual(links,[['zh','/base/zh/p/adapter-translated/'],['x-default','/base/zh/p/adapter-translated/']]);
  } finally {fs.rmSync(adapter);}
});

const domains=['en','zh','ar'].map(lang=>'[languages.'+lang+']\nbaseURL="https://'+lang+'.example.org/"\n').join('');
test('multihost sites reject enabled search instead of publishing without an index',()=>{
  assert.throws(()=>build('multihost-search',domains),/Pagefind.*multihost/);
});

test('multihost sites need every search page disabled and link each host to its own sitemap',()=>{
  try {
    const disabled='outputs: [HTML]\nbuild: {render: never}';
    configureSearch('',disabled);
    configureSearch('.zh',disabled);
    assert.throws(()=>build('multihost-last-search',domains),/Pagefind.*multihost/);
    configureSearch('.ar',disabled);
    const destination=build('multihost-discovery','enableRobotsTXT=true\n'+domains+
      '[outputs]\nhome=["HTML","RSS","LLMS"]\n[outputFormats.LLMS]\nmediaType="text/plain"\nbaseName="llms"\nisPlainText=true\nnotAlternative=true\n');
    for(const lang of ['en','zh','ar']) {
      assert.ok(fs.existsSync(path.join(destination,lang,'sitemap.xml')));
      assert.ok(!fs.existsSync(path.join(destination,lang,'site/search-index.json')));
      for(const name of ['robots.txt','llms.txt'])
        assert.equal(read(destination,lang,name).match(/^Sitemap: (.+)$/m)?.[1],'https://'+lang+'.example.org/sitemap.xml',lang+'/'+name);
    }
  } finally {fixtureSitePages(source,['search']);}
});

test('languages can mix several layouts, limited RSS and a directory source',()=>{
  const layouts={layout:['page-article-rss','page-article-norss']};
  const groups=searchGroups(build('mixed',limitOne,{'':layouts,'.zh':'rss','.ar':'p/'}));
  assert.deepEqual(groups['/base/'].source,layouts);
  assert.deepEqual(groups['/base/'].urls.sort(),['/base/p/alpha/','/base/p/beta/','/base/p/note/','/base/rss/']);
  assert.deepEqual(groups['/base/zh/'].urls,['/base/zh/p/beta/']);
  assert.equal(groups['/base/ar/'].source,'p/');
  assert.deepEqual(groups['/base/ar/'].urls,[]);
});

test('layout search rejects empty names, empty lists and non-string layouts',()=>{
  for(const [i,layout] of [' ',[],42,['page-article-rss',false]].entries())
    assert.throws(()=>build('invalid-layout-'+i,'',{'':{layout}}),/params\.index\.source\.layout/);
});

test('RSS search follows each language homepage feed, including its limit and empty feeds',()=>{
  for(const destination of [build('rss-all-entries','',rssSources),build('rss-limited',limitOne,rssSources)]) {
    const groups=searchGroups(destination);
    for(const prefix of ['','zh/','ar/']) {
      const group=groups['/base/'+prefix];
      assert.equal(group.source,'rss');
      assert.deepEqual(group.urls,urls(read(destination,prefix,'index.xml')).map(url=>new URL(url).pathname));
    }
  }
});

test('rss-link and RSS search each require the language homepage feed',()=>{
  const noFeed='[outputs]\nhome=["HTML"]\n';
  assert.throws(()=>build('missing-home-feed','ignoreFiles=["/search/"]\n'+noFeed),
    /uses rss-link, but the language homepage has no RSS output/);
  assert.throws(()=>build('missing-search-feed',noFeeds,rssSources),
    /Search RSS source requires homepage RSS output/);
});

test('articles inherit each reference home layout unless a section or article overrides it',()=>{
  for(const suffix of ['','.zh','.ar']) {
    const home='_index'+suffix+'.md';
    const [,frontMatter]=fs.readFileSync(path.join(repository,'content',home),'utf8').split(/^---\s*$/m);
    write(path.join(source,'content',home),'---'+frontMatter+'---\n');
    write(path.join(source,'content/notes',home),directoryPage('Notes').replace('layout: page-article-rss','layout: page-article-norss'));
    for(const [bundle,layout] of [['home-default',''],['notes/section-default',''],['notes/page-override','layout: page-article-rss\n']]) {
      write(path.join(source,'content',bundle,'index'+suffix+'.md'),
        '---\ntitle: Article\nurl: p/'+path.basename(bundle)+'/\n'+layout+'---\nArticle body.\n');
    }
  }
  const destination=build('home-cascade');
  for(const prefix of ['','zh/','ar/']) {
    const feed=urls(read(destination,prefix,'index.xml'));
    for(const name of ['home-default','section-default','page-override']) {
      assert.match(read(destination,prefix,'p/'+name+'/index.html'),/Article body\./);
      assert.equal(feed.includes('https://example.test/base/'+prefix+'p/'+name+'/'),name!=='section-default',prefix+name);
    }
  }
});
