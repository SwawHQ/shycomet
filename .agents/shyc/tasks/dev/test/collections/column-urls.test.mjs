import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fixtureEnvironment,fixtureSiteFiles,fixtureSiteMounts,writeDelivery,fixtureDelivery,serviceWorkerPolicy} from '../fixtures/site.mjs';
import {toolExecutable} from '../../../_shared/tools/operations.mjs';
import {buildArguments} from '../../../build/run.mjs';
import {readHugoConfig} from '../../../_shared/hugo.mjs';
import {readBreadcrumbData} from '../../../_shared/html/breadcrumb.mjs';
import {extractCanonicalHref} from '../../../_shared/html/markup.mjs';
import {listenOnLoopback} from '../../../check/browser/_shared/server.mjs';

const repository=fileURLToPath(new URL('../../../../../../',import.meta.url));
const parent=path.join(fs.realpathSync(os.tmpdir()),'swaw/shycomet/column-url-policy-tests');
const suffixes=['','.zh','.ar'];
let work,source,output,configuration,buildNumber=0;
const write=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
const section=(fields='')=>'---\ntitle: Column\nlayout: page-collection-directory\nparams:\n  slots: [breadcrumb]\n'+fields+'---\n';

function build(config=configuration) {
  output=path.join(work,'public-'+buildNumber++);
  write(path.join(source,'hugo.toml'),config);
  return spawnSync(toolExecutable('hugo'),['--minify','--noBuildLock','--enableGitInfo=false','--destination',output],
    {cwd:source,env:fixtureEnvironment(work),encoding:'utf8',timeout:60000,windowsHide:true});
}
function passed(result) {assert.ifError(result.error);assert.equal(result.status,0,result.stdout+result.stderr);}
function rejected(result,detail,context='') {
  assert.ifError(result.error);assert.notEqual(result.status,0,'A column address override must fail the build.\n'+context);
  assert.match(result.stdout+result.stderr,/Column URL/);
  assert.match(result.stdout+result.stderr,detail);
}
function changed(file,text,check,config=configuration) {
  const previous=fs.existsSync(file)?fs.readFileSync(file,'utf8'):null;
  write(file,text);
  try {check(build(config));} finally {
    if(previous===null)fs.rmSync(file);else write(file,previous);
  }
}
const content=relative=>path.join(source,'content',relative);

before(()=>{
  fs.mkdirSync(parent,{recursive:true});work=fs.mkdtempSync(path.join(parent,'run-'));
  source=path.join(work,'site');output=path.join(work,'public');
  fixtureSiteFiles(source);
  fs.mkdirSync(path.join(source,'themes'),{recursive:true});
  fs.cpSync(path.join(repository,'module'),path.join(source,'themes/shycomet'),{recursive:true});
  writeDelivery(path.join(source,'assets'),fixtureDelivery(serviceWorkerPolicy('disable')));
  configuration='theme="shycomet"\nbaseURL="https://example.test/base/"\n'+
    'defaultContentLanguage="en"\n[params.appearance]\npalette="site/theme.css"\n[minify]\ndisableJS=true\n'+
    '[taxonomies]\n[outputs]\nhome=["HTML"]\nsection=["HTML"]\npage=["HTML"]\n'+
    '[languages.en]\nlabel="English"\nweight=1\n[languages.zh]\nlabel="中文"\nweight=2\n'+
    '[languages.ar]\nlabel="العربية"\ndirection="rtl"\nweight=3\n'+
    '[[cascade]]\n[cascade.build]\npublishResources=false\n'+fixtureSiteMounts;
  for(const suffix of suffixes) {
    write(content('_index'+suffix+'.md'),'---\ntitle: Home\ndescription: Column address policy fixture.\nlayout: page-article-norss\n---\nHome.\n');
    write(content('docs/_index'+suffix+'.md'),section());
    write(content('docs/child/_index'+suffix+'.md'),section());
    write(content('docs/child/item'+suffix+'.md'),'---\ntitle: Stable article\nurl: p/stable/\nlayout: page-article-norss\n---\nArticle.\n');
    write(content('leaf/_index'+suffix+'.md'),'---\ntitle: Flat aggregate\nlayout: page-collection-directory-all\nparams:\n  aggregate: /docs\n  slots: [breadcrumb]\n---\n');
  }
});

after(()=>{if(work){assert.equal(path.dirname(fs.realpathSync(work)),parent);fs.rmSync(work,{recursive:true,force:true});}});

test('directory columns keep natural URLs while articles keep independent URLs',()=>{
  passed(build());
  for(const prefix of ['','zh/','ar/']) {
    for(const route of ['docs/','docs/child/','leaf/','p/stable/']) {
      const html=fs.readFileSync(path.join(output,prefix,route,'index.html'),'utf8');
      assert.equal(extractCanonicalHref(html),'https://example.test/base/'+prefix+route);
    }
  }
});

test('column.json belongs to the published directory under each language root',()=>{
  for(const config of [configuration,'defaultContentLanguageInSubdir=true\n'+configuration]) {
    passed(build(config));
    assert.ok(!fs.existsSync(path.join(output,'columns')));
    for(const prefix of [config===configuration?'':'en/','zh/','ar/']) {
      const html=fs.readFileSync(path.join(output,prefix,'p/stable/index.html'),'utf8');
      const data=readBreadcrumbData(html,{directory:output});
      assert.equal(data.error,'');
      assert.equal(data.navigation.home,'/base/'+prefix);
      assert.equal(data.columnURLs['/docs/child/'],'/base/'+prefix+'docs/child/column.json');
      assert.ok(fs.existsSync(path.join(output,prefix,'docs/column.json')));
    }
  }
});

test('pages, aliases, feeds and other section formats cannot claim column.json',()=>{
  const check=result=>{
    assert.ifError(result.error);assert.notEqual(result.status,0);
    assert.match(result.stdout+result.stderr,/column\.json is reserved for navigation/);
  };
  const item=content('docs/child/item.md'),article=fs.readFileSync(item,'utf8');
  changed(item,article.replace('p/stable/','docs/column.json'),check);
  changed(item,article.replace('url:','aliases: [/docs/column.json/]\nurl:'),check);
  changed(item,article.replace('url:','aliases: [/docs/column.json/]\nurl:'),passed,'disableAliases=true\n'+configuration);
  changed(item,article.replace('p/stable/','p/column-json/'),passed);
  changed(content('column.json/_index.md'),section(),check);
  const feeds=configuration.replace('section=["HTML"]','section=["HTML","RSS"]');
  check(build(feeds+'\n[outputFormats.RSS]\nbaseName="column"\nmediaType="application/json"\n'));
  const json=configuration.replace('section=["HTML"]','section=["HTML","JSON"]');
  check(build(json+'\n[outputFormats.JSON]\nbaseName="column"\n'));
  passed(build(json));
  changed(content('docs/column.json'),'{}',passed);
  changed(content('docs/column.json'),'{}',check,configuration.replace('publishResources=false','publishResources=true'));
});

test('bundle attachments reserve column.json only when published, including through a link',t=>{
  const file=content('story/index.md'),attachment=content('story/nested/column.json');
  write(attachment,'{}');
  t.after(()=>fs.rmSync(attachment));
  const page='---\ntitle: Story\nlayout: page-article-norss\nurl: story/\n'+
    'resources:\n  - src: nested/column.json\n    name: alias.json\n---\n';
  const check=result=>{
    assert.ifError(result.error);assert.notEqual(result.status,0);
    assert.match(result.stdout+result.stderr,/story\/nested\/column\.json.*reserved for navigation/);
  };
  changed(file,page,passed);
  assert.ok(!fs.existsSync(path.join(output,'story/nested/column.json')));
  changed(file,page,check,configuration.replace('publishResources=false','publishResources=true'));
  changed(file,page+'[Download](alias.json)',check);
});

test('column protection follows the files Hugo actually copies from a static mount',async t=>{
  // Use a path without a generated column so the final file identifies the static copy.
  const probe=path.join(source,'external/docs/column.json');
  write(probe,'{}');
  t.after(()=>fs.rmSync(probe));
  for(const files of [[],['! **/column.json'],['**/*.json','! docs/column.json'],['! docs/column.json','**/*.json'],
    ['/DOCS/*.json'],['! docs'],['**/*.json','!**/column.json']]) {
    const mount='\n[[module.mounts]]\nsource="external"\ntarget="static/probe"\nfiles='+JSON.stringify(files)+'\n';
    passed(build(configuration+mount));
    const config=await readHugoConfig(source);
    const check=()=>buildArguments({destination:output},source,config);
    if(fs.existsSync(path.join(output,'probe/docs/column.json')))assert.throws(check,/reserved for navigation/,JSON.stringify(files));
    else assert.doesNotThrow(check,JSON.stringify(files));
  }
});

test('fingerprinted directories are reserved at the deployment root, including feeds and aliases',()=>{
  const check=result=>{assert.ifError(result.error);assert.notEqual(result.status,0);assert.match(result.stdout+result.stderr,/reserved for fingerprinted assets/);};
  const item=content('docs/child/item.md'),article=fs.readFileSync(item,'utf8');
  changed(content('site/_index.md'),section(),check);
  changed(content('css/_index.md'),section().replace('title: Column','title: Feed\noutputs: [RSS]'),check,
    configuration.replace('section=["HTML"]','section=["HTML","RSS"]'));
  check(build(configuration.replace('home=["HTML"]','home=["HTML","RSS"]')+'\n[outputFormats.RSS]\npath="js"\n'));
  changed(item,article.replace('p/stable/','js/article/'),check);
  changed(item,article.replace('url:','aliases: [/media/content/old/]\nurl:'),check);
  changed(item,article.replace('p/stable/','site-map/'),passed,configuration.replace('/base/','/site/'));
  changed(content('site/_index.zh.md'),section(),passed);
  changed(content('site/_index.md'),section().replace('title: Column','title: Draft\nbuild: {render: never, list: never}'),passed);
});

test('reserved alias paths only fail when Hugo actually writes redirects',()=>{
  const file=content('news/_index.md'),alias='aliases: [/site/rss-old/]\n';
  const feeds=configuration.replace('section=["HTML"]','section=["HTML","RSS"]');
  changed(file,section('outputs: [RSS]\n'+alias),passed,feeds);
  assert.ok(fs.existsSync(path.join(output,'news/index.xml')));
  assert.ok(!fs.existsSync(path.join(output,'site/rss-old/index.html')));
  changed(file,section(alias),passed,'disableAliases=true\n'+configuration);
  assert.ok(fs.existsSync(path.join(output,'news/index.html')));
  assert.ok(!fs.existsSync(path.join(output,'site/rss-old/index.html')));
  changed(file,section(alias),result=>{
    assert.ifError(result.error);
    assert.notEqual(result.status,0);
    assert.match(result.stdout+result.stderr,/reserved for fingerprinted assets/);
  },feeds);
});

test('an RSS-only homepage does not change the language root for column URLs',()=>{
  passed(build(configuration.replace('home=["HTML"]','home=["RSS"]')));
  for(const prefix of ['','zh/','ar/']) {
    assert.ok(fs.existsSync(path.join(output,prefix,'index.xml')));
    assert.ok(fs.existsSync(path.join(output,prefix,'docs/child/column.json')));
    const item=fs.readFileSync(path.join(output,prefix,'p/stable/index.html'),'utf8');
    assert.equal(readBreadcrumbData(item).columnURLs['/docs/child/'],'/base/'+prefix+'docs/child/column.json');
    const html=fs.readFileSync(path.join(output,prefix,'docs/index.html'),'utf8');
    assert.equal(extractCanonicalHref(html),'https://example.test/base/'+prefix+'docs/');
  }
});

test('site-wide column checks and image icons keep shared partials cached',()=>{
  const page=content('cache-probe.md'),layout=path.join(source,'layouts/page-cache-probe.html');
  const adapter=content('docs/_content.gotmpl');
  const marker=path.join(source,'layouts/_partials/cache-marker.html');
  write(page,'---\ntitle: Cache probe\nurl: cache-probe/\nlayout: page-cache-probe\n---\n');
  write(marker,'{{ return . }}');
  // Exercise both real audits with more distinct URLs than the shared cache can hold.
  write(adapter,`{{ $build := dict "render" "link" "list" "always" }}
    {{ $params := dict "probe" true "icon" (dict "image" "site/favicon.link.svg") }}
    {{ range seq 1001 }}
      {{ $.AddPage (dict "path" (printf "probe-%d" .) "title" "Probe" "build" $build "params" $params) }}
    {{ end }}`);
  write(layout,`{{ $pages := where .Site.RegularPages "Params.probe" true }}
    {{ $urls := slice }}
    {{ range $pages }}{{ $urls = $urls | append .RelPermalink }}{{ end }}
    {{ if ne (len (uniq $urls)) 1001 }}{{ errorf "Missing probe URLs" }}{{ end }}
    {{ $before := partialCached "cache-marker.html" "before" "shared" }}
    {{ partial "entry-baseof/audit-column-urls.html" .Site }}
    {{ partial "entry-baseof/audit-content-icons.html" . }}
    {{ if ne $before (partialCached "cache-marker.html" "after" "shared") }}
      {{ errorf "Site-wide column or icon checks evicted a shared partial" }}
    {{ end }}cache-probe-ok`);
  try {
    passed(build());
    assert.match(fs.readFileSync(path.join(output,'cache-probe/index.html'),'utf8'),/cache-probe-ok/);
  } finally {for(const file of [page,layout,marker,adapter])fs.rmSync(file);}
});

test('percent signs in deployment prefixes preserve column and article paths',()=>{
  for(const prefix of ['a%25b/','100%25/']) {
    const config='disablePathToLower=true\n'+configuration.replace('https://example.test/base/','https://example.test/'+prefix);
    changed(content('docs/Äpfel/_index.md'),section(),result=>{
      passed(result);
      for(const language of ['','zh/','ar/'])for(const route of ['docs/','docs/child/','leaf/','p/stable/']) {
        const html=fs.readFileSync(path.join(output,language,route,'index.html'),'utf8');
        assert.equal(decodeURIComponent(new URL(extractCanonicalHref(html)).pathname),'/'+decodeURIComponent(prefix)+language+route);
      }
      const article=fs.readFileSync(path.join(output,'zh/p/stable/index.html'),'utf8');
      const data=readBreadcrumbData(article,{directory:output});
      assert.equal(data.error,'');
      assert.equal(data.columnURLs['/docs/child/'],'/'+prefix+'zh/docs/child/column.json');
      const unicode=fs.readFileSync(path.join(output,'docs/Äpfel/index.html'),'utf8');
      assert.equal(decodeURIComponent(new URL(extractCanonicalHref(unicode)).pathname),'/'+decodeURIComponent(prefix)+'docs/Äpfel/');
    },config);
    changed(content('docs/child/_index.md'),section('url: changed/\n'),result=>rejected(result,/url/),config);
  }
});

test('ambiguous percent escapes in a literal deployment directory fail explicitly',()=>{
  for(const prefix of ['a%2520b/','a%252Fb/']) {
    const result=build(configuration.replace('https://example.test/base/','https://example.test/'+prefix));
    assert.ifError(result.error);assert.notEqual(result.status,0);
    assert.match(result.stdout+result.stderr,/baseURL path .*literal percent sign followed by two hexadecimal digits/);
  }
});

test('columns reject explicit URL and slug overrides',()=>{
  for(const field of ['url','slug']) {
    changed(content('docs/child/_index.md'),section(field+': changed/\n'),result=>rejected(result,new RegExp(field)));
  }
});

test('homepage address fields fail instead of being silently ignored',()=>{
  for(const field of ['url','slug'])changed(content('_index.md'),
    '---\ntitle: Home\ndescription: Policy fixture.\nlayout: page-article-norss\n'+field+': changed/\n---\n',
    result=>rejected(result,new RegExp(field)));
});

test('inherited column address fields are rejected',()=>{
  for(const field of ['url','slug'])changed(content('docs/_index.md'),
    section('cascade:\n  - target: {kind: section, path: /docs/child}\n    '+field+': inherited/\n'),
    result=>rejected(result,new RegExp(field)));
});

test('global and language-specific section permalinks cannot move columns away from their directory',()=>{
  for(const extra of ['\n[permalinks.section]\ndocs="/moved/:sections[last]/"\n',
    '\n[languages.zh.permalinks.section]\ndocs="/moved/:sections[last]/"\n',
    '\n[[permalinks]]\npattern="/moved/:sections[last]/"\n[permalinks.target]\nkind="section"\npath="/docs/**"\n',
    '\n[[permalinks]]\npattern="/moved/:sections[last]/"\n[permalinks.target]\nkind="section"\npath="/docs/**"\n[permalinks.target.sites.matrix]\nlanguages="zh"\n']) {
    const result=build(configuration+extra);
    rejected(result,/directory/,extra);
  }
});

test('an unrendered ancestor still rejects explicit address overrides',()=>{
  for(const field of ['url','slug'])changed(content('docs/_index.md'),
    section('build: {render: never, list: local, publishResources: false}\n'+field+': changed/\n'),
    result=>rejected(result,new RegExp(field)));
});

test('aliases preserve old links without changing the current column address',()=>{
  changed(content('docs/child/_index.md'),section('aliases: [/old-child/]\n'),passed);
  assert.equal(extractCanonicalHref(fs.readFileSync(path.join(output,'docs/child/index.html'),'utf8')),
    'https://example.test/base/docs/child/');
  const redirect=fs.readFileSync(path.join(output,'old-child/index.html'),'utf8');
  assert.equal(extractCanonicalHref(redirect),'https://example.test/base/docs/child/');
  assert.match(redirect,/http-equiv=.?refresh/i);
  assert.match(redirect,/url=https:\/\/example\.test\/base\/docs\/child\//i);
  changed(content('docs/child/_index.zh.md'),section('aliases: [/site/old-child/]\n'),passed);
  const translated=fs.readFileSync(path.join(output,'zh/site/old-child/index.html'),'utf8');
  assert.equal(extractCanonicalHref(translated),'https://example.test/base/zh/docs/child/');
});

test('standard Hugo case and Unicode URL normalization remains valid',()=>{
  changed(content('docs/UpperCase/_index.md'),section(),passed);
  assert.ok(fs.existsSync(path.join(output,'docs/uppercase/index.html')));
  changed(content('docs/中文+栏目/_index.md'),section(),passed);
  const html=fs.readFileSync(path.join(output,'docs/中文+栏目/index.html'),'utf8');
  assert.equal(decodeURIComponent(new URL(extractCanonicalHref(html)).pathname),'/base/docs/中文+栏目/');
});

test('case-preserving and accent-removing Hugo settings keep directory columns valid',()=>{
  const keepCase='disablePathToLower=true\n'+configuration;
  for(const name of ['UpperCase','Äpfel']) {
    changed(content('docs/'+name+'/_index.md'),section(),passed,keepCase);
    const html=fs.readFileSync(path.join(output,'docs',name,'index.html'),'utf8');
    assert.equal(decodeURIComponent(new URL(extractCanonicalHref(html)).pathname),'/base/docs/'+name+'/');
  }
  changed(content('docs/Äpfel/_index.md'),section(),passed,'disablePathToLower=true\nremovePathAccents=true\n'+configuration);
  const html=fs.readFileSync(path.join(output,'docs/Apfel/index.html'),'utf8');
  assert.equal(decodeURIComponent(new URL(extractCanonicalHref(html)).pathname),'/base/docs/Apfel/');
});

test('public column paths reject an intermediate directory without an index',()=>{
  changed(content('docs/virtual/child/_index.md'),section(),result=>{
    assert.notEqual(result.status,0);assert.match(result.stdout+result.stderr,/Public navigation:[\s\S]*_index\.md/);
  });
});

test('unlisted collections cannot bypass their own address check when path slots are disabled',()=>{
  const file=content('leaf/_index.md');
  const leaf=fields=>'---\ntitle: Unlisted aggregate\nlayout: page-collection-directory-all\nbuild: {list: never}\n'+fields+
    'params:\n  aggregate: /docs\n  slots: []\n---\n';
  changed(file,leaf(''),passed);
  assert.ok(fs.existsSync(path.join(output,'leaf/index.html')),'An unlisted collection can still render HTML.');
  const checks=[];
  for(const field of ['url','slug'])changed(file,leaf(field+': changed/\n'),result=>checks.push({result,detail:new RegExp(field),name:field}));
  const override='\n[[permalinks]]\npattern="/moved-leaf/"\n[permalinks.target]\nkind="section"\npath="/leaf"\n'+
    '[permalinks.target.sites.matrix]\nlanguages="en"\n';
  changed(file,leaf(''),result=>checks.push({result,detail:/directory/,name:'permalink'}),configuration+override);
  const statuses=JSON.stringify(checks.map(({result,name})=>({name,status:result.status})));
  for(const {result,detail} of checks)rejected(result,detail,statuses);
});

async function startPreview(t,directory) {
  const probe=net.createServer();
  await listenOnLoopback(probe);
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const base='http://127.0.0.1:'+port;
  const server=spawn(toolExecutable('hugo'),['server','--noBuildLock','--enableGitInfo=false','--disableLiveReload',
    '--bind','127.0.0.1','--port',String(port),'--baseURL',base,'--destination',path.join(directory,'public')],
    {cwd:directory,env:fixtureEnvironment(work),windowsHide:true,stdio:['ignore','pipe','pipe']});
  t.after(async()=>{
    if(server.pid&&server.exitCode===null) {
      const exited=new Promise(resolve=>server.once('exit',resolve));server.kill();await exited;
    }
  });
  let logs='',launchError;
  server.on('error',error=>{launchError=error;});
  server.stdout.on('data',chunk=>{logs+=chunk;});server.stderr.on('data',chunk=>{logs+=chunk;});
  async function until(check) {
    const deadline=Date.now()+10000;let last;
    while(Date.now()<deadline) {
      if(launchError)throw launchError;
      assert.equal(server.exitCode,null,logs);
      try {if(await check())return;}catch(error){last=error;}
      await delay(100);
    }
    assert.fail('Preview did not update: '+(last||'')+'\n'+logs);
  }
  return {base,until,get logs(){return logs;}};
}

for(const mode of ['ordinary','nested','aggregates','plain'])test('wide '+mode+' directory keeps shared partials in build and preview',async t=>{
  // Only the home probe reads the directory. Each visible child needs a row.
  const dir=path.join(work,'wide-'+mode),layouts=path.join(dir,'layouts');
  fs.cpSync(path.join(source,'themes/shycomet/layouts/_partials'),path.join(layouts,'_partials'),{recursive:true});
  write(path.join(dir,'hugo.toml'),'disableKinds=["rss","taxonomy","term","sitemap","404"]\n');
  const fields=mode==='plain'?'layout: page-article-norss\nparams: {aggregate: /outside}\n':'';
  write(path.join(dir,'content/docs/_index.md'),'---\ntitle: Docs\n'+fields+'build: {render: link}\n---\n');
  write(path.join(layouts,'section.html'),'{{ .Title }}');
  write(path.join(dir,'content/docs/_content.gotmpl'),`{{ $build := dict "render" "always" "list" "always" }}
    {{ $fields := ${mode==='aggregates'?'dict "layout" "page-collection-directory-all" "params" (dict "aggregate" "/outside")':'dict'} }}
    {{ range seq 1001 }}
      {{ $.AddPage (merge $fields (dict "path" (printf "c%d" .) "kind" "section" "title" "Child" "build" $build)) }}
    {{ end }}`);
  write(path.join(layouts,'page.html'),'{{ .Title }}');
  write(path.join(dir,'content/docs/branch/_index.md'),'---\ntitle: Branch\n---\n');
  write(path.join(dir,'content/docs/branch/local.md'),'---\ntitle: Local\ndate: 2024-01-01\n---\n');
  if(mode!=='ordinary') {
    write(path.join(dir,'content/outside/_index.md'),'---\ntitle: Source\n---\n');
    write(path.join(dir,'content/outside/story.md'),'---\ntitle: Story\ndate: 2025-01-01\n---\n');
  }
  if(mode==='nested'||mode==='plain') {
    write(path.join(dir,'content/docs/branch/all/_index.md'),
      '---\ntitle: All\nlayout: page-collection-directory-all\nparams: {aggregate: /outside}\n---\n');
  }
  write(path.join(layouts,'_partials/cache-marker.html'),'{{ return . }}');
  write(path.join(layouts,'home.html'),`{{ $docs := site.GetPage "/docs" }}
    {{ $before := partialCached "cache-marker.html" "before" "shared" }}
    {{ $rows := partial "feature-browse/collection/rows/section-inputs.html" $docs }}
    {{ $links := partial "feature-browse/directory/links.html" site }}
    {{- range $rows.children -}}
      {{- if eq .page.Path "/docs/branch" -}}{{ .count }}:{{ .date.Format "2006" }}:{{- end -}}
    {{- end -}}
    {{ len $rows.children }}:{{ len (index $links.aggregates "/outside" | default slice) }}:{{ partialCached "cache-marker.html" "after" "shared" }}`);
  const destination=path.join(dir,'build');
  const result=spawnSync(toolExecutable('hugo'),['--noBuildLock','--destination',destination],{
    cwd:dir,env:fixtureEnvironment(work),encoding:'utf8',timeout:60000,windowsHide:true
  });
  passed(result);
  const full=fs.readFileSync(path.join(destination,'index.html'),'utf8').trim();
  const {base,until}=await startPreview(t,dir);
  let html;
  await until(async()=>{
    const response=await fetch(base,{signal:AbortSignal.timeout(1500)});
    html=await response.text();return response.ok;
  });
  // Branch count and latest year, visible children, aggregate declarations, cache marker.
  const expected={ordinary:'1:2024:1002:0:before',nested:'2:2025:1002:1:before',
    aggregates:'1:2024:1002:1001:before',plain:'2:2025:1002:1:before'}[mode];
  assert.deepEqual({full,preview:html.trim()},{full:expected,preview:expected});
});

test('preview checks edited column URLs and recovers after removing the override',{timeout:60000},async t=>{
  const file=content('docs/child/_index.md'),original=fs.readFileSync(file,'utf8');
  write(path.join(source,'hugo.toml'),configuration);
  const preview=await startPreview(t,source),{base,until}=preview;
  async function current(title) {
    const response=await fetch(base+'/docs/child/',{signal:AbortSignal.timeout(1500),headers:{Connection:'close'}});
    return response.status===200&&(await response.text()).includes('<title>'+title+' - Home</title>');
  }
  try {
    await until(()=>current('Column'));
    for(const field of ['url','slug']) {
      const offset=preview.logs.length;
      write(file,original.replace('---\n','---\n'+field+': /changed-column/\n'));
      await until(()=>new RegExp('Column URL:[^\\r\\n]*\\b'+field+'\\b').test(preview.logs.slice(offset)));
      const title='Recovered '+field;
      write(file,original.replace('title: Column','title: '+title));
      await until(()=>current(title));
    }
  } finally {
    write(file,original);
  }
});
