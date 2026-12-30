import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fixtureEnvironment,directoryPage,fixtureSiteFiles,fixtureSitePages,setRefs,panelPage} from '../fixtures/site.mjs';
import {toolExecutable} from '../../../_shared/tools/operations.mjs';
import {inspect as inspectSitemap} from '../../../check/sitemap/inspect.mjs';
import {inspect as inspectLlms} from '../../../check/llms/inspect.mjs';
import {extractStartTags,extractTagAttribute,extractMetaContent,decodeHtmlAttribute,extractExternalScriptSrcs} from '../../../_shared/html/markup.mjs';
import {inspect as inspectScripts} from '../../../check/html/scripts/inspect.mjs';
import {extractBlocks,stripRawText} from '../../../_shared/html/blocks.mjs';
import {readBreadcrumbData,readNavigationResource} from '../../../_shared/html/breadcrumb.mjs';
import {loadChromium} from '../../../_shared/browser/runtime.mjs';
import {createStaticSiteServer} from '../../../check/browser/_shared/server.mjs';
import {gotoAndWait} from '../../../check/browser/_shared/page.mjs';
import {readFieldValue} from '../../../../../../module/assets/js/browse/navigation-state.contract.js';

const repository=fileURLToPath(new URL('../../../../../../',import.meta.url));
const parent=path.join(fs.realpathSync(os.tmpdir()),'swaw/shycomet/directory-references-tests');
const locales=[['',''],['.zh','/zh'],['.ar','/ar']];
let work,source,output;
function write(file,text) {fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);}
function article(title,fields='') {return '---\ntitle: '+title+'\ndescription: Description for '+title+'.\ndate: 2026-01-01\n'+
  (/^url:/m.test(fields)?'':'url: p/'+title.toLowerCase().split(' ')[0]+'/\n')+fields+'\n---\nArticle body.\n';}
function build(directory=source,destination=output) {
  return spawnSync(toolExecutable('hugo'),['--minify','--noBuildLock','--enableGitInfo=false','--destination',destination],
    {cwd:directory,env:fixtureEnvironment(work),encoding:'utf8',timeout:30000,windowsHide:true});
}
function passed(result) {assert.ifError(result.error);assert.equal(result.status,0,result.stdout+result.stderr);}
function read(route,file='index.html',directory=output) {return fs.readFileSync(path.join(directory,route,file),'utf8');}
function debug(prefix='') {return JSON.parse(read(prefix,'directory.json'));}
function sources(html,directory=output) {
  const data=readBreadcrumbData(html,{directory});assert.equal(data.error,'');return data.sources;
}
before(()=>{
  fs.mkdirSync(parent,{recursive:true});work=fs.mkdtempSync(path.join(parent,'run-'));
  source=path.join(work,'site');output=path.join(work,'public');
  fixtureSiteFiles(source);
  fixtureSitePages(source,['appearance','language','my','rss','powered-by']);
  fs.mkdirSync(path.join(source,'themes'),{recursive:true});
  fs.cpSync(path.join(repository,'module'),path.join(source,'themes/shycomet'),{recursive:true});
  write(path.join(source,'hugo.toml'),'theme="shycomet"\nbaseURL="https://example.test/"\ndefaultContentLanguage="en"\nenableRobotsTXT=true\nprintPathWarnings=true\npanicOnWarning=true\n'+
    '[minify]\ndisableJS=true\n[params.appearance]\npalette="site/theme.css"\n[languages.en]\nlabel="English"\nweight=1\n[languages.zh]\nlabel="中文"\nweight=2\n[languages.ar]\nlabel="العربية"\ndirection="rtl"\nweight=3\n'+
    '[taxonomies]\n[[cascade]]\n[cascade.build]\npublishResources=false\n[outputs]\nhome=["HTML","RSS","LLMS","DIRECTORY"]\nsection=["HTML","RSS"]\npage=["HTML"]\n'+
    '[outputFormats.LLMS]\nmediaType="text/plain"\nbaseName="llms"\nisPlainText=true\nnotAlternative=true\n'+
    '[outputFormats.DIRECTORY]\nmediaType="application/json"\nbaseName="directory"\nisPlainText=true\nnotAlternative=true\n');
  write(path.join(source,'layouts/home.directory.json'),
    '{{- $members := partialCached "feature-browse/directory/index.html" .Site .Site.Language.Lang -}}'+
    '{{- $links := partialCached "feature-browse/directory/links.html" .Site .Site.Language.Lang -}}'+
    '{{- $index := dict "direct" $members.direct "recursive" $members.recursive "incoming" $links.incoming -}}'+
    '{{- $out := dict -}}{{- range $kind := slice "direct" "recursive" "incoming" -}}{{- $groups := dict -}}'+
    '{{- range $key, $pages := index $index $kind -}}{{- $items := slice -}}{{- range $pages -}}'+
    '{{- $items = $items | append (dict "path" .Path "url" .RelPermalink) -}}{{- end -}}'+
    '{{- $groups = merge $groups (dict $key $items) -}}{{- end -}}{{- $out = merge $out (dict $kind $groups) -}}{{- end -}}{{ $out | jsonify }}');
  for(const [suffix] of locales) {
    write(path.join(source,'content/_index'+suffix+'.md'),article('Home','layout: page-article-norss').replace(/^url:.*\n/m,''));
    write(path.join(source,'content/library/_index'+suffix+'.md'),directoryPage('Library'));
    for(const section of ['original','references','references/nested','second'])
      write(path.join(source,'content/library',section,'_index'+suffix+'.md'),directoryPage(section));
    write(path.join(source,'content/library/original/item/index'+suffix+'.md'),article('Shared '+suffix,'url: p/'+(suffix==='.zh'?'translated-item':'item')+'/'));
    write(path.join(source,'content/library/original/second/index'+suffix+'.md'),article('Second '+suffix));
    write(path.join(source,'content/all/_index'+suffix+'.md'),article('All','layout: page-collection-directory-all\nparams:\n  aggregate: /library\n  slots: [breadcrumb]').replace(/^url:.*\n/m,''));
  }
  setRefs(path.join(source,'content/library/references/_index.md'),['/library/original/item/']);
  setRefs(path.join(source,'content/library/references/nested/_index.md'),['/library/original/item','/library/original/second']);
  setRefs(path.join(source,'content/library/second/_index.md'),['/library/original/item']);
});
after(()=>{if(work){assert.equal(path.dirname(fs.realpathSync(work)),parent);fs.rmSync(work,{recursive:true,force:true});}});

test('articles require an explicit URL and the Module article archetype supplies one',()=>{
  const file=path.join(source,'content/library/url-contract.md');
  try {
    for(const fields of ['', 'slug: legacy-only', 'url: ""', 'url: "   "']) {
      write(file,article('URL contract').replace(/^url:.*\n/m,'').replace('\n---\nArticle body.','\n'+fields+'\n---\nArticle body.'));
      const result=build(source,path.join(work,'url-contract'));
      assert.notEqual(result.status,0,fields+' must fail');
      assert.match(result.stdout+result.stderr,/requires a non-empty url field/);
    }
  } finally {fs.rmSync(file,{force:true});}
  const generatedDirectory=path.join(source,'content/library/URL Contract'),generated=path.join(generatedDirectory,'index.md');
  try {
    const result=spawnSync(toolExecutable('hugo'),['new','content','library/URL Contract/index.md','--kind','page-article-rss'],
      {cwd:source,env:fixtureEnvironment(work),encoding:'utf8',windowsHide:true,timeout:30000});
    passed(result);
    const text=fs.readFileSync(generated,'utf8');
    assert.ok(text.includes('url: "p/url-contract/"'));assert.doesNotMatch(text,/^slug:/m);
  } finally {
    fs.rmSync(generated,{force:true});
    if(fs.existsSync(generatedDirectory))fs.rmdirSync(generatedDirectory);
  }
});

test('collection layouts bind their sources and reject conflicting front matter',()=>{
  const directory=path.join(source,'content/library/layout-contract');
  try {
    for(const [layout,params,message,outputs='outputs: [HTML]\n'] of [
      ['page-collection-directory-all','',/needs aggregate with an absolute section path/],
      ['page-collection-directory-all','',/needs aggregate with an absolute section path/,'outputs: [RSS]\nbuild: {list: never}\n'],
      ['page-collection-products-all','',/needs aggregate with an absolute section path/],
      ['page-collection-directory-all','aggregate: library',/needs aggregate with an absolute section path/],
      ['page-collection-products-all','aggregate: ["/library"]',/needs aggregate with an absolute section path/],
      ['page-collection-directory-all','aggregate: /missing',/cannot resolve aggregate/],
      ['page-collection-products-all','aggregate: /library/original/item',/must reference an ordinary section/],
      ...['page-collection-directory-name-only','page-collection-directory','page-collection-products','page-collection-language','page-collection-appearance']
        .map(layout=>[layout,'aggregate: /library',/does not accept aggregate/]),
      ['page-collection-directory','list: directory',/remove params\.list/],
      ['page-collection-directory','list_icons: "false"',/params\.list_icons must be a boolean/],
      ['page-collection-directory','icon: true',/icon must be an SVG name or an object/],
      ['page-collection-language','',/needs outputs: \[HTML\]/,''],
      ['page-collection-appearance','',/needs outputs: \[HTML\]/,'']
    ]) {
      write(path.join(directory,'_index.md'),'---\ntitle: Layout contract\nlayout: '+layout+'\n'+outputs+'params:\n  '+params+'\n---\n');
      const result=build(source,path.join(work,'invalid-layout'));
      assert.ifError(result.error);assert.notEqual(result.status,0,layout+' '+params+' must fail.');
      assert.match(result.stdout+result.stderr,message);
    }
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});

test('page descriptions override localized home defaults and missing defaults fail the build',()=>{
  const homes=locales.map(([suffix,prefix])=>{
    const file=path.join(source,'content/_index'+suffix+'.md');
    return {file,prefix,original:fs.readFileSync(file,'utf8'),description:'Home default '+(prefix||'/en')};
  });
  const destination=path.join(work,'home-descriptions');
  try {
    for(const home of homes)write(home.file,home.original.replace(/^description:.*$/m,'description: '+home.description));
    passed(build(source,destination));
    for(const home of homes) {
      for(const route of ['','library'])
        assert.equal(extractMetaContent(read(home.prefix+'/'+route,'index.html',destination),'description'),home.description);
      const articlePath=home.prefix==='/zh'?'p/translated-item':'p/item';
      assert.equal(extractMetaContent(read(home.prefix+'/'+articlePath,'index.html',destination),'description'),
        'Description for Shared '+(home.prefix?'.'+home.prefix.slice(1):'')+'.');
      assert.ok(read(home.prefix,'llms.txt',destination).split(/\r?\n/).includes('> '+home.description));
    }
    write(homes[0].file,homes[0].original.replace(/^description:.*\r?\n/m,''));
    const result=build(source,path.join(work,'missing-home-description'));
    assert.notEqual(result.status,0);
    assert.match(result.stdout+result.stderr,/homepage description is empty for language "en"/);
  } finally {for(const home of homes)write(home.file,home.original);}
});

test('meta controls article metadata, chapters and schema independently of breadcrumb navigation',()=>{
  const file=path.join(source,'content/library/original/item/index.md'),original=fs.readFileSync(file,'utf8');
  const schemas=(html,type='BlogPosting')=>[...html.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/g)]
    .filter(match=>extractTagAttribute(match[1],'type')==='application/ld+json')
    .map(match=>JSON.parse(match[2])).filter(schema=>schema['@type']===type);
  let expected,expectedMetadata,expectedNavigation;
  try {
    for(const slots of [undefined,['breadcrumb','meta'],['meta','breadcrumb'],['meta'],['breadcrumb'],[]]) {
      const enabled=slots??['breadcrumb','meta'],breadcrumb=enabled.includes('breadcrumb'),meta=enabled.includes('meta');
      write(file,(slots===undefined?original:original.replace('\n---\n','\nparams:\n  slots: '+JSON.stringify(slots)+'\n---\n'))
        .replace('Article body.','Article body.\n\n## Details\n\nDetails body.'));
      const name=slots===undefined?'inherited':slots.join('-')||'none';
      const destination=path.join(work,'article-slots-'+name);passed(build(source,destination));
      const html=read('p/item','index.html',destination),articleSchemas=schemas(html);
      assert.equal(articleSchemas.length,meta?1:0,'The meta slot must control BlogPosting.');
      if(meta) {
        expected??=articleSchemas;
        assert.deepEqual(articleSchemas,expected,'Breadcrumb navigation must not change article schema.');
      }
      const metadata=extractBlocks(html,'aside',tag=>extractTagAttribute(tag,'id')==='document-aside');
      assert.equal(metadata.length,meta?1:0,'The meta slot must control the visible metadata.');
      const chapters=extractBlocks(html,'a',tag=>extractTagAttribute(tag,'href')==='#main'&&(extractTagAttribute(tag,'class')||'').split(/\s+/).includes('document-toc'));
      assert.equal(chapters.length,meta?1:0,'The meta slot must control chapters.');
      assert.equal(/id=["']?document-aside-toggle/.test(html),meta,'The meta slot must control the article aside.');
      const paths=extractBlocks(html,'nav',tag=>(extractTagAttribute(tag,'class')||'').split(/\s+/).includes('document-meta__row--breadcrumb'));
      assert.equal(paths.length,meta?4:0,'Metadata must retain the physical directory and all three reference paths.');
      if(meta) {
        expectedMetadata??=metadata[0].html;
        assert.equal(metadata[0].html,expectedMetadata,'Breadcrumb navigation must not change article metadata.');
      }
      const root=extractStartTags(html,'html')[0];
      assert.equal(extractTagAttribute(root,'data-has-breadcrumb-columns')==='true',breadcrumb,'The breadcrumb slot must control breadcrumb columns.');
      if(breadcrumb) {
        const navigation=extractTagAttribute(root,'data-navigation');
        expectedNavigation??=navigation;
        assert.equal(navigation,expectedNavigation,'Slot order and metadata visibility must not change breadcrumb columns.');
        assert.ok(!extractStartTags(html,'nav').some(tag=>extractTagAttribute(tag,'data-breadcrumb-column')),'Path columns load from shared HTML fragments.');
        const defaults=readBreadcrumbData(html,{directory:destination});assert.equal(defaults.error,'');
        assert.ok(defaults.defaultColumns.length>0,'The physical path has selected-item metadata.');
        assert.ok(defaults.defaultColumns.every(column=>column.selected?.href&&column.payload), 'Every physical breadcrumb column has shared data.');
      }
      assert.equal(schemas(html,'BreadcrumbList').length,breadcrumb?1:0,'The breadcrumb slot must control breadcrumb schema.');
      for(const route of ['language','appearance','powered-by'])
        assert.deepEqual(schemas(read(route,'index.html',destination)),[],route+' must not emit BlogPosting.');
    }
  } finally {write(file,original);}
});

test('collection and breadcrumb dates sort by instant across time zones',()=>{
  const root=path.join(source,'content/timeline'),destination=path.join(work,'zones');
  try {
    write(path.join(root,'_index.md'),directoryPage('Timeline'));
    for(const [name,date] of [['early','2026-01-02T01:00:00+08:00'],['late','2026-01-01T23:00:00Z']]) {
      write(path.join(root,name,'_index.md'),directoryPage(name));
      write(path.join(root,'post-'+name+'.md'),article(name,'lastmod: '+date));
      write(path.join(root,name,'item.md'),article('child-'+name,'lastmod: '+date));
    }
    passed(build(source,destination));
    const data=readBreadcrumbData(read('p/child-early','index.html',destination),{directory:destination});
    assert.equal(data.error,'');
    const expected=['/p/late/','/p/early/','/timeline/late/','/timeline/early/'];
    assert.deepEqual(data.columns['/timeline/'].rows.map(row=>row.href),expected);
    const main=extractBlocks(read('timeline','index.html',destination),'main')[0].inner;
    const rows=extractBlocks(main,'div',tag=>/\bdata-list-item\b/.test(tag));
    assert.deepEqual(rows.map(row=>extractTagAttribute(extractStartTags(row.inner,'a')[0],'href')),expected);
    assert.match(main,/2026-01-02/,'Keep the original calendar date for display');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('ancestor fragments change only when descendant counts or dates reorder the column',()=>{
  const root=path.join(source,'content/rank-catalog'),column='/rank-catalog/';
  const add=(section,id,date)=>write(path.join(root,section,id+'.md'),article('Rank '+id,
    'url: p/rank-'+id+'/\nlastmod: '+date));
  const snapshot=(step,count,date,first)=>{
    const directory=path.join(work,'rank-'+step);
    passed(build(source,directory));
    const html=read('p/rank-b1','index.html',directory),data=readBreadcrumbData(html,{directory});
    assert.equal(data.error,'');
    const rows=data.columns[column].rows;
    for(const field of ['sort_count','sort_date']){
      const ordered=rows.toSorted((a,b)=>Number(a[field])-Number(b[field]));
      assert.equal(ordered[0].href,column+first+'/',field);
      assert.ok(Number(ordered[0][field])<Number(ordered[1][field]),field+' includes the name tie-break');
    }
    const main=extractBlocks(read('rank-catalog','index.html',directory),'main')[0];
    const row=extractBlocks(main.inner,'div',tag=>/\bdata-list-item\b/.test(tag))
      .find(block=>extractStartTags(block.inner,'a').some(tag=>extractTagAttribute(tag,'href')===column+'a/')).open;
    assert.equal(extractTagAttribute(row,'data-sort-count'),String(count));
    assert.equal(extractTagAttribute(row,'data-sort-date'),date+'000000');
    const url=data.columnURLs[column];
    return {html,main:main.html,url,content:fs.readFileSync(path.join(directory,url),'utf8')};
  };
  try {
    write(path.join(root,'_index.md'),directoryPage('Catalog','','default_sort: name-asc'));
    for(const name of ['a','b'])write(path.join(root,name,'_index.md'),directoryPage(name));
    add('a','a1','2026-02-01');
    add('b','b1','2026-03-01');
    add('b','b2','2026-01-01');
    const initial=snapshot('initial',1,'20260201','a');
    add('a','a2','2026-03-01');
    const tie=snapshot('tie',2,'20260301','a');
    assert.equal(tie.url,initial.url);
    assert.equal(tie.content,initial.content);
    assert.equal(tie.html,initial.html,'A sibling detail page must stay byte-identical.');
    add('a','a3','2026-04-01');
    const changed=snapshot('reorder',3,'20260401','b');
    assert.equal(changed.url,tie.url);
    assert.notEqual(changed.content,tie.content);
    assert.equal(changed.html,tie.html,'A column reorder must not change the HTML that references it.');
    write(path.join(root,'a/_index.md'),directoryPage('a','','default_sort: name-asc'));
    const sorted=snapshot('child-sort',3,'20260401','b');
    assert.equal(sorted.main,changed.main,'A child default must not change the parent list.');
    assert.equal(sorted.content,changed.content,'A child default must not change the parent fragment.');
    const directory=path.join(work,'rank-child-sort');
    const child=readBreadcrumbData(read('p/rank-a1','index.html',directory),{directory});
    assert.equal(child.columns[column+'a/'].defaultSort,'name-asc');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('name-only categories keep equally named merchants in URL order when one adds a newer product',()=>{
  const root=path.join(source,'content/catalog');
  const category=(dir,title)=>write(path.join(root,dir,'_index.md'),
    directoryPage(title).replace('layout: page-collection-directory','layout: page-collection-directory-name-only'));
  const product=(shop,id,date)=>write(path.join(root,'region',shop,id+'.md'),
    article(id,'url: p/catalog-'+id+'/\nlastmod: '+date+'\nparams:\n  offer: {amount: 15, currency: "$"}'));
  const snapshot=step=>{
    const directory=path.join(work,'products-'+step);
    passed(build(source,directory));
    const detail=id=>read('p/catalog-'+id,'index.html',directory);
    const data=readBreadcrumbData(detail('a1'),{directory});
    assert.equal(data.error,'');
    for(const key of ['/catalog/','/catalog/region/'])assert.equal(data.columns[key].sortVariant,'name');
    assert.deepEqual(data.columns['/catalog/region/'].rows.map(row=>row.href),['/catalog/region/a/','/catalog/region/b/']);
    const shop=data.columns['/catalog/region/a/'];
    assert.equal(shop.sortVariant,'products');
    assert.ok(shop.rows.every(row=>row.sort_price!==undefined));
    return {sibling:detail('b1'),items:shop.rows.map(row=>row.href)};
  };
  try {
    category('','Products');
    category('region','Region');
    for(const shop of ['a','b'])write(path.join(root,'region',shop,'_index.md'),
      directoryPage('Shop').replace('layout: page-collection-directory','layout: page-collection-products'));
    product('a','a1','2026-01-01');
    product('b','b1','2026-02-01');
    const before=snapshot('before');
    product('a','a2','2026-03-01');
    const after=snapshot('after');
    assert.deepEqual(before.items,['/p/catalog-a1/']);
    assert.deepEqual(after.items,['/p/catalog-a2/','/p/catalog-a1/']);
    assert.equal(after.sibling,before.sibling);
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('list icons follow the source column and item overrides survive aggregation',()=>{
  const directory=path.join(source,'content/library/quiet'),destination=path.join(work,'list-icons');
  try {
    write(path.join(directory,'_index.md'),'---\ntitle: Quiet\nparams: {icon: false, list_icons: false}\ncascade: {params: {list_icons: false}}\n---\n');
    write(path.join(directory,'child/_index.md'),'---\ntitle: Inherited\nparams: {icon: info}\n---\n');
    write(path.join(directory,'child/visible/_index.md'),'---\ntitle: Visible\nparams: {list_icons: true}\n---\n');
    for(const [name,icon] of [['hidden',false],['spacer','blank'],['ordinary','file']])
      write(path.join(directory,'child/visible',name+'.md'),article(name,'params: {icon: '+icon+'}'));
    passed(build(source,destination));
    const data=readBreadcrumbData(read('p/hidden','index.html',destination),{directory:destination});
    assert.equal(data.error,'');
    const markup=route=>[extractBlocks(read(route,'index.html',destination),'main')[0].inner,
      JSON.parse(read(data.columnURLs[route],'',destination))];
    for(const route of ['/library/quiet/','/library/quiet/child/'])for(const html of markup(route)) {
      assert.match(html,/data-list-entry/);
      assert.doesNotMatch(html,/\bitem-icon\b|<symbol\b/);
    }
    for(const [route,target] of [['/library/','/library/quiet/'],['/library/quiet/child/visible/','/p/hidden/'],['/all/','/p/hidden/']])
      for(const html of markup(route)) {
        const entry=href=>extractBlocks(html,'a',tag=>extractTagAttribute(tag,'href').split('#')[0]===href)[0].inner;
        assert.doesNotMatch(entry(target),/\bitem-icon\b/);
        if(route!=='/library/') {
          assert.match(entry('/p/spacer/'),/#icon-blank\b/);
          assert.match(entry('/p/ordinary/'),/#icon-file\b/);
        }
      }
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});

test('non-sortable ancestors publish shared path rows without inline sibling lists',()=>{
  const directory=path.join(source,'content/library/plain'),destination=path.join(work,'plain-path');
  try {
    // Only the fallback column gives the second article this icon. The aggregate uses its own defaults.
    write(path.join(directory,'_index.md'),'---\ntitle: Plain directory\nlayout: page-article-norss\nparams:\n  slots: [breadcrumb]\n  list_icon_file: tag\n---\nA plain directory page.');
    for(const name of ['first','second'])write(path.join(directory,name,'index.md'),article('Plain '+name,
      'url: p/plain-'+name+'/\nlayout: page-article-rss\nparams:\n  slots: [breadcrumb]'+(name==='first'?'\n  icon: file':'')));
    passed(build(source,destination));
    const html=read('p/plain-first','index.html',destination),data=readBreadcrumbData(html,{directory:destination});
    assert.equal(data.error,'');
    const column=data.defaultColumns.find(column=>column.source?.logicalPath==='/library/plain/');
    assert.ok(column,'A non-sortable ancestor remains in the default route.');
    assert.equal(column.selected.href,'/p/plain-first/');assert.equal(column.selected.kind,'page');
    assert.equal(column.payload.sortVariant,'');assert.equal(column.payload.rows.length,2);
    assert.equal(column.payload.rows.find(row=>row.href==='/p/plain-second/').icon,'tag');
    assert.ok(!data.columns['/all/'].rows.some(row=>row.icon==='tag'));
    const hasTag=markup=>extractStartTags(markup,'symbol').some(tag=>extractTagAttribute(tag,'id')==='icon-tag');
    const fragment=read(data.columnURLs['/library/plain/'],'',destination);
    assert.ok(hasTag(JSON.parse(fragment)),'The fallback column contains the SVG used by its own rows.');
    assert.ok(!hasTag(html),'The article does not embed its sibling’s SVG.');
    assert.equal(extractTagAttribute(extractStartTags(html,'html')[0],'data-has-breadcrumb-columns'),'true');
    assert.ok(!extractStartTags(html,'nav').some(tag=>extractTagAttribute(tag,'data-breadcrumb-column')));
    const manifest=data.navigation;
    assert.equal(manifest.default,'/library/plain/');
    assert.ok(!['routes','from','paths'].some(key=>Object.hasOwn(manifest,key)));
  } finally {
    assert.equal(path.dirname(directory),path.join(source,'content/library'));
    fs.rmSync(directory,{recursive:true,force:true});
  }
});

test('shortcodes load their scripts once per action and each retry reloads its current URL',async()=>{
  const directory=path.join(source,'content/shortcodes'),destination=path.join(work,'shortcodes');
  let server,browser;
  try {
    const panel=panelPage('p/shortcodes/');
    const retry='\n{{< page-actions left_href="/wrong-retry-target/" left_label="Retry" left_action="reload" >}}\n';
    const back='\n{{< page-actions left_href="/p/item/" left_label="Back" left_action="back" >}}\n';
    write(path.join(directory,'_index.md'),directoryPage('Actions'));
    write(path.join(directory,'panel.md'),panel+'\n\n[Open article](/p/back/)\n'+retry+retry);
    write(path.join(directory,'back.md'),article('Back')+'\n[Jump](#details)\n\n## Details\n'+back+back);
    write(path.join(directory,'mixed.md'),article('Mixed')+retry+back);
    write(path.join(directory,'links.md'),article('Links','layout: page-my\nparams: {slots: []}')+
      '\n{{< page-actions left_href="/" left_label="Home" >}}\n{{< page-actions left_action="reload" >}}\n');
    passed(build(source,destination));
    assert.deepEqual((await inspectScripts(destination)).issues,[]);
    const scripts=extractExternalScriptSrcs(read('p/shortcodes','index.html',destination));
    for(const family of ['site-status/page','prefetch/debug-page'])
      assert.equal(scripts.filter(src=>src.includes('/js/'+family+'.')).length,1,family+' loads once per page.');
    for(const [route,expected] of [
      ['item',[]],['links',[]],['back',['back']],['mixed',['back','reload']],['shortcodes',['reload']]
    ]) {
      const sources=extractExternalScriptSrcs(read('p/'+route,'index.html',destination));
      for(const action of ['back','reload'])
        assert.equal(sources.filter(src=>src.includes('/js/pages/'+action+'.')).length,
          expected.includes(action)?1:0,route+' must load only the required '+action+' script.');
    }
    server=await createStaticSiteServer(destination);await server.start();
    const chromium=loadChromium();browser=await chromium.launch({headless:true,executablePath:chromium.executablePath()});
    const page=await browser.newPage({serviceWorkers:'block'}),url=server.getBaseUrl()+'/p/shortcodes/?retry=1';
    await gotoAndWait(page,url);
    await page.waitForFunction(()=>['off','disable','unavailable','failed'].includes(document.querySelector('[data-site-status-panel]')?.dataset.siteSwState));
    for(const index of [0,1]) {
      await Promise.all([page.waitForEvent('load'),page.locator('[data-page-action="reload"]').nth(index).click()]);
      assert.equal(page.url(),url,'Retry must reload the current URL, including its query.');
      assert.equal(await page.evaluate(()=>performance.getEntriesByType('navigation')[0].type),'reload');
    }
    const articleURL=server.getBaseUrl()+'/p/back/';
    await gotoAndWait(page,articleURL);
    await Promise.all([page.waitForURL(url),page.locator('a[data-page-action="back"]').last().click()]);

    // Returning to the first entry leaves a forward entry in history.length.
    const [direct]=await Promise.all([page.context().waitForEvent('page'),
      page.getByRole('link',{name:'Open article'}).click({button:'middle'})]);
    await direct.waitForURL(articleURL);
    assert.equal(await direct.evaluate(()=>history.length),1);
    await direct.getByRole('link',{name:'Jump'}).click();
    await direct.waitForURL(articleURL+'#details');
    await direct.goBack();
    assert.equal(direct.url(),articleURL);
    assert.equal(await direct.evaluate(()=>history.length),2);
    await direct.locator('a[data-page-action="back"]').first().click();
    await direct.waitForURL(server.getBaseUrl()+'/p/item/',{timeout:5000});

    await page.addInitScript(()=>Object.defineProperty(window,'navigation',{value:undefined}));
    await page.goto(articleURL);
    await page.locator('a[data-page-action="back"]').first().click();
    await page.waitForURL(server.getBaseUrl()+'/p/item/',{timeout:5000});
  } finally {
    await browser?.close();await server?.stop();fs.rmSync(directory,{recursive:true,force:true});
  }
});

test('slots reject dictionaries, scalar values and unsupported names',()=>{
  const file=path.join(source,'content/library/original/item/index.md'),original=fs.readFileSync(file,'utf8');
  try {
    for(const [slots,message] of [
      ['{breadcrumb: true}',/must define slots as a list/],
      ['{}',/must define slots as a list/],
      ['breadcrumb',/must define slots as a list/],
      ['false',/must define slots as a list/],
      ['[true]',/only supports string slot names/],
      ['[unknown]',/does not support slot "unknown"/]
    ]) {
      write(file,original.replace('\n---\n','\nparams:\n  slots: '+slots+'\n---\n'));
      const result=build(source,path.join(work,'invalid-slots'));
      assert.ifError(result.error);assert.notEqual(result.status,0,slots+' must fail.');
      assert.match(result.stdout+result.stderr,message);
    }
  } finally {write(file,original);}
});

test('params retain cascade defaults, local overrides and the declaring share-image bundle',()=>{
  const directory=path.join(source,'content/library/params');
  const parent=directoryPage('Params parent','','share_image: shared.svg')
    .replace('      slots: [breadcrumb, meta]','      slots: [breadcrumb, meta]\n      browser_title: Inherited browser title');
  try {
    write(path.join(directory,'_index.md'),parent);
    write(path.join(directory,'shared.svg'),fs.readFileSync(path.join(repository,'assets/site/favicon.link.svg')));
    write(path.join(directory,'inherited/index.md'),article('Inherited params'));
    write(path.join(directory,'inherited/shared.svg'),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1H0z"/></svg>');
    write(path.join(directory,'overridden/index.md'),article('Overridden params','params:\n  slots: []\n  share_image: false\n  icon: {text: Own}'));
    const destination=path.join(work,'params-contract');passed(build(source,destination));
    const inherited=read('p/inherited','index.html',destination),overridden=read('p/overridden','index.html',destination);
    for(const html of [inherited,overridden])assert.ok(html.includes('<title>Inherited browser title - Home</title>'),'A local params map must retain unrelated cascade fields.');
    assert.match(inherited,/<meta property=["']?og:image["']? content=["']?https:\/\/example\.test\/media\/content\/library\/params\/shared\.[a-f0-9]{64}\.svg/,'Relative images must resolve from the ancestor that declares them.');
    assert.doesNotMatch(overridden,/<meta property=["']?og:image/,'An explicit false value must stop share-image fallback.');
    assert.equal(extractTagAttribute(extractStartTags(inherited,'html')[0],'data-has-breadcrumb-columns'),'true');
    assert.notEqual(extractTagAttribute(extractStartTags(overridden,'html')[0],'data-has-breadcrumb-columns'),'true','An empty slots list must clear cascade defaults.');
    assert.ok(read('library/params','index.html',destination).includes('>Own</span>'),'Local params.icon must remain available to list rows.');
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});

test('article titles keep chapter anchors and the main skip target unique',()=>{
  const cases=[['Overview','overview'],['Details','article-title-3'],['Main','article-title-3'],['!!!','article-title-3']];
  const files=cases.map((_,i)=>path.join(source,'content/library/original/title-'+i+'.md'));
  const destination=path.join(work,'title-anchors');
  try {
    for(const [i,[title]] of cases.entries()) {
      write(files[i],article(JSON.stringify(title),'url: p/title-'+i+'/')+
        '\n## Details\n\n## Article title\n\n## Custom {#article-title-2}\n');
    }
    passed(build(source,destination));
    for(const [i,[,expected]] of cases.entries()) {
      const html=read('p/title-'+i,'index.html',destination);
      const title=extractTagAttribute(extractStartTags(html,'h1')[0],'id');
      assert.equal(title,expected);
      assert.equal(extractTagAttribute(extractStartTags(html,'article')[0],'aria-labelledby'),title);
      const ids=extractStartTags(html).map(tag=>extractTagAttribute(tag,'id')).filter(Boolean);
      const links=extractStartTags(html,'a').map(tag=>extractTagAttribute(tag,'href'));
      for(const id of ['main','details','article-title','article-title-2']) {
        assert.equal(ids.filter(value=>value===id).length,1,id);
        assert.ok(links.includes('#'+id),id);
      }
    }
  } finally {for(const file of files)fs.rmSync(file,{force:true});}
});

test('all RSS channels accept only opted-in articles while plain articles retain their features',()=>{
  const articles=locales.map(([suffix])=>path.join(source,'content/library/original/item/index'+suffix+'.md'));
  const aggregates=locales.map(([suffix])=>path.join(source,'content/library/rss-aggregate/_index'+suffix+'.md'));
  const htmlOnly=locales.map(([suffix])=>path.join(source,'content/library/html-only/_index'+suffix+'.md'));
  const settings=locales.map(([suffix])=>path.join(source,'content/library/original/rss-settings'+suffix+'.md'));
  const originals=articles.map(file=>fs.readFileSync(file,'utf8'));
  const rendered=new Map();
  try {
    for(const file of aggregates)write(file,directoryPage('RSS aggregate','','aggregate: /library').replace('layout: page-collection-directory\n','layout: page-collection-directory-all\n'));
    for(const file of htmlOnly)write(file,directoryPage('HTML only','outputs: [HTML]','aggregate: /library').replace('layout: page-collection-directory\n','layout: page-collection-directory-all\n'));
    for(const file of settings)write(file,article('RSS settings','url: p/rss-settings/\nlayout: page-my'));
    for(const layout of ['page-article-rss','page-article-norss']) {
      for(const [index,file] of articles.entries())write(file,originals[index]
        .replace('\n---\n','\nlayout: '+layout+'\n---\n').replace('Article body.','Article body.\n\n## Details\n\nDetails body.'));
      const destination=path.join(work,'rss-'+layout);passed(build(source,destination));
      for(const [suffix,prefix] of locales) {
        const url=prefix+'/p/'+(suffix==='.zh'?'translated-item':'item')+'/';
        for(const route of [prefix,prefix+'/library/',prefix+'/library/original/',prefix+'/library/references/',
          prefix+'/library/references/nested/',prefix+'/library/second/',prefix+'/library/rss-aggregate/']) {
          const feed=read(route,'index.xml',destination);
          assert.equal(feed.includes('<guid>https://example.test'+url+'</guid>'),layout==='page-article-rss',route+' must follow article RSS eligibility.');
          assert.ok(!feed.includes('<guid>https://example.test'+prefix+'/p/rss-settings/</guid>'),route+' must omit functional pages.');
          assert.ok(!feed.includes('<guid>https://example.test'+prefix+'/all/</guid>'),route+' must omit collection pages.');
          const guids=[...feed.matchAll(/<guid>([^<]+)<\/guid>/g)].map(match=>match[1]);
          assert.equal(guids.length,new Set(guids).size,route+' must not duplicate referenced articles.');
        }
        const html=read(url,'index.html',destination),main=extractBlocks(html,'main')[0].inner;
        const [header]=extractBlocks(main,'header'),[articleBody]=extractBlocks(main,'article');
        const titles=extractStartTags(main,'h1');
        assert.equal(titles.length,1);
        const titleId=extractTagAttribute(titles[0],'id');
        assert.ok(titleId&&header.inner.includes(titles[0])&&header.index<articleBody.index);
        assert.equal(extractTagAttribute(articleBody.open,'aria-labelledby'),titleId);
        const body=header.html+articleBody.html;
        if(layout==='page-article-rss')rendered.set(prefix,body);else assert.equal(body,rendered.get(prefix),'Plain articles must preserve the article renderer and controls.');
        assert.match(html,/\/css\/prose(?:\.min)?\.[^"' >]+\.css/,'Both article layouts load the prose stylesheet.');
        assert.match(html,/"@type"\s*:\s*"BlogPosting"/,'Both article layouts retain article schema.');
        assert.match(html,/class=["']item-control document-toc/,'Both article layouts retain the chapter list.');
        assert.match(html,/id=["']?document-aside-toggle/,'Both article layouts retain the collapsible aside.');
        for(const route of [prefix+'/library/original/',prefix+'/library/references/',prefix+'/all/'])
          assert.ok(read(route,'index.html',destination).includes(url),'Plain articles must remain in directory and aggregate lists.');
        assert.ok(read(prefix||'/en','sitemap.xml',destination).includes('https://example.test'+url),'Plain articles must remain in sitemap.');
        assert.ok(read(prefix,'llms.txt',destination).includes('https://example.test'+url),'Plain articles must remain in llms.txt.');
        assert.ok(read(prefix+'/library/html-only/','index.html',destination).includes(url),'A collection without RSS still lists its articles.');
        assert.equal(fs.existsSync(path.join(destination,prefix,'library/html-only/index.xml')),false,'Collection output does not control its articles in other feeds.');
      }
    }
  } finally {
    for(const [index,file] of articles.entries())write(file,originals[index]);
    for(const file of aggregates)fs.rmSync(file,{force:true});
    for(const file of htmlOnly)fs.rmSync(file,{force:true});
    for(const file of settings)fs.rmSync(file,{force:true});
  }
});

test('ordinary directories share translated references, counts, metadata, source context and canonical outputs',async()=>{
  passed(build());
  for(const [suffix,prefix] of locales) {
    const index=debug(prefix),target='/library/original/item',url=prefix+'/p/'+(suffix==='.zh'?'translated-item':'item')+'/';
    assert.deepEqual(index.direct['/library/references'].map(item=>item.path),[target]);
    assert.deepEqual(index.recursive['/library/references'].map(item=>item.path).toSorted(),[target,'/library/original/second'].toSorted());
    assert.deepEqual(index.incoming[target].map(item=>item.path).toSorted(),['/library/references','/library/references/nested','/library/second']);
    assert.equal(index.recursive['/library'].filter(item=>item.path===target).length,1,'An article in multiple descendants is one ancestor member.');
    const collection=read(prefix+'/library/references/');
    assert.ok(collection.includes(url+'#from=library/references'),'Reference links must retain the source directory.');
    const html=read(url);
    assert.ok(html.includes(prefix+'/library/references/'),'Article metadata must link an incoming reference.');
    assert.ok(sources(html).some(item=>item.logicalPath==='/library/references/'),'Source models must expose a referring directory.');
    const navigation=readBreadcrumbData(html,{directory:output});
    const rowHref=logicalPath=>navigation.columns[logicalPath].rows.find(row=>new URL(row.href,'https://example.test').pathname===url).href;
    assert.equal(rowHref('/library/original/'),url,'The default fragment links directly to the canonical article URL.');
    assert.equal(rowHref('/library/references/'),url+'#from=library/references','A referenced fragment retains its source.');
    assert.equal(rowHref('/all/'),url+'#from=all','An aggregate fragment retains its source.');
    const main=extractBlocks(stripRawText(read(prefix+'/library/original/')),'main')[0].inner;
    const ownLinks=[...main.matchAll(/<a\b[^>]*>/g)].map(match=>extractTagAttribute(match[0],'href'));
    assert.ok(ownLinks.includes(url),'The default SSR list links directly to the canonical article URL.');
    assert.ok(!ownLinks.includes(url+'#from=library/original'));
    const rss=read(prefix+'/library/references/','index.xml');
    assert.equal([...rss.matchAll(new RegExp('<guid>https://example\\.test'+url+'</guid>','g'))].length,1,'RSS must list the canonical article once.');
    const sitemap=read(prefix||'/en','sitemap.xml'),llms=read(prefix,'llms.txt');
    assert.equal([...sitemap.matchAll(new RegExp('<loc>https://example\\.test'+url+'</loc>','g'))].length,1);
    assert.equal([...llms.matchAll(new RegExp('https://example\\.test'+url.replaceAll('/','\\/')+'>','g'))].length,4,'LLMS retains the physical group and each reference group.');
    assert.doesNotMatch(sitemap+llms,/\.toml/);
    assert.equal(fs.existsSync(path.join(output,prefix,'library/references/item/index.html')),false,'References never create duplicate article pages.');
  }
  assert.deepEqual((await inspectSitemap(output)).issues,[]);
  assert.deepEqual((await inspectLlms(output)).issues,[]);
});

test('a navigation column rejects duplicate row keys even when article URLs differ',()=>{
  const key=path.join(source,'layouts/_partials/feature-browse/collection/rows/page-key.html');
  try {
    write(key,'{{- return "same-entry" -}}');
    const result=build(source,path.join(work,'duplicate-row-key'));
    assert.ifError(result.error);
    assert.notEqual(result.status,0);
    assert.match(result.stdout+result.stderr,/duplicate entry key="same-entry"/);
  } finally {fs.rmSync(key,{force:true});}
});

test('reference validation rejects malformed, ambiguous, redundant and missing targets',()=>{
  const file=path.join(source,'content/library/references/_index.md'),original=fs.readFileSync(file,'utf8');
  const physical=path.join(source,'content/library/original/_index.md'),unchanged=fs.readFileSync(physical);
  const cases=[
    [{path:'/library/original/item'},/must be a list/i],
    ['/library/original/item',/must be a list/i],
    [[1],/refs|path|string/i],
    [['library/original/item'],/absolute content path/i],
    [['https://example.test/library/original/item/'],/absolute content path/i],
    [['/library/original/item#anchor'],/absolute content path/i],
    [['/library/original/item','/library/original/item/'],/duplicate/i],
    [['/library/original'],/regular article/i],
    [['/library/missing'],/cannot resolve/i]
  ];
  try {
    for(const [value,message] of cases) {
      setRefs(file,value);const result=build(source,path.join(work,'invalid'));
      assert.notEqual(result.status,0,value+' unexpectedly built');
      assert.match(result.stdout+result.stderr,/params\.refs/);assert.match(result.stdout+result.stderr,message,JSON.stringify(value));
    }
    write(file,original);
    setRefs(path.join(source,'content/library/original/_index.md'),['/library/original/item']);
    const result=build(source,path.join(work,'invalid'));
    assert.notEqual(result.status,0);assert.match(result.stdout+result.stderr,/physical child/i);
    write(physical,unchanged);
    write(path.join(source,'content/library/original/collision/index.md'),article('Collision','url: p/item/'));
    const collision=build(source,path.join(work,'collision'));
    assert.notEqual(collision.status,0);assert.match(collision.stdout+collision.stderr,/duplicate entry key="\/p\/item\/" for href="\/p\/item\/" and href="\/p\/item\/"/,'Two real pages with one canonical URL must fail.');
  } finally {
    write(file,original);write(physical,unchanged);
    fs.rmSync(path.join(source,'content/library/original/collision'),{recursive:true,force:true});
  }
});

test('native taxonomy lists stay navigable while term RSS contains only articles',()=>{
  const file=path.join(source,'hugo.toml'),original=fs.readFileSync(file,'utf8');
  const articles=locales.map(([suffix])=>path.join(source,'content/library/original/item/index'+suffix+'.md'));
  const originals=articles.map(file=>fs.readFileSync(file,'utf8'));
  const layout='{{ define "main" }}<h1>{{ .Title }}</h1><ul>{{ range .Pages }}<li><a href="{{ .RelPermalink }}">{{ .Title }}</a></li>{{ end }}</ul>{{ end }}';
  const destination=path.join(work,'native-taxonomy');
  try {
    write(path.join(source,'layouts/taxonomy.html'),layout);
    write(path.join(source,'layouts/term.html'),layout);
    write(file,original
      .replace('[taxonomies]\n','[taxonomies]\nauthor="authors"\n')
      .replace('page=["HTML"]','page=["HTML"]\ntaxonomy=["HTML","RSS"]\nterm=["HTML","RSS"]'));
    for(const [index,file] of articles.entries())write(file,originals[index].replace('date:','authors: [Alex]\ndate:'));
    passed(build(source,destination));
    for(const [,prefix] of locales) {
      assert.ok(read(prefix+'/authors/','index.html',destination).includes(prefix+'/authors/alex/'));
      const name=prefix==='/zh'?'translated-item':'item';
      assert.ok(read(prefix+'/authors/alex/','index.html',destination).includes(prefix+'/p/'+name+'/'));
      assert.deepEqual([...read(prefix+'/authors/','index.xml',destination).matchAll(/<guid>([^<]+)<\/guid>/g)].map(match=>match[1]),
        [],'Taxonomy terms are list pages, not RSS article items.');
      assert.deepEqual([...read(prefix+'/authors/alex/','index.xml',destination).matchAll(/<guid>([^<]+)<\/guid>/g)].map(match=>match[1]),
        ['https://example.test'+prefix+'/p/'+name+'/']);
    }
  } finally {
    write(file,original);
    for(const [index,file] of articles.entries())write(file,originals[index]);
    for(const name of ['taxonomy','term'])fs.rmSync(path.join(source,'layouts',name+'.html'),{force:true});
  }
});

test('shared refs work without a default-language section file',()=>{
  const directory=path.join(source,'content/library/translated-only'),destination=path.join(work,'translated-only');
  try {
    write(path.join(directory,'_index.zh.md'),directoryPage('Chinese only'));
    setRefs(path.join(directory,'_index.zh.md'),['/library/original/item']);
    passed(build(source,destination));
    const index=JSON.parse(read('zh','directory.json',destination));
    assert.deepEqual(index.direct['/library/translated-only'].map(page=>page.path),['/library/original/item']);
    assert.match(read('zh/library/translated-only','index.html',destination),/\/zh\/p\/translated-item\//);
    assert.match(read('zh/library/translated-only','index.xml',destination),/\/zh\/p\/translated-item\//);
    assert.ok(sources(read('zh/p/translated-item','index.html',destination),destination)
      .some(item=>item.logicalPath==='/library/translated-only/'));
    assert.equal(fs.existsSync(path.join(destination,'library/translated-only/index.html')),false);
    for(const [value,message] of [['bad',/must be a list/],[['/missing'],/cannot resolve/]]) {
      setRefs(path.join(directory,'_index.zh.md'),value);
      const result=build(source,destination);
      assert.notEqual(result.status,0);assert.match(result.stdout+result.stderr,message);
    }
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});

test('translated-only shared refs respect content mounts',()=>{
  const config=path.join(source,'hugo.toml'),original=fs.readFileSync(config,'utf8');
  const directory=path.join(source,'translated-content'),destination=path.join(work,'mounted-translated');
  try {
    write(path.join(directory,'_index.zh.md'),directoryPage('Mounted Chinese'));
    setRefs(path.join(directory,'_index.zh.md'),['/library/original/item']);
    write(config,original+'\n[[module.mounts]]\nsource="translated-content"\ntarget="content/library/mounted"\n[[module.mounts]]\nsource="content"\ntarget="content"\n');
    passed(build(source,destination));
    const index=JSON.parse(read('zh','directory.json',destination));
    assert.deepEqual(index.direct['/library/mounted'].map(page=>page.path),['/library/original/item']);
    setRefs(path.join(directory,'_index.zh.md'),undefined);
    passed(build(source,destination));
    assert.deepEqual(JSON.parse(read('zh','directory.json',destination)).direct['/library/mounted'],[]);
  } finally {write(config,original);fs.rmSync(directory,{recursive:true,force:true});}
});

test('translated-only references work through external content mounts',()=>{
  const config=path.join(source,'hugo.toml'),original=fs.readFileSync(config,'utf8');
  const directory=fs.mkdtempSync(path.join(work,'external-map-')),destination=path.join(work,'external-map-build');
  try {
    write(path.join(directory,'_index.zh.md'),directoryPage('External Chinese'));
    setRefs(path.join(directory,'_index.zh.md'),['/library/original/item']);
    write(config,original+'\n[[module.mounts]]\nsource='+JSON.stringify(path.relative(source,directory).replaceAll('\\','/'))+'\ntarget="content/library/external-map"\n[[module.mounts]]\nsource="content"\ntarget="content"\n');
    passed(build(source,destination));
    assert.deepEqual(JSON.parse(read('zh','directory.json',destination)).direct['/library/external-map'].map(page=>page.path),['/library/original/item']);
  } finally {write(config,original);fs.rmSync(directory,{recursive:true,force:true});}
});

test('shared refs omit missing translations and permit explicit empty reference lists',()=>{
  const file=path.join(source,'content/library/references/_index.md'),original=fs.readFileSync(file,'utf8');
  write(path.join(source,'content/library/original/en-only/index.md'),article('English only'));
  try {
    setRefs(file,['/library/original/en-only']);passed(build(source,path.join(work,'translations')));
    for(const [,prefix] of locales) {
      const contract=JSON.parse(read(prefix,'directory.json',path.join(work,'translations')));
      assert.equal((contract.direct['/library/references']||[]).length,prefix?0:1,'Do not link another language as an invented translation.');
    }
    setRefs(file,[]);passed(build(source,path.join(work,'empty')));
    assert.deepEqual(JSON.parse(read('','directory.json',path.join(work,'empty'))).direct['/library/references']||[],[]);
  } finally {write(file,original);fs.rmSync(path.join(source,'content/library/original/en-only'),{recursive:true,force:true});}
});

test('local sections retain refs and require a visible ordinary directory owner',async()=>{
  const local=path.join(source,'content/library/local');
  try {
    for(const [suffix] of locales)write(path.join(local,'_index'+suffix+'.md'),directoryPage('Local','build: {list: local, publishResources: false}'));
    setRefs(path.join(local,'_index.md'),['/library/original/item']);
    passed(build(source,path.join(work,'local')));
    for(const [,prefix] of locales) {
      const index=JSON.parse(read(prefix,'directory.json',path.join(work,'local')));
      assert.deepEqual(index.direct['/library/local'].map(item=>item.path),['/library/original/item']);
      const html=read(prefix+'/p/'+(prefix==='/zh'?'translated-item':'item')+'/','index.html',path.join(work,'local'));
      assert.ok(sources(html,path.join(work,'local')).some(item=>item.logicalPath==='/library/local/'),'A local directory remains an available article source.');
      assert.ok(html.includes('data-directory-reference="/library/local"')||html.includes('data-directory-reference=/library/local'),'A local directory remains in article metadata.');
    }
    const server=await createStaticSiteServer(path.join(work,'local')),chromium=loadChromium();let browser;
    try {
      await server.start();browser=await chromium.launch({headless:true,executablePath:chromium.executablePath()});
      const page=await browser.newPage({serviceWorkers:'block'});
      await gotoAndWait(page,server.getBaseUrl()+'/p/item/#from=library/local');
      assert.equal(await page.locator('[data-breadcrumb-collection-href="/library/local/"] [aria-current="page"]').count(),1,'A local source restores its referenced article during navigation.');
    } finally {await browser?.close();await server.stop();}
    for(const [name,body] of [['never/_index.md',directoryPage('Never','build: {list: never}')],['wrong.md',article('Wrong')]]){
      const file=path.join(source,'content/library',name);
      try{
        write(file,body);setRefs(file,['/library/original/item']);
        const result=build(source,path.join(work,'invalid-owner'));
        assert.notEqual(result.status,0);assert.match(result.stdout+result.stderr,/params\.refs/);
      }finally{fs.unlinkSync(file);}
    }
  } finally {fs.rmSync(local,{recursive:true,force:true});}
});

test('non-rendered articles do not enter directory counts or feeds',()=>{
  const directory=path.join(source,'content/library/filter');
  const hidden={never:'build: {render: never}',link:'build: {render: link}',json:'outputs: [JSON]'};
  try {
    write(path.join(source,'layouts/page-article-rss.json.json'),'{}');
    for(const [suffix] of locales) {
      write(path.join(directory,'_index'+suffix+'.md'),directoryPage('Filter'));
      for(const [name,fields] of Object.entries({visible:'',...hidden}))
        write(path.join(directory,name,'index'+suffix+'.md'),article(name,'url: p/'+name+'/\n'+fields));
    }
    const destination=path.join(work,'filter');passed(build(source,destination));
    for(const [,prefix] of locales) {
      const index=JSON.parse(read(prefix,'directory.json',destination));
      assert.deepEqual(index.direct['/library/filter'].map(item=>item.path),['/library/filter/visible']);
      for(const route of ['', '/library/filter/']) {
        const rss=read(prefix+route,'index.xml',destination);
        assert.ok(rss.includes('https://example.test'+prefix+'/p/visible/'));
        for(const name of Object.keys(hidden))assert.ok(!rss.includes('https://example.test'+prefix+'/p/'+name+'/'),route+' must omit '+name);
      }
    }
  } finally {
    fs.rmSync(directory,{recursive:true,force:true});
    fs.rmSync(path.join(source,'layouts/page-article-rss.json.json'),{force:true});
  }
});

test('non-rendered reference directories do not become article metadata or navigation sources',()=>{
  const owners={hidden:'build: {render: never}',linked:'build: {render: link}',json:'outputs: [JSON]'};
  try {
    write(path.join(source,'layouts/page-collection-directory.json.json'),'{}');
    for(const [name,fields] of Object.entries(owners)) {
      const directory=path.join(source,'content/library/owner-'+name);
      const safeFields=fields.replace('render: never','render: never, publishResources: false').replace('render: link','render: link, publishResources: false');
      for(const [suffix] of locales)write(path.join(directory,'_index'+suffix+'.md'),directoryPage('Owner '+name,safeFields));
      setRefs(path.join(directory,'_index.md'),['/library/original/item']);
    }
    const destination=path.join(work,'owners');passed(build(source,destination));
    for(const [,prefix] of locales) {
      const html=read(prefix+'/p/'+(prefix==='/zh'?'translated-item':'item')+'/','index.html',destination);
      const paths=sources(html,destination).map(item=>item.logicalPath);
      for(const name of Object.keys(owners)) {
        assert.ok(!paths.includes('/library/owner-'+name+'/'),'Hidden owners must not appear as navigation sources.');
        assert.ok(!html.includes('data-directory-reference="/library/owner-'+name+'"')&&!html.includes('data-directory-reference=/library/owner-'+name+'>'),'Hidden owners must not appear in article metadata.');
      }
    }
  } finally {
    for(const name of Object.keys(owners))fs.rmSync(path.join(source,'content/library/owner-'+name),{recursive:true,force:true});
    fs.rmSync(path.join(source,'layouts/page-collection-directory.json.json'),{force:true});
  }
});

test('explicit article URLs survive moves to a new root and reject conflicting URLs',()=>{
  const originalDirectory=path.join(source,'content/library/original/item'),movedDirectory=path.join(source,'content/articles/moved/item');
  const sections=['references','references/nested','second'].map(name=>path.join(source,'content/library',name,'_index.md'));
  const originals=sections.map(file=>fs.readFileSync(file,'utf8'));
  try {
    const before=path.join(work,'flat-before');passed(build(source,before));
    for(const [,prefix] of locales)assert.ok(read(prefix+'/p/'+(prefix==='/zh'?'translated-item':'item')+'/','index.html',before).includes('Shared'));
    for(const [suffix] of locales) {
      write(path.join(source,'content/articles/_index'+suffix+'.md'),directoryPage('Articles'));
      write(path.join(source,'content/articles/moved/_index'+suffix+'.md'),directoryPage('Moved'));
    }
    assert.ok(originalDirectory.startsWith(source+path.sep)&&movedDirectory.startsWith(source+path.sep));
    fs.renameSync(originalDirectory,movedDirectory);
    for(const [index,file] of sections.entries())write(file,originals[index].replaceAll('/library/original/item','/articles/moved/item'));
    const after=path.join(work,'flat-after');passed(build(source,after));
    for(const [,prefix] of locales) {
      const url=prefix+'/p/'+(prefix==='/zh'?'translated-item':'item')+'/';
      assert.ok(read(url,'index.html',after).includes('Shared'));
      assert.ok(read(prefix+'/library/references/','index.html',after).includes(url+'#from=library/references'));
      assert.ok(read(prefix+'/library/references/','index.xml',after).includes('https://example.test'+url));
    }
    write(path.join(source,'content/library/other-intro/index.md'),article('Introduction','url: p/item/'));
    const collision=build(source,path.join(work,'flat-collision'));
    assert.notEqual(collision.status,0);assert.match(collision.stdout+collision.stderr,/duplicate entry key="\/p\/item\/" for href="\/p\/item\/" and href="\/p\/item\/"/);
    write(path.join(source,'content/library/other-intro/index.md'),article('Introduction','url: p/item-2/'));
    passed(build(source,path.join(work,'flat-disambiguated')));
  } finally {
    if(fs.existsSync(movedDirectory))fs.renameSync(movedDirectory,originalDirectory);
    for(const [index,file] of sections.entries())write(file,originals[index]);
    fs.rmSync(path.join(source,'content/articles'),{recursive:true,force:true});
    fs.rmSync(path.join(source,'content/library/other-intro'),{recursive:true,force:true});
  }
});

test('native output checks catch unlisted pages and conflicting aliases',()=>{
  const directory=path.join(source,'content/native-url-probe'),file=path.join(directory,'index.md');
  try {
    for(const list of ['local','never']) {
      write(file,article('Native collision','url: p/item/\nlayout: page-article-norss\nbuild: {list: '+list+'}'));
      const result=build(source,path.join(work,'native-collision-'+list));
      assert.ifError(result.error);
      assert.notEqual(result.status,0);
      assert.match(result.stdout+result.stderr,/Duplicate target paths/i);
    }
    for(const render of ['never','link']) {
      write(file,article('Unrendered URL','url: p/item/\nlayout: page-article-norss\nbuild: {list: local, render: '+render+'}'));
      passed(build(source,path.join(work,'native-unrendered-'+render)));
    }
    const alias=route=>article('Native alias','url: p/native-alias/\nlayout: page-article-norss\naliases: ["'+route+'"]\nbuild: {list: local}');
    // A page and an alias writing the same file have no reliable precedence.
    write(file,alias('/p/item/'));
    const collision=build(source,path.join(work,'alias-collision'));
    assert.ifError(collision.error);assert.notEqual(collision.status,0);
    assert.match(collision.stdout+collision.stderr,/Duplicate target paths: .*p[\\/]item[\\/]index\.html/i);
    write(file,alias('/p/former/'));
    const destination=path.join(work,'native-alias');passed(build(source,destination));
    const redirect=read('p/former','index.html',destination);
    assert.match(redirect,/http-equiv=.?refresh/i);
    assert.match(redirect,/url=https:\/\/example\.test\/p\/native-alias\//i);
    assert.ok(read('p/item','index.html',destination).includes('Shared'));
    assert.doesNotMatch(read('p/item','index.html',destination),/http-equiv=.?refresh/i);
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});

test('aggregate feeds share unique articles and hidden-directory fallbacks omit non-HTML pages',()=>{
  const aggregate=path.join(source,'content/library/feed-aggregate'),hidden=path.join(source,'content/library/not-listed');
  try {
    write(path.join(aggregate,'_index.md'),directoryPage('Aggregate','','aggregate: /library/references').replace('layout: page-collection-directory\n','layout: page-collection-directory-all\n'));
    write(path.join(hidden,'_index.md'),directoryPage('Not listed','build: {list: never, publishResources: false}'));
    write(path.join(hidden,'visible/index.md'),article('Fallback visible','build: {list: local}'));
    write(path.join(hidden,'linked/index.md'),article('Fallback linked','url: p/linked/\nbuild: {list: local, render: link}'));
    write(path.join(hidden,'json/index.md'),article('Fallback JSON','url: p/json/\nbuild: {list: local}\noutputs: [JSON]'));
    write(path.join(source,'layouts/page-article-rss.json.json'),'{}');
    const destination=path.join(work,'feed-members');passed(build(source,destination));
    const feed=read('/library/feed-aggregate/','index.xml',destination);
    const guids=[...feed.matchAll(/<guid>([^<]+)<\/guid>/g)].map(match=>match[1]);
    assert.equal(guids.length,2);assert.equal(new Set(guids).size,2);
    const aggregateHtml=extractBlocks(stripRawText(read('/library/feed-aggregate/','index.html',destination)),'main')[0].inner;
    for(const guid of guids)assert.ok(aggregateHtml.includes(new URL(guid).pathname));
    const hiddenHtml=extractBlocks(stripRawText(read('/library/not-listed/','index.html',destination)),'main')[0].inner;
    assert.ok(hiddenHtml.includes('/p/fallback/'));
    assert.ok(!hiddenHtml.includes('/p/linked/'));
    assert.ok(!hiddenHtml.includes('/p/json/'));
    const hint=extractStartTags(read('/library/not-listed/','index.html',destination),'meta')
      .find(tag=>extractTagAttribute(tag,'name')==='warm-column');
    const child=readBreadcrumbData(read('/p/fallback/','index.html',destination),{directory:destination});
    assert.equal(child.error,'');
    assert.equal(child.columnURLs['/library/not-listed/'],extractTagAttribute(hint,'content'));
    assert.equal(child.columns['/library/not-listed/'].rows.length,1);
    const hiddenFeed=read('/library/not-listed/','index.xml',destination);
    assert.equal([...hiddenFeed.matchAll(/<guid>/g)].length,1);
    assert.ok(hiddenFeed.includes('/p/fallback/'));
  } finally {
    for(const directory of [aggregate,hidden])fs.rmSync(directory,{recursive:true,force:true});
    fs.rmSync(path.join(source,'layouts/page-article-rss.json.json'),{force:true});
  }
});

test('dotted and Unicode references retain encoded source URLs on a site subpath',()=>{
  const config=path.join(source,'hugo.toml'),original=fs.readFileSync(config,'utf8');
  const directory=path.join(source,'content/library/A&B');
  try {
    write(config,original.replace('https://example.test/','https://example.test/base/'));
    write(path.join(source,'content/library/node.js/index.md'),article('Dotted node','url: p/dotted-node/'));
    write(path.join(source,'content/library/中文/index.md'),article('Unicode article','url: p/unicode-article/'));
    write(path.join(source,'content/library/中文+目录/_index.md'),directoryPage('Unicode directory'));
    setRefs(path.join(source,'content/library/中文+目录/_index.md'),['/library/中文']);
    write(path.join(source,'content/library/普通+目录/_index.md'),'---\ntitle: Plain Unicode directory\nlayout: page-article-norss\nparams:\n  slots: [breadcrumb]\n---\n');
    write(path.join(source,'content/library/普通+目录/child/index.md'),article('Unicode fallback','url: p/unicode-fallback/'));
    write(path.join(directory,'_index.md'),directoryPage('Special'));
    setRefs(path.join(directory,'_index.md'),['/library/node.js','/library/中文']);
    const destination=path.join(work,'special-paths');passed(build(source,destination));
    const html=extractBlocks(stripRawText(read('/library/ab/','index.html',destination)),'main')[0].inner;
    const links=[...html.matchAll(/<a\b[^>]*>/g)].map(match=>decodeHtmlAttribute(extractTagAttribute(match[0],'href'))).filter(href=>href.includes('#from='));
    assert.equal(links.length,2);
    for(const href of links){assert.ok(href.startsWith('/base/'));assert.equal(readFieldValue(new URL(href,'https://example.test'),'from'),'library/ab');}
    for(const [route,name] of [['p/unicode-article','中文+目录'],['p/unicode-fallback','普通+目录']]) {
      const data=readBreadcrumbData(read(route,'index.html',destination),{directory:destination});assert.equal(data.error,'');
      const logicalPath=Object.keys(data.columnURLs).find(value=>decodeURIComponent(value)==='/library/'+name+'/');
      assert.ok(logicalPath,'Unicode ordinary and fallback columns publish resource URLs.');
      const url=data.columnURLs[logicalPath],relative=decodeURIComponent(new URL(url,'https://example.test').pathname).slice('/base/'.length);
      assert.match(relative,/^columns\/by-path-[a-f0-9]{64}\.json$/,'Unicode columns use the same flat path-based namespace.');
      assert.doesNotMatch(url,/%/,'Resource paths do not contain encoded language or column names.');
      const payload=readNavigationResource(fs.readFileSync(path.join(destination,relative),'utf8'));
      assert.equal(payload.logicalPath,logicalPath,'Decoded URL paths name the actual fragment file.');
    }
    setRefs(path.join(directory,'_index.md'),['/library/node.js/index.md']);
    const invalid=build(source,path.join(work,'file-reference'));
    assert.notEqual(invalid.status,0);assert.match(invalid.stdout+invalid.stderr,/logical content path|cannot resolve/i);
  } finally {
    write(config,original);
    for(const name of ['A&B','node.js','中文','中文+目录','普通+目录'])fs.rmSync(path.join(source,'content/library',name),{recursive:true,force:true});
  }
});

test('reference directories follow resource publishing and identify unlisted ancestors consistently',()=>{
  const directory=path.join(source,'content/library/resource-policy'),hidden=path.join(source,'content/library/hidden-parent'),
    otherHidden=path.join(source,'content/library/other-hidden-parent'),resourceOnly=path.join(source,'content/library/resource-only');
  try {
    write(path.join(directory,'attachment.txt'),'Ordinary bundle resource.');
    for(const fields of ['build: {list: local}','build: {list: local, publishResources: true}']) {
      write(path.join(directory,'_index.md'),directoryPage('Resource policy',fields));
      setRefs(path.join(directory,'_index.md'),['/library/original/item']);
      const published=path.join(work,'resource-policy');passed(build(source,published));
      assert.equal(read('library/resource-policy','attachment.txt',published),'Ordinary bundle resource.');
      const members=JSON.parse(read('','directory.json',published));
      assert.deepEqual(members.direct['/library/resource-policy'].map(page=>page.path),['/library/original/item']);
    }
    write(path.join(directory,'_index.md'),directoryPage('Resource policy','build: {list: local, publishResources: false}'));
    setRefs(path.join(directory,'_index.md'),['/library/original/item']);
    passed(build(source,path.join(work,'safe-resources')));
    assert.equal(fs.existsSync(path.join(work,'safe-resources/library/resource-policy/attachment.txt')),false);
    for(const name of ['index.md','_index.md']) {
      write(path.join(resourceOnly,name),article('Resource only','url: native-resources/\nbuild: {list: never, render: never, publishResources: true}'));
      write(path.join(resourceOnly,'attachment.txt'),'Unlisted bundle resource.');
      const published=path.join(work,'resource-only');passed(build(source,published));
      assert.equal(read('native-resources','attachment.txt',published),'Unlisted bundle resource.');
      assert.equal(fs.existsSync(path.join(published,'native-resources/index.html')),false);
      fs.rmSync(resourceOnly,{recursive:true,force:true});
    }
    write(path.join(hidden,'_index.md'),directoryPage('Hidden parent','build: {list: never, publishResources: false}'));
    write(path.join(hidden,'local/_index.md'),directoryPage('Local child','build: {list: local, publishResources: false}'));
    setRefs(path.join(hidden,'local/_index.md'),['/library/original/item']);
    for(const populated of [false,true]) {
      if(populated)write(path.join(hidden,'local/physical.md'),article('Physical child'));
      const result=build(source,path.join(work,'hidden-parent'));
      assert.notEqual(result.status,0);assert.match(result.stdout+result.stderr,/hidden-parent has build\.list: never/);
    }
    fs.rmSync(path.join(hidden,'local/physical.md'));
    write(path.join(hidden,'_index.md'),directoryPage('Local parent','build: {list: local, publishResources: false}'));
    passed(build(source,path.join(work,'local-parent')));
    write(path.join(hidden,'_index.md'),directoryPage('Unrendered parent','build: {list: local, render: never, publishResources: false}'));
    const unrendered=build(source,path.join(work,'unrendered-parent'));
    assert.notEqual(unrendered.status,0);assert.match(unrendered.stdout+unrendered.stderr,/Public navigation:[\s\S]*requires an HTML page/);
    write(path.join(otherHidden,'_index.md'),directoryPage('Other unrendered parent','build: {list: local, render: never, publishResources: false}'));
    write(path.join(otherHidden,'local/_index.md'),directoryPage('Other local child','build: {list: local, publishResources: false}'));
    setRefs(path.join(otherHidden,'local/_index.md'),['/library/original/item']);
    const both=build(source,path.join(work,'two-unrendered-parents'));
    assert.notEqual(both.status,0);assert.match(both.stdout+both.stderr,/Public navigation:[\s\S]*requires an HTML page/);
  } finally {
    for(const folder of [directory,hidden,otherHidden,resourceOnly])fs.rmSync(folder,{recursive:true,force:true});
  }
});

test('matrix sections share references until a translated list replaces or clears them',()=>{
  const directory=path.join(source,'content/library/matrix'),destination=path.join(work,'matrix');
  const file=path.join(directory,'_index.md'),local=path.join(directory,'_index.zh.md');
  const config=path.join(source,'hugo.toml'),original=fs.readFileSync(config,'utf8');
  function check(expected,disabled=false) {
    passed(build(source,destination));
    for(const [,prefix] of locales) {
      if(disabled&&prefix==='/zh')continue;
      const rows=JSON.parse(read(prefix,'directory.json',destination)).direct['/library/matrix'];
      const selected=prefix==='/zh'?expected:'item';
      assert.deepEqual(rows.map(p=>p.path),selected?['/library/original/'+selected]:[],prefix);
      const html=read(prefix+'/library/matrix','index.html',destination);
      const url=prefix+'/p/'+(prefix==='/zh'?'translated-item':'item')+'/';
      assert.equal(html.includes(url+'#from=library/matrix'),selected==='item',prefix);
      assert.equal(read(prefix+'/library/matrix','index.xml',destination).includes(url),selected==='item',prefix);
      assert.equal(sources(read(url.slice(1),'index.html',destination),destination)
        .some(item=>item.logicalPath==='/library/matrix/'),selected==='item',prefix);
    }
  }
  try {
    write(file,directoryPage('Shared','sites: {matrix: {languages: "**"}}'));
    setRefs(file,['/library/original/item']);
    check('item');
    write(local,directoryPage('Localized'));
    check('item');
    setRefs(local,['/library/original/second']);
    check('second');
    setRefs(local,[]);
    check(null);
    write(config,'disableLanguages=["zh"]\n'+original);
    check(null,true);
  } finally {write(config,original);fs.rmSync(directory,{recursive:true,force:true});}
});

async function directoryPreview(directory) {
  const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const base='http://127.0.0.1:'+port;
  let logs='';
  function start() {
    const server=spawn(toolExecutable('hugo'),['server','--noBuildLock','--enableGitInfo=false','--disableLiveReload','--disableFastRender','--bind','127.0.0.1','--port',String(port),'--baseURL',base,'--destination',path.join(work,'preview')],
      {cwd:directory,env:fixtureEnvironment(work),windowsHide:true,stdio:['ignore','pipe','pipe']});
    server.stdout.on('data',chunk=>{logs+=chunk;});server.stderr.on('data',chunk=>{logs+=chunk;});return server;
  }
  let server=start();
  async function stop() {if(server.exitCode===null){const exited=new Promise(resolve=>server.once('exit',resolve));server.kill();await exited;}}
  async function until(check) {
    const deadline=Date.now()+15000;let last;
    while(Date.now()<deadline) {
      assert.equal(server.exitCode,null,logs);
      try {if(await check()){await delay(600);if(await check())return;}} catch(error) {last=error;}
      await delay(100);
    }
    assert.fail('Directory rebuild timed out. '+(last||'')+'\n'+JSON.stringify(await state().catch(()=>null))+'\n'+logs);
  }
  async function state() {const response=await fetch(base+'/directory.json',{signal:AbortSignal.timeout(1000),headers:{Connection:'close'}});assert.equal(response.status,200);return response.json();}
  async function text(route) {const response=await fetch(base+route,{signal:AbortSignal.timeout(1000),headers:{Connection:'close'}});assert.equal(response.status,200,route);return response.text();}
  async function edit(file,body) {
    const offset=logs.length;
    write(file,body);
    await until(()=>/Total in \d+ ms/.test(logs.slice(offset)));
    assert.doesNotMatch(logs.slice(offset),/^ERROR /m);
  }
  return {base,until,state,text,edit,stop,restart:()=>{server=start();}};
}

// Verify each state independently, then replay the edits and undo on a single server.
async function checkDirectoryEdits(root,file,states,check) {
  for(const [i,body] of states.entries()) {
    write(file,body);
    const destination=path.join(root,'output-'+i);
    passed(build(root,destination));
    await check(route=>read('',route,destination),i);
  }
  write(file,states[0]);
  const preview=await directoryPreview(root),get=name=>preview.text('/'+name);
  try {
    await preview.until(preview.state);
    await check(get,0);
    for(const i of [...states.keys()].slice(1).concat(0)) {
      await preview.edit(file,states[i]);
      await check(get,i);
    }
  } finally {await preview.stop();}
}

test('read-only columns keep physical descendants when the borrowed tree gains an empty aggregate',async()=>{
  const root=path.join(work,'borrowed'),file=name=>path.join(root,'content',name);
  fs.cpSync(source,root,{recursive:true});
  for(const key of ['catalog','empty','shelf','shelf/view/child'])write(file(key+'/_index.md'),directoryPage(key));
  write(file('catalog/book.md'),article('Borrowed'));
  write(file('shelf/view/_index.md'),directoryPage('View','','aggregate: /catalog').replace('page-collection-directory','page-content-only'));
  write(file('shelf/view/child/local.md'),article('Local').replace('2026-01-01','2026-06-01'));
  const empty=directoryPage('Unused','','aggregate: /empty').replace('page-collection-directory','page-collection-directory-all');
  await checkDirectoryEdits(root,file('catalog/unused/_index.md'),[directoryPage('Unused'),empty],async get=>{
    const main=extractBlocks(await get('shelf/index.html'),'main')[0];
    const row=extractBlocks(main.inner,'div',tag=>/\bdata-list-item\b/.test(tag))[0].open;
    assert.equal(extractTagAttribute(row,'data-sort-count'),'2');
    assert.equal(extractTagAttribute(row,'data-sort-date'),'20260601000000');
    const feed=await get('shelf/view/index.xml');
    assert.deepEqual([...feed.matchAll(/<guid>([^<]+)<\/guid>/g)].map(m=>new URL(m[1]).pathname),['/p/local/','/p/borrowed/']);
  });
});

test('automatic sections never inherit references from a translated section file',async()=>{
  const root=path.join(work,'automatic'),file=name=>path.join(root,'content',name);
  fs.cpSync(source,root,{recursive:true});
  write(file('_index.zh.md'),fs.readFileSync(file('_index.zh.md'),'utf8').replace('\n---\n',
    '\ncascade:\n  - target: {kind: section, path: /shelf}\n    build: {render: never, list: local, publishResources: false}\n---\n'));
  write(file('shelf/internal.zh.md'),article('Internal','layout: page-article-rss\nparams: {slots: []}'));
  const shelf=refs=>directoryPage('Shelf','',refs);
  await checkDirectoryEdits(root,file('shelf/_index.md'),[shelf(''),shelf('refs: []'),shelf('refs: [/library/original/item]')],async(get,i)=>{
    const en=JSON.parse(await get('directory.json')),zh=JSON.parse(await get('zh/directory.json'));
    assert.deepEqual(en.direct['/shelf'].map(p=>p.path),i===2?['/library/original/item']:[]);
    assert.deepEqual(zh.direct['/shelf'].map(p=>p.path),['/shelf/internal']);
  });
});

test('preview updates mapped dates, references and target URLs and reloads renamed section trees',async()=>{
  const file=path.join(source,'content/library/second/_index.md');
  const original=fs.readFileSync(file,'utf8'),target=path.join(source,'content/library/original/item/index.md'),originalTarget=fs.readFileSync(target,'utf8');
  const translated=path.join(source,'content/library/preview-translated'),translatedIndex=path.join(translated,'_index.zh.md');
  write(translatedIndex,directoryPage('Chinese preview','build: {list: local}'));
  const {base,until,state,text,stop,restart}=await directoryPreview(source);
  async function navigationMatches(target,first='/p/item/') {
    for(const route of [first,'/p/second/']) {
      const data=readBreadcrumbData(await text(route));
      assert.equal(data.error,'',route);
      assert.equal(Object.hasOwn(data.navigation.columns,'/library/second/'),route===target,
        route+' must track the current /library/second/ reference.');
    }
    return true;
  }
  function referenceGroup(content) {
    return content.split(/^## /m).find(group=>group.includes('](<'+base+'/library/second/>)'))||'';
  }
  let llms;
  try {
    // A new reference can reach the listing while both articles still have stale reverse links.
    const owner='/library/preview-translated';
    async function translatedMatches(target) {
      const items=JSON.parse(await text('/zh/directory.json')).direct[owner]||[];
      assert.deepEqual(items.map(item=>item.path),target?['/library/original/'+target]:[]);
      for(const [key,slug] of [['item','translated-item'],['second','second']]){
        const html=await text('/zh/p/'+slug+'/'),data=readBreadcrumbData(html);
        assert.equal(data.error,'',slug);
        assert.equal(Object.hasOwn(data.navigation.columns,owner+'/'),key===target,slug);
        assert.equal(html.includes('data-directory-reference="'+owner+'"'),key===target,slug);
      }
      return true;
    }
    await until(()=>translatedMatches(null));
    for(const target of ['item','second',null,'item']){
      setRefs(translatedIndex,target?['/library/original/'+target]:undefined);
      await until(()=>translatedMatches(target));
    }
    await until(async()=>((await state()).direct['/library/second']||[]).some(item=>item.path==='/library/original/item')
      &&navigationMatches('/p/item/'));
    // Only the nested section references the second article. When it becomes the
    // latest, the parent list and the same column URL must both update.
    const other=path.join(source,'content/library/original/second/index.md');
    const originalOther=fs.readFileSync(other,'utf8');
    const column=readBreadcrumbData(await text('/library/references/')).columnURLs['/library/'];
    assert.ok(column);
    async function checkDates(latest,earlier,later) {
      const main=extractBlocks(stripRawText(await text('/library/')),'main')[0].inner;
      const items=extractBlocks(main,'div',tag=>/\bdata-list-item\b/.test(tag));
      const rows=readNavigationResource(await text(column)).rows;
      for(const [name,count,date] of [['references',2,latest],['second',1,'20260101']]) {
        const href='/library/'+name+'/';
        const item=items.find(row=>extractStartTags(row.inner,'a').some(a=>extractTagAttribute(a,'href')===href));
        assert.equal(extractTagAttribute(item.open,'data-sort-count'),String(count),href);
        assert.equal(extractTagAttribute(item.open,'data-sort-date'),date+'000000',href);
      }
      const rank=name=>Number(rows.find(row=>row.href==='/library/'+name+'/').sort_date);
      return rank(earlier)<rank(later);
    }
    await until(()=>checkDates('20260101','references','second'));
    write(other,originalOther.replace('date: 2026-01-01','date: 2026-01-01\nlastmod: 2026-03-01'));
    await until(()=>checkDates('20260301','second','references'));
    write(other,originalOther);
    await until(()=>checkDates('20260101','references','second'));
    setRefs(file,['/library/original/second']);
    // The directory model can finish before deferred discovery output.
    await until(async()=>{
      const items=(await state()).direct['/library/second']||[];
      llms=await text('/llms.txt');const group=referenceGroup(llms);
      return items.length===1&&items[0].path==='/library/original/second'&&llms.startsWith('# ')
        &&group.includes('](<'+base+'/p/second/>)')&&!group.includes('](<'+base+'/p/item/>)')
        &&navigationMatches('/p/second/');
    });
    const main=extractBlocks(stripRawText(await text('/library/second/')),'main')[0].inner;
    assert.ok(main.includes('/p/second/#from=library/second'));
    assert.ok(!main.includes('/p/item/'));
    for(const lang of ['zh','ar']){
      const translatedGroup=JSON.parse(await text('/'+lang+'/directory.json')).direct['/library/second'];
      assert.deepEqual(translatedGroup.map(p=>p.path),['/library/original/second']);
      const listing=await text('/'+lang+'/library/second/');
      assert.ok(listing.includes('/'+lang+'/p/second/#from=library/second'));
      const translatedSource=readBreadcrumbData(await text('/'+lang+'/p/second/'));
      assert.ok(Object.hasOwn(translatedSource.navigation.columns,'/library/second/'));
    }
    const feed=await text('/library/second/index.xml');
    assert.ok(feed.includes('/p/second/'));assert.ok(!feed.includes('/p/item/'));
    // Keep checking the same URL after the last article stops linking to it.
    const secondColumn=readBreadcrumbData(await text('/p/second/')).columnURLs['/library/second/'];
    const linkedPages=async()=>readNavigationResource(await text(secondColumn)).rows.map(row=>new URL(row.href,base).pathname);
    assert.deepEqual(await linkedPages(),['/p/second/']);
    assert.ok(referenceGroup(llms).includes('](<'+base+'/p/second/>)'));
    assert.ok(!referenceGroup(llms).includes('](<'+base+'/p/item/>)'));
    assert.doesNotMatch(await text('/p/item/'),/data-directory-reference=(?:"\/library\/second"|\/library\/second(?:\s|>))/);
    setRefs(file,[]);await until(async()=>{
      const items=(await state()).direct['/library/second']||[];
      llms=await text('/llms.txt');
      return items.length===0&&llms.startsWith('# ')&&llms.includes('](<'+base+'/p/second/>)')
        &&!referenceGroup(llms).includes('](<'+base+'/p/second/>)')&&navigationMatches(null);
    });
    assert.ok(!referenceGroup(llms).includes('](<'+base+'/p/second/>)'),'Clearing the list removes only that group occurrence.');
    assert.ok(llms.includes('](<'+base+'/p/second/>)'),'The physical group retains the page.');
    assert.deepEqual(await linkedPages(),[],'Clearing the last reference must also empty the published column.');
    write(file,original);await until(async()=>{
      const items=(await state()).direct['/library/second']||[];
      llms=await text('/llms.txt');
      return items.some(item=>item.path==='/library/original/item')&&llms.startsWith('# ')
        &&referenceGroup(llms).includes('](<'+base+'/p/item/>)')&&navigationMatches('/p/item/');
    });
    assert.ok(referenceGroup(llms).includes('](<'+base+'/p/item/>)'),'Restoring the list restores its group occurrence.');
    assert.deepEqual(await linkedPages(),['/p/item/']);
    write(target,originalTarget.replace('url: p/item/','url: p/renamed-item/'));
    let discovery;
    await until(async()=>{
      const items=(await state()).direct['/library/second']||[];
      discovery=await Promise.all(['/en/sitemap.xml','/llms.txt'].map(text));
      return items.some(item=>item.url==='/p/renamed-item/')&&discovery.every(content=>
        content.includes(base+'/p/renamed-item/')&&!content.includes(base+'/p/item/'))
        &&navigationMatches('/p/renamed-item/','/p/renamed-item/');
    });
    for(const content of discovery) {
      assert.ok(content.includes(base+'/p/renamed-item/'));
      assert.ok(!content.includes(base+'/p/item/'),'Discovery outputs must remove the old canonical URL.');
    }
    // Hugo 0.157 on Windows needs a restart to discover a renamed section tree.
    await stop();fs.renameSync(path.join(source,'content/library/second'),path.join(source,'content/library/renamed'));restart();
    await until(async()=>{const index=await state();return !index.direct['/library/second']&&(index.incoming['/library/original/item']||[]).some(item=>item.path==='/library/renamed');});
    fs.rmSync(path.join(source,'content/library/renamed'),{recursive:true,force:true});
    await until(async()=>!(await state()).incoming['/library/original/item']?.some(item=>item.path==='/library/renamed'));
  } finally {
    await stop();
    fs.rmSync(translated,{recursive:true,force:true});
    write(target,originalTarget);
  }
});
