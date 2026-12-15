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
import {fixtureEnvironment,fixtureSiteFiles,fixtureSitePages,directoryPage,setSearchSource} from '../fixtures/site.mjs';
import {toolExecutable} from '../../../_shared/tools/operations.mjs';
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
  write(path.join(source,'hugo.toml'),[
    'theme="shycomet"','baseURL="https://example.test/base/"','defaultContentLanguage="en"','panicOnWarning=true',
    '[taxonomies]','[[cascade]]','build.publishResources=false','[minify]','disableJS=true',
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
  write(path.join(source,'content/category/_map.toml'),'refs = ["/posts/alpha"]\n');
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

test('limited home and section feeds follow a previously excluded article across preview rebuilds',async()=>{
  const probe=net.createServer();
  await listenOnLoopback(probe);
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const preview=path.join(work,'preview'),file=path.join(source,'content/posts/edge.md');
  const article=(date,fields='')=>'---\ntitle: Edge\nurl: p/edge/\ndate: '+date+'\n'+fields+'\n---\nArticle.\n';
  // Keep the most recent date in the tree unchanged. A new maximum can invalidate unrelated outputs.
  const older=article('2026-01-15'),newer=article('2026-02-15');
  write(file,older);
  const server=spawn(toolExecutable('hugo'),['server','--noBuildLock','--config','hugo.toml,'+path.join(work,'limited.toml'),
    '--destination',preview,'--renderToMemory=false','--disableLiveReload','--disableFastRender',
    '--bind','127.0.0.1','--port',String(port),'--baseURL','http://127.0.0.1:'+port+'/base/'],
    {cwd:source,env:fixtureEnvironment(path.join(work,'preview-tools')),windowsHide:true,stdio:['ignore','pipe','pipe']});
  let logs='',launchError;
  server.on('error',error=>{launchError=error;});
  for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs+=chunk;});
  async function waitFor(name) {
    const deadline=Date.now()+15000;let last;
    while(Date.now()<deadline) {
      if(launchError)throw launchError;
      assert.equal(server.exitCode,null,logs);
      try {
        for(const route of ['index.xml','posts/index.xml'])
          assert.deepEqual(urls(read(preview,'',route)).map(url=>new URL(url).pathname),['/base/p/'+name+'/'],route);
        return;
      }catch(error){last=error;}
      await delay(100);
    }
    assert.fail('Limited RSS did not update for '+name+'.\n'+last+'\n'+logs);
  }
  try {
    await waitFor('beta');
    write(file,newer);await waitFor('edge');
    for(const render of ['link','never']) {
      write(file,article('2026-02-15','build: {render: '+render+'}'));await waitFor('beta');
      write(file,newer);await waitFor('edge');
    }
    write(file,older);await waitFor('beta');
  } finally {
    if(server.pid&&server.exitCode===null) {
      const closed=new Promise(resolve=>server.once('close',resolve));
      server.kill();await closed;
    }
    fs.unlinkSync(file);
  }
});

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

test('only rendered search entries enable indexing and WebAssembly for their language',()=>{
  const entry=suffix=>path.join(source,'content/search/_index'+suffix+'.md');
  const configure=(suffix,fields)=>write(entry(suffix),fs.readFileSync(entry(suffix),'utf8').replace('outputs: [HTML]',fields));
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
  const rssOnly=build('search-rss-only','[languages.ar]\ndisableKinds=["404","section","page"]\n[languages.ar.outputs]\nhome=["RSS"]\n');
  assert.ok(fs.existsSync(path.join(rssOnly,'ar/index.xml')));
  assert.equal(fs.existsSync(path.join(rssOnly,'ar/index.html')),false);
  check(rssOnly,['/base/','/base/zh/'],['/base/ar/']);
  try {
    configure('','outputs: [HTML]\nbuild: {list: never}');
    configure('.zh','outputs: [HTML]\nbuild: {render: never}');
    configure('.ar','outputs: [HTML]\nbuild: {render: link}');
    check(build('search-unlisted'),['/base/'],['/base/zh/','/base/ar/']);
    fixtureSitePages(source,['search']);
    configure('','outputs: [RSS]');
    fs.rmSync(entry('.zh'));
    check(build('search-missing'),['/base/ar/'],['/base/','/base/zh/']);
    configure('.ar','outputs: [HTML]\nbuild: {render: never}');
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
