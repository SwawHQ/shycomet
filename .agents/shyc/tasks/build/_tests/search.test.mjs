import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {indexSite} from '../run.mjs';
import {searchSelection,sourceGlobs} from '../search.mjs';

test('source globs expand directories and preserve native patterns',()=>{
  assert.deepEqual(sourceGlobs(['p/','docs/**/*.html'],'zh/'),['zh/p/**/*.html','zh/docs/**/*.html']);
  assert.deepEqual(sourceGlobs('*.html'),['*.html']);
  assert.deepEqual(sourceGlobs('**/*.html'),['**/*.html']);
  assert.deepEqual(sourceGlobs('(?i)docs/[a-z]*.html','zh(1)/'),['zh\\(1\\)/(?i)docs/[a-z]*.html']);
  for(const source of [[],['rss'],'selector','*','a.txt','../','/p/','C:/p/','a/../../',42])
    assert.throws(()=>sourceGlobs(source),/Search source/);
});

test('search file selection preserves subpaths and rejects invalid selections',async ()=>{
  const parent=path.join(os.tmpdir(),'swaw/shycomet/search-selection');fs.mkdirSync(parent,{recursive:true});
  const root=fs.mkdtempSync(path.join(parent,'run-'));
  try {
    assert.equal(await searchSelection(root),null);
    fs.mkdirSync(path.join(root,'site'));fs.mkdirSync(path.join(root,'zh/post'),{recursive:true});
    fs.writeFileSync(path.join(root,'zh/post/index.html'),'<article>body</article>');
    const file=path.join(root,'site/search-index.json');
    const write=groups=>fs.writeFileSync(file,JSON.stringify({base:'https://example.org/sub/',groups:groups.map(g=>({source:'rss',root:'/sub/zh/',...g}))}));
    write([{selector:'.page-content',urls:['/sub/zh/post/']}]);
    const selection=await searchSelection(root);assert.equal(selection.glob,'zh/post/index.html');assert.equal(selection.root_selector,'.page-content');
    fs.writeFileSync(path.join(root,'zh/post/notice(1).html'),'<article>notice</article>');
    write([{selector:'.page-content',urls:['/sub/zh/post/notice%281%29.html']}]);
    assert.equal((await searchSelection(root)).glob,'zh/post/notice\\(1\\).html');
    for(const layout of ['page-article-rss',['page-article-rss','page-article-norss']]) {
      write([{source:{layout},selector:'.page-content',urls:['/sub/zh/post/']},
        {source:'rss',selector:'.page-content',urls:['/sub/zh/post/']},
        {source:'docs/',selector:'.page-content'}]);
      assert.equal((await searchSelection(root)).glob,'{zh/docs/**/*.html,zh/post/index.html}');
      write([{source:{layout},selector:'article',urls:['/sub/zh/%2e%2e%2f%2e%2e%2foutside.html']}]);
      await assert.rejects(searchSelection(root),/Invalid search file path/);
    }
    write([{selector:'.article',urls:['https://other.org/sub/zh/post/']}]);
    await assert.rejects(searchSelection(root),/outside site/);
    write([{selector:'.article',urls:['/sub/zh/post/']},{selector:'main',urls:[]}]);
    await assert.rejects(searchSelection(root),/same nonempty/);
    for(const urls of [undefined,null,{},0,'', {length:0}]) {
      write([{selector:'.article',urls}]);
      await assert.rejects(searchSelection(root),/Search URLs must be an array/);
    }
    for(const value of [null,42,'',{}]) {
      write([{selector:'.article',urls:[value]}]);
      await assert.rejects(searchSelection(root),/Invalid search URL/);
    }
    write([{selector:'.article',urls:[]}]);assert.deepEqual(await searchSelection(root),{});
    write([{selector:'.article',source:['p/','docs/**/*.html']}]);
    assert.equal((await searchSelection(root)).glob,'{zh/p/**/*.html,zh/docs/**/*.html}');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('large RSS lists only combine fully selected HTML directories and stage sparse language unions',async t=>{
  setEnvironment(t,{PAGEFIND_MAX_FRAGMENTS:undefined});
  const parent=path.join(os.tmpdir(),'swaw/shycomet/search-selection');fs.mkdirSync(parent,{recursive:true});
  const root=fs.mkdtempSync(path.join(parent,'large-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const write=(relative,text)=>{
    const target=path.join(root,relative);
    fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,text);
  };
  const slug='product-'+'x'.repeat(88);
  const files=Array.from({length:400},(_,i)=>'p/'+slug+i+'.html');
  for(const file of files)write(file,file);
  write('index.html','home');
  write('zh/docs/.guide/index.html','guide');
  write('zh/docs/目录.html','Chinese');
  write('zh/other/index.html','excluded');
  write('ar/posts/first.html','Arabic');
  write('ar/posts/more/second.html','excluded');
  const manifest='site/search-index.json',selector='article';
  const save=(source='docs/')=>write(manifest,JSON.stringify({base:'https://example.org/docs/',max_fragments:0,groups:[
    {source:'rss',selector,urls:[...files,files[0]].map(file=>'/docs/'+file)},
    {source,root:'/docs/zh/',selector},
    {source:'posts/*.html',root:'/docs/ar/',selector}
  ]}));
  save();
  const compact=await searchSelection(root);
  assert.equal(compact.paths,undefined);
  assert.deepEqual(new Set(compact.glob.slice(1,-1).split(',')),new Set(['p/**/*.html','zh/docs/**/*.html','ar/posts/*.html']));
  write('p/alias/index.html','excluded');
  const expected=new Set([...files,'zh/docs/.guide/index.html','zh/docs/目录.html','ar/posts/first.html']);
  assert.deepEqual((await searchSelection(root)).paths,expected);
  save('docs/[a-z]*.html');
  const mixed=await searchSelection(root);
  assert(mixed.glob.includes('zh/docs/[a-z]*.html'));
  assert(mixed.glob.includes('p/**/*.html'));
  assert(!mixed.glob.includes('zh/docs/**/*.html'));
  assert(!mixed.paths.has('p/alias/index.html'));
  save();
  let work;
  const deps={prepare:async()=>{},executable:()=> 'pagefind',index:async(exe,args,{cwd})=>{
    work=cwd;
    const config=JSON.parse(fs.readFileSync(path.join(cwd,'pagefind.json'),'utf8'));
    assert.equal(config.output_path,path.join(work,'output'));
    assert(!fs.existsSync(path.join(root,'pagefind')));
    assert.equal(config.output_subdir,undefined);assert.equal(config.glob,'**/*.html');
    assert.equal(config.root_selector,selector);assert.equal(config.max_fragments,0);
    assert.equal(path.dirname(config.site),work);
    const staged=fs.readdirSync(config.site,{recursive:true}).filter(f=>f.endsWith('.html'));
    assert.deepEqual(new Set(staged.map(f=>f.split(path.sep).join('/'))),expected);
    assert.equal(fs.readFileSync(path.join(config.site,files[0]),'utf8'),files[0]);
    return 3;
  }};
  // A cross-volume destination must use a copy without changing the source.
  const link=fs.linkSync;
  t.mock.method(fs,'linkSync',(source,target)=>{
    if(source===path.join(root,files[0]))throw Object.assign(new Error('cross-device'),{code:'EXDEV'});
    link(source,target);
  });
  assert.equal(await indexSite(root,deps),3);
  assert(!fs.existsSync(work));assert(!fs.existsSync(path.join(root,manifest)));
  assert.equal(fs.readFileSync(path.join(root,'p/alias/index.html'),'utf8'),'excluded');
  save();
  await assert.rejects(indexSite(root,{...deps,index:async(exe,args,{cwd})=>{work=cwd;throw new Error('interrupted');}}),/interrupted/);
  assert(!fs.existsSync(work));
});

function searchFixture(t,folders) {
  const parent=path.join(os.tmpdir(),'swaw/shycomet/search-selection');fs.mkdirSync(parent,{recursive:true});
  const root=fs.mkdtempSync(path.join(parent,'native-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const name of ['site',...folders])fs.mkdirSync(path.join(root,name),{recursive:true});
  const write=(file,lang)=>{
    fs.writeFileSync(path.join(root,file),
      '<!doctype html><html lang="'+lang+'"><body><article>Searchable article '+file+'</article></body></html>');
    return '/docs/'+file;
  };
  const manifest=path.join(root,'site/search-index.json');
  const save=(groups,disabledRoots=[])=>fs.writeFileSync(manifest,JSON.stringify({
    base:'https://example.org/docs/',max_fragments:1,disabledRoots,groups:groups.map(group=>({selector:'article',...group}))
  }));
  const counts=async (groups,disabledRoots)=>{
    save(groups,disabledRoots);
    assert.equal(await indexSite(root),0);
    assert(!fs.existsSync(manifest));
    const {languages}=JSON.parse(fs.readFileSync(path.join(root,'pagefind/pagefind-entry.json'),'utf8'));
    return Object.fromEntries(Object.entries(languages).map(([lang,entry])=>[lang,entry.page_count]));
  };
  return {root,write,save,counts};
}

test('explicit search URLs stay inside the resolved build directory',async t=>{
  const {root,write,save}=searchFixture(t,['posts']);
  const outside=searchFixture(t,[]);
  write('posts/index.html','en');
  outside.write('index.html','en');
  const link=(name,target)=>fs.symlinkSync(target,path.join(root,name),process.platform==='win32'?'junction':'dir');
  link('inside',path.join(root,'posts'));
  link('outside',outside.root);
  const upper=root.toUpperCase();
  const destination=process.platform==='win32'&&fs.existsSync(upper)&&
    fs.realpathSync.native(upper)===fs.realpathSync.native(root)?upper:root;
  save([{source:'rss',urls:['/docs/inside/']}]);
  assert.equal((await searchSelection(destination)).glob,'inside/index.html');
  save([{source:'rss',urls:['/docs/outside/']}]);
  await assert.rejects(searchSelection(destination),/Search file outside build/);
  save([{source:'rss',urls:['/docs/missing/','/docs/outside/','https://other.org/']}]);
  await assert.rejects(searchSelection(destination),{code:'ENOENT'});
  save([{source:'rss',urls:['/docs/outside/','/docs/missing/','https://other.org/']}]);
  await assert.rejects(searchSelection(destination),/Search file outside build/);
});

test('root filename patterns skip staging even with a child language directory',async t=>{
  const {root,write,save}=searchFixture(t,['p','zh']);
  write('index.html','en');write('p/one.html','en');write('zh/index.html','zh');
  for(const source of ['*.html','index.html','[a-z]*.html',['*.html','p/']]) {
    save([{root:'/docs/',source}],['/docs/zh/']);
    assert.equal((await searchSelection(root)).paths,undefined);
  }
});

test('recursive search respects disabled and narrower language roots under a base path',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {write,counts}=searchFixture(t,['p','zh','ar','中文']);
  write('p/one.html','en');
  write('zh/one.html','zh');
  write('中文/other.html','zh');
  const ar=write('ar/one.html','ar');
  write('ar/two.html','ar');
  const broad={source:'**/*.html',root:'/docs/'};
  const disabled=['/docs/zh/','/docs/%E4%B8%AD%E6%96%87/'];
  assert.deepEqual(await counts([broad,{root:'/docs/ar/',source:'rss',urls:[ar]}],disabled),{en:1,ar:1});
  assert.deepEqual(await counts([broad,{root:'/docs/ar/',source:'[o]*.html'}],disabled),{en:1,ar:1});
  assert.deepEqual(await counts([{...broad,source:['zh/','p/']}],disabled),{en:1});
  assert.deepEqual(await counts([{root:'/docs/ar/',source:'**/*.html'}],['/docs/',...disabled]),{ar:2});
  assert.deepEqual(await counts([broad],[...disabled,'/docs/ar/']),{en:1});
});

test('a disabled subtree must not supply the only matches for the root language',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {write,counts}=searchFixture(t,['zh']);
  write('zh/one.html','zh');
  assert.deepEqual(await counts([{root:'/docs/',source:'*.html'}],['/docs/zh/']),{});
  assert.deepEqual(await counts([{root:'/docs/',source:'**/*.html'}],['/docs/zh/']),{});
  await assert.rejects(counts([{root:'/docs/',source:'zh/[.html'}],['/docs/zh/']),/Pagefind/);
  write('index.html','en');
  for(const source of ['*.html','index.html',['*.html','*/one.html']])
    assert.deepEqual(await counts([{root:'/docs/',source}],['/docs/zh/']),{en:1});
  for(const source of ['zh/','[z]h/'])
    assert.deepEqual(await counts([{root:'/docs/',source}],['/docs/zh/']),{});
});

test('native Pagefind publishes empty directory selections and rejects malformed globs',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {root,write,counts}=searchFixture(t,['p','zh']);
  const en={root:'/docs/',source:'p/'};
  const zh={root:'/docs/zh/',source:{layout:'page-article-rss'},urls:[write('zh/one.html','zh')]};
  assert.deepEqual(await counts([en,zh]),{zh:1});
  assert.deepEqual(await counts([en],[zh.root]),{});
  assert.deepEqual(await counts([en,{...zh,urls:[]}]),{});
  write('p/one.html','en');
  assert.deepEqual(await counts([en]),{en:1});
  const entry=path.join(root,'pagefind/pagefind-entry.json'),before=fs.readFileSync(entry,'utf8');
  await assert.rejects(counts([{...en,source:'p/[.html'}]),/Pagefind/);
  assert.equal(fs.readFileSync(entry,'utf8'),before);
});

test('large layout selections with custom HTML suffixes keep the Pagefind glob bounded',async t=>{
  const {root,write,save}=searchFixture(t,['p']);
  const slug='product-'+'自定义文章路径'.repeat(9);
  const urls=Array.from({length:200},(_,i)=>write('p/'+slug+i+'.htm','zh'));
  write('p/unlisted.htm','zh');
  save([{source:{layout:'page-article-rss'},urls}]);
  const {glob,paths}=await searchSelection(root);
  assert.ok(Buffer.byteLength(glob)<=32*1024);
  assert.deepEqual(paths,new Set(urls.map(url=>url.slice('/docs/'.length))));
});

function mixedCaseFixture(t) {
  const fixture=searchFixture(t,['zh','docs','fr/posts','fr/guide']);
  const {write}=fixture,slug='product-'+'x'.repeat(88);
  const urls=Array.from({length:360},(_,i)=>write('zh/'+slug+i+'.html','zh'));
  urls.push(write('zh/Listed.HTML','zh'));
  write('docs/Post.HTML','en');
  for(const dir of ['fr/posts','fr/guide']) {
    write(dir+'/one.html','fr');write(dir+'/two.HTML','fr');
  }
  const groups=[
    {source:{layout:'page-article-rss'},root:'/docs/zh/',urls},
    {source:'(?i)docs/*.html',root:'/docs/'},
    {source:['posts/*.html','guide/'],root:'/docs/fr/'}
  ];
  return {...fixture,groups};
}

test('case-sensitive staging keeps mixed-case suffixes for native globs and explicit URLs',async t=>{
  const {root,write,save,groups}=mixedCaseFixture(t);
  save(groups);
  const platform=Object.getOwnPropertyDescriptor(process,'platform');
  try {
    // Exercise the case-sensitive planner on Windows without changing the native indexer.
    Object.defineProperty(process,'platform',{value:'linux'});
    const compact=await searchSelection(root);
    assert.equal(compact.paths,undefined);
    assert.ok(compact.glob.includes('zh/Listed.HTML'));
    write('zh/unlisted.html','zh');
    const {paths,additional}=await searchSelection(root);
    assert.equal(additional[0].glob,'(?i)docs/*.html');
    assert.ok(additional[0].paths.has('docs/Post.HTML'));
    assert.ok(paths.has('zh/Listed.HTML'));
    for(const dir of ['fr/posts','fr/guide']) {
      assert.ok(paths.has(dir+'/one.html'));
      assert.ok(!paths.has(dir+'/two.HTML'));
    }
  } finally {Object.defineProperty(process,'platform',platform);}
});

test('native Pagefind applies case flags alongside ordinary globs in a staged index',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {write,counts,groups}=mixedCaseFixture(t);
  write('zh/unlisted.html','zh');
  assert.deepEqual(await counts(groups),{zh:groups[0].urls.length,en:1,fr:process.platform==='win32'?4:2});
});

test('native Pagefind keeps literal parentheses when staging a single match beside a native glob',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {write,counts}=searchFixture(t,['zh','p','ar']);
  const slug='product-'+'x'.repeat(88);
  const urls=Array.from({length:360},(_,i)=>write('zh/'+slug+i+'.html','zh'));
  write('zh/unlisted.html','zh');
  write('p/notice(1).html','en');
  write('ar/alpha.html','ar');write('ar/other.html','ar');
  assert.deepEqual(await counts([
    {source:{layout:'page-article-rss'},root:'/docs/zh/',urls},
    {source:'p/*.html',root:'/docs/'},
    {source:'[ab]*.html',root:'/docs/ar/'}
  ]),{zh:urls.length,en:1,ar:1});
});

test('native Pagefind excludes unlisted siblings when Windows directory casing differs',{skip:!process.env.SHYC_TEST_DEV||process.platform!=='win32'},async t=>{
  const {write,counts}=searchFixture(t,['Posts/omit','posts']);
  write('Posts/manual.html','en');write('Posts/omit/index.html','en');
  const slug='product-'+'x'.repeat(88);
  const urls=Array.from({length:360},(_,i)=>write('posts/'+slug+i+'.html','en'));
  assert.deepEqual(await counts([{source:{layout:'page-article-rss'},urls}]),{en:urls.length});
});

test('native Pagefind combines 10,000 selected pages with root and language globs',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {write,counts}=searchFixture(t,['zh','ar','fr']);
  const urls=Array.from({length:10000},(_,i)=>write('zh/long-product-name-for-search-'+i+'.html','zh'));
  write('zh/unlisted.html','zh');
  for(const [prefix,lang] of [['','en'],['ar/','ar']]) {
    for(const file of ['alpha.html','beta.html','c.html'])write(prefix+file,lang);
  }
  const custom=write('fr/article.htm','fr');
  write('fr/unlisted.htm','fr');
  assert.deepEqual(await counts([
    {source:{layout:'page-article-rss'},root:'/docs/zh/',urls},
    {source:'[ab]*.html',root:'/docs/'},
    {source:'[ab]*.html',root:'/docs/ar/'},
    {source:'rss',root:'/docs/fr/',urls:[custom]}
  ]),{zh:10000,en:2,ar:2,fr:1});
});

function setEnvironment(t,overrides) {
  for(const [key,value] of Object.entries(overrides)) {
    const previous=process.env[key];
    t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
    if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
}

test('managed Pagefind children receive only the resolved fragment limit from PAGEFIND_*',async t=>{
  const {root,write}=searchFixture(t,['p']);
  write('p/index.html','en');
  setEnvironment(t,{SHYC_TEST_MARKER:'kept',Pagefind_Unknown:'removed',PAGEFIND_MAX_FRAGMENTS:'17'});
  const index=async(exe,args,{env,cwd})=>{
    assert.equal(env.SHYC_TEST_MARKER,'kept');
    assert.deepEqual(Object.keys(env).filter(key=>/^PAGEFIND_/i.test(key)),[]);
    if(!args.length)assert.equal(JSON.parse(fs.readFileSync(path.join(cwd,'pagefind.json'),'utf8')).max_fragments,17);
    return 3;
  };
  for(const additional of [undefined,[{paths:new Set(),glob:'q/*.html'}]]) {
    const selection=()=>({paths:new Set(['p/index.html']),glob:'p/*.html',root_selector:'article',max_fragments:1,additional});
    const build=()=>indexSite(root,{selection,index,prepare:async()=>{},executable:()=>'pagefind'});
    assert.equal(await build(),3);
    assert.equal(process.env.Pagefind_Unknown,'removed');
    assert.equal(process.env.PAGEFIND_MAX_FRAGMENTS,'17');
    for(const invalid of ['-1','4294967296','1.5','']) {
      process.env.PAGEFIND_MAX_FRAGMENTS=invalid;
      await assert.rejects(build(),/PAGEFIND_MAX_FRAGMENTS/);
    }
    process.env.PAGEFIND_MAX_FRAGMENTS='17';
  }
});

test('native Pagefind keeps the selected files, content, language and output across indexing modes',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {root:other,write}=searchFixture(t,[]);
  write('foreign.html','de');
  const overrides={
    PAGEFIND_SITE:other,PAGEFIND_OUTPUT_PATH:path.join(other,'output'),PAGEFIND_OUTPUT_SUBDIR:'redirected',
    PAGEFIND_KEEP_INDEX_URL:'true',PAGEFIND_WRITE_PLAYGROUND:'true',PAGEFIND_MAX_FRAGMENTS:'+0',
    PAGEFIND_GLOB:'**/*.html',PAGEFIND_ROOT_SELECTOR:'main',PAGEFIND_EXCLUDE_SELECTORS:'b',
    PAGEFIND_FORCE_LANGUAGE:'fr',PAGEFIND_INCLUDE_CHARACTERS:'@'
  };
  setEnvironment(t,overrides);
  const files=new Set(['p/index.html','q/index.html','q/skip.html']);
  for(const input of [
    {glob:'{p,q}/index.html'},
    {paths:files,glob:'{p,q}/index.html'},
    {paths:new Set(['p/index.html']),glob:'p/*.html',
      additional:[{paths:new Set(['q/index.html','q/skip.html']),glob:'q/index.html'}]}
  ]) {
    const {root,write}=searchFixture(t,['p','q']);
    for(const dir of ['p','q'])fs.writeFileSync(path.join(root,dir,'index.html'),
      '<html lang="en"><body><article>Inside <b>kept</b>.</article><main>Outside</main></body></html>');
    write('q/skip.html','en');
    const bundle=path.join(root,'pagefind'),fragments=path.join(bundle,'fragment');
    assert.equal(await indexSite(root,{selection:()=>({root_selector:'article',max_fragments:1,...input})}),0);
    const entry=JSON.parse(fs.readFileSync(path.join(bundle,'pagefind-entry.json'),'utf8'));
    const pages=fs.readdirSync(fragments).map(file=>{
      const data=gunzipSync(fs.readFileSync(path.join(fragments,file))).toString();
      const {url,content}=JSON.parse(data.slice('pagefind_dcd'.length));
      return [url,content];
    }).sort();
    assert.deepEqual(pages,[['/p/','Inside kept.'],['/q/','Inside kept.']]);
    assert.deepEqual(Object.keys(entry.languages),['en']);
    assert.equal(entry.languages.en.page_count,2);
    assert(!entry.include_characters.includes('@'));
    assert(!fs.existsSync(path.join(bundle,'playground/index.html')));
    assert(!fs.existsSync(overrides.PAGEFIND_OUTPUT_PATH));
    assert(!fs.existsSync(path.join(root,'redirected')));
    for(const [key,value] of Object.entries(overrides))assert.equal(process.env[key],value);
  }
});

test('mixed Pagefind inputs share selector, fragment limit and rollback',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {root,write}=searchFixture(t,['p']);
  write('p/one.htm','en');write('p/two.html','en');
  fs.writeFileSync(path.join(root,'p/skip.html'),'<html lang="en"><body>Outside article</body></html>');
  const rebuild=glob=>indexSite(root,{selection:()=>({
    paths:new Set(['p/one.htm']),glob:'**/*.htm',root_selector:'article',max_fragments:1,
    additional:[{paths:new Set(['p/two.html','p/skip.html']),glob}]
  })});
  const entry=path.join(root,'pagefind/pagefind-entry.json');
  const fragments=()=>fs.readdirSync(path.join(root,'pagefind/fragment')).filter(name=>name.endsWith('.pf_fragment'));
  setEnvironment(t,{PAGEFIND_MAX_FRAGMENTS:undefined});
  assert.equal(await rebuild('p/*.html'),0);
  assert.equal(JSON.parse(fs.readFileSync(entry,'utf8')).languages.en.page_count,2);
  assert.equal(fragments().length,1);
  assert.equal(await rebuild('p/[z]*.html'),0);
  assert.equal(JSON.parse(fs.readFileSync(entry,'utf8')).languages.en.page_count,1);
  process.env.PAGEFIND_MAX_FRAGMENTS='0';
  assert.equal(await rebuild('p/*.html'),0);
  assert.equal(JSON.parse(fs.readFileSync(entry,'utf8')).languages.en.page_count,2);
  const before=fs.readFileSync(entry,'utf8');
  const existing=fragments().sort();
  await assert.rejects(rebuild('p/[.html'),/Pagefind/);
  process.env.PAGEFIND_MAX_FRAGMENTS='-1';
  await assert.rejects(rebuild('p/*.html'),/PAGEFIND_MAX_FRAGMENTS/);
  assert.equal(fs.readFileSync(entry,'utf8'),before);
  assert.deepEqual(fragments().sort(),existing);
});
