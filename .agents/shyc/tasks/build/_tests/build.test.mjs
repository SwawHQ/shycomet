import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {build,buildArguments,indexSite} from '../run.mjs';

test('build argument errors name the invoked command, including dev/build',()=>{
  for(const command of ['build','dev/build']) {
    const entry=fileURLToPath(new URL('../../'+command+'/entry.mjs',import.meta.url));
    for(const [args,message] of [
      [['--typo'],'Unknown or repeated option: --typo'],
      [['--templateMetrics','--templateMetrics'],'Unknown or repeated option: --templateMetrics'],
      [['--templateMetrics','--destination','content'],'Build destination must not contain site source.'],
      [['--destination','content'],'Build destination must not contain site source.']
    ]) {
      const result=spawnSync(process.execPath,[entry,...args],{encoding:'utf8'});
      assert.equal(result.status,1);
      assert.ok(result.stderr.includes(message),result.stderr);
      assert.ok(result.stderr.includes('shyc '+command+'/help'),result.stderr);
    }
  }
});

test('template metrics are opt-in and preserve the Hugo destination and base URL',()=>{
  const options={destination:'public',baseURL:'https://example.org/docs/'};
  const {args}=buildArguments(options);
  assert.ok(!args.includes('--templateMetrics'));
  assert.deepEqual(buildArguments({...options,templateMetrics:true}).args,[...args,'--templateMetrics']);
});

test('static mounts reserve column.json before publishing or starting the preview',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'shyc-static-columns-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const check=mount=>buildArguments({destination:'public'},root,{module:{mounts:[mount]}});
  const source='assets-for-copy',target='static',directory=path.join(root,source,'docs');
  fs.mkdirSync(directory,{recursive:true});
  fs.writeFileSync(path.join(directory,'index.json'),'{}');
  check({source,target});
  fs.writeFileSync(path.join(directory,'column.json'),'{}');
  assert.throws(()=>check({source,target}),/column\.json.*reserved for navigation/);
  assert.throws(()=>check({source,target:'static\\zh'}),/column\.json.*reserved for navigation/);
  assert.throws(()=>check({source:source+'/docs/index.json',target:'static/docs/column.json'}),/reserved for navigation/);
  check({source,target:'assets'});
  check({source,target,files:['**/index.json']});
  check({source,target,files:['! **/column.json']});
  fs.writeFileSync(path.join(root,source,'column.json'),'{}');
  assert.throws(()=>check({source,target,files:['! **/column.json']}),/reserved for navigation/);
  check({source,target,files:['! column.json','! **/column.json']});
  const nested=path.join(directory,'guides','COLUMN.JSON');
  fs.mkdirSync(nested,{recursive:true});
  assert.throws(()=>check({source,target,files:['docs/guides/**']}),/reserved for navigation/);
  check({source,target,files:['! docs/guides','docs/guides/**']});
});

test('build passes search settings through pagefind.json and stops on failure',async t=>{
  const override=process.env.PAGEFIND_MAX_FRAGMENTS;
  if(override!==undefined) {
    delete process.env.PAGEFIND_MAX_FRAGMENTS;
    t.after(()=>{process.env.PAGEFIND_MAX_FRAGMENTS=override;});
  }
  const parent=path.join(os.tmpdir(),'swaw/shycomet/build-tests');fs.mkdirSync(parent,{recursive:true});
  const destination=fs.mkdtempSync(path.join(parent,'run-'));
  t.after(()=>fs.rmSync(destination,{recursive:true,force:true}));
  const calls=[];
  const deps={
    configuration:async()=>({}),prepare:async names=>calls.push(names),executable:()=> 'pagefind',
    render:async args=>{calls.push(args);return 2;},
    index:async(exe,args,{cwd})=>{
      calls.push([exe,args,JSON.parse(fs.readFileSync(path.join(cwd,'pagefind.json'),'utf8')),cwd]);
      return 3;
    }
  };
  const options={destination,baseURL:'https://example.org/docs/'};
  assert.equal(await build(options,deps),2);assert.equal(calls.length,1);
  fs.mkdirSync(path.join(destination,'site'));
  const file=path.join(destination,'site/search-index.json');
  fs.writeFileSync(path.join(destination,'post.html'),'<article class="page-content">Post</article>');
  const groups=[{source:{layout:'page-article-rss'},urls:['/docs/post.html'],root:'/docs/',selector:'.page-content'}];
  deps.render=async args=>{calls.push(args);return 0;};
  for(const settings of [{},{max_fragments:0},{max_fragments:1000}]) {
    calls.length=0;
    fs.writeFileSync(file,JSON.stringify({base:options.baseURL,groups,...settings}));
    assert.equal(await build(options,deps),3);
    assert.equal(calls[0][calls[0].indexOf('--destination')+1],destination);
    const [exe,args,config,work]=calls[2];
    assert.equal(exe,'pagefind');assert.deepEqual(args,[]);
    assert.deepEqual(config,{site:destination,output_path:path.join(work,'output'),root_selector:'.page-content',glob:'post.html',...settings});
    assert(!fs.existsSync(work));
    assert(!fs.existsSync(file));
  }
});
test('build rejects source and ancestor destinations',()=>{
  for(const destination of ['.','..',path.parse(process.cwd()).root,'content','module/output','.agents/output','layouts','static','data','i18n','config','.codex','.aws'])
    assert.throws(()=>buildArguments({destination}),/site source/);
});

test('build protects custom source directories and mounts before rendering',async()=>{
  for(const config of [{layoutdir:'custom-templates'},{module:{mounts:[{source:'custom-templates',target:'layouts'}]}},{languages:{zh:{contentdir:'custom-templates'}}}]) {
    assert.throws(()=>buildArguments({destination:'custom-templates'},process.cwd(),config),/site source/);
    await assert.rejects(build({destination:'custom-templates'},{configuration:async()=>config,render:()=>assert.fail('must not render')}),/site source/);
  }
});

test('build skips Pagefind for absent search and emits an empty entry for empty RSS',async()=>{
  const parent=path.join(os.tmpdir(),'swaw/shycomet/build-tests');fs.mkdirSync(parent,{recursive:true});
  const work=fs.mkdtempSync(path.join(parent,'run-'));
  try {
    const deps={configuration:async()=>({}),render:async()=>0,prepare:()=>assert.fail('must not prepare Pagefind'),index:()=>assert.fail('must not index'),selection:()=>null};
    assert.equal(await build({destination:work},deps),0);
    deps.selection=()=>({});
    assert.equal(await build({destination:work},deps),0);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(work,'pagefind/pagefind-entry.json'),'utf8')),{languages:{}});
  } finally {fs.rmSync(work,{recursive:true,force:true});}
});

function searchFixture(t) {
  const parent=path.join(os.tmpdir(),'swaw/shycomet/build-tests');fs.mkdirSync(parent,{recursive:true});
  const work=fs.mkdtempSync(path.join(parent,'rebuild-'));
  t.after(()=>fs.rmSync(work,{recursive:true,force:true}));
  const site=path.join(work,'site');fs.mkdirSync(site);
  const output=path.join(site,'pagefind'),entry=path.join(output,'pagefind-entry.json');
  return {site,output,entry};
}

test('first indexing publishes only a validated bundle and can retry after interruption',async t=>{
  const {site,output,entry}=searchFixture(t);
  let work;
  const attempt=(status,manifest,link)=>indexSite(site,{
    selection:()=>({glob:'*.html'}),prepare:async()=>{},executable:()=> 'pagefind',
    index:async(exe,args,{cwd})=>{
      work=cwd;
      const {output_path:target}=JSON.parse(fs.readFileSync(path.join(cwd,'pagefind.json'),'utf8'));
      fs.mkdirSync(target);
      fs.writeFileSync(path.join(target,'pagefind.js'),'script');
      if(manifest)fs.writeFileSync(path.join(target,'pagefind-entry.json'),JSON.stringify(manifest));
      if(link)fs.symlinkSync(link,path.join(target,'fragment'),'junction');
      return status;
    }
  });
  assert.equal(await attempt(130),130);
  assert(!fs.existsSync(output));assert(!fs.existsSync(work));
  await assert.rejects(attempt(0),/valid search entry/);
  await assert.rejects(attempt(0,{languages:[]}),/valid search entry/);
  await assert.rejects(attempt(0,{languages:{}},site),/link or special file/);
  assert(!fs.existsSync(output));assert(!fs.existsSync(work));
  assert.equal(await attempt(0,{languages:{en:{page_count:1}}}),0);
  assert.equal(JSON.parse(fs.readFileSync(entry,'utf8')).languages.en.page_count,1);
  assert.equal(fs.readFileSync(path.join(output,'pagefind.js'),'utf8'),'script');
  assert(!fs.existsSync(work));
});

test('failed indexing and failed replacement both leave the previous search bundle intact',async t=>{
  const {site,output,entry}=searchFixture(t);
  fs.mkdirSync(output);fs.writeFileSync(entry,'{"languages":{"en":{}}}');
  const original=fs.readFileSync(entry,'utf8');
  let work;
  const deps={selection:()=>({glob:'*.html'}),prepare:async()=>{},executable:()=> 'pagefind',
    index:async(exe,args,{cwd})=>{
      work=cwd;
      const {output_path}=JSON.parse(fs.readFileSync(path.join(cwd,'pagefind.json'),'utf8'));
      assert.notEqual(output_path,output);
      fs.mkdirSync(output_path);fs.writeFileSync(path.join(output_path,'partial.js'),'partial');
      assert.equal(fs.readFileSync(entry,'utf8'),original);
      return 2;
    }};
  assert.equal(await indexSite(site,deps),2);
  assert(!fs.existsSync(work));assert.deepEqual(fs.readdirSync(output),['pagefind-entry.json']);
  const rename=fs.renameSync;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===output&&path.basename(from)==='output')throw new Error('failed replacement');
    rename(from,to);
  });
  await assert.rejects(indexSite(site,{selection:()=>({})}),/failed replacement/);
  assert.equal(fs.readFileSync(entry,'utf8'),original);
});

test('a failed rollback reports both failures and retains the recoverable directory',async t=>{
  const {site,output,entry}=searchFixture(t);
  fs.mkdirSync(output);fs.writeFileSync(entry,'{"languages":{"en":{}}}');
  const rename=fs.renameSync;
  let previous;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(from===output)previous=to;
    if(to===output)throw new Error(from===previous?'restore denied':'publish denied');
    rename(from,to);
  });
  await assert.rejects(indexSite(site,{selection:()=>({})}),error=>{
    assert.match(error.message,/publish denied/);
    assert.match(error.message,/restore denied/);
    assert.equal(path.basename(previous),'previous');
    assert.ok(error.message.includes(previous));
    return true;
  });
  assert.equal(fs.readFileSync(path.join(previous,'pagefind-entry.json'),'utf8'),'{"languages":{"en":{}}}');
});

test('empty indexing retains files that look like Pagefind output and writes arriving before replacement',async t=>{
  const {site,output,entry}=searchFixture(t);
  fs.mkdirSync(output);fs.writeFileSync(entry,'{"languages":{"en":{}}}');
  const names=['playground/index.html','fragment/custom.pf_fragment','index/custom.pf_index',
    'filter/custom.pf_filter','pagefind.custom.pf_meta','wasm.custom.pagefind','pagefind.js'];
  for(const name of names) {
    const file=path.join(output,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'site file');
  }
  fs.mkdirSync(path.join(output,'empty'));
  const rename=fs.renameSync;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(from===output)fs.writeFileSync(path.join(output,'late.txt'),'late write');
    rename(from,to);
  });
  assert.equal(await indexSite(site,{selection:()=>({})}),0);
  assert.deepEqual(JSON.parse(fs.readFileSync(entry,'utf8')),{languages:{}});
  for(const name of names)assert.equal(fs.readFileSync(path.join(output,name),'utf8'),'site file',name);
  assert.equal(fs.readFileSync(path.join(output,'late.txt'),'utf8'),'late write');
  assert.deepEqual(fs.readdirSync(path.join(output,'empty')),[]);
});

test('new files replace matching files and conflicts with a directory restore the previous tree',async t=>{
  const {site,output,entry}=searchFixture(t);
  fs.mkdirSync(output);fs.writeFileSync(entry,'{"languages":{}}');
  const target=path.join(output,'custom.txt');
  fs.writeFileSync(target,'old');
  const publish=()=>indexSite(site,{
    selection:()=>({glob:'*.html'}),prepare:async()=>{},executable:()=> 'pagefind',
    index:async(exe,args,{cwd})=>{
      const fresh=path.join(cwd,'output');
      fs.mkdirSync(fresh);fs.writeFileSync(path.join(fresh,'pagefind-entry.json'),'{"languages":{"en":{}}}');
      fs.writeFileSync(path.join(fresh,'custom.txt'),'new');
      return 0;
    }
  });
  assert.equal(await publish(),0);
  assert.equal(fs.readFileSync(target,'utf8'),'new');
  fs.unlinkSync(target);fs.mkdirSync(target);fs.writeFileSync(path.join(target,'keep.txt'),'keep');
  await assert.rejects(publish());
  assert.equal(fs.readFileSync(path.join(target,'keep.txt'),'utf8'),'keep');
});

test('reindexing refuses linked output paths',async t=>{
  const {site,output}=searchFixture(t);
  const other=path.join(site,'other');fs.mkdirSync(other);
  fs.symlinkSync(other,output,'junction');
  await assert.rejects(indexSite(site,{selection:()=>({})}),/regular Pagefind directory/);
  await assert.rejects(indexSite(site,{
    selection:()=>({glob:'*.html'}),prepare:()=>assert.fail('must reject before preparing Pagefind')
  }),/regular Pagefind directory/);
  fs.unlinkSync(output);
  fs.mkdirSync(output);
  fs.symlinkSync(other,path.join(output,'fragment'),'junction');
  await assert.rejects(indexSite(site,{selection:()=>({})}),/link or special file/);
  assert.deepEqual(fs.readdirSync(other),[]);
});

test('native reindexing updates the entry and keeps unused fragments and site files',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {site,output,entry}=searchFixture(t);
  for(const [name,lang] of [['one','en'],['two','en'],['three','zh']]) {
    fs.writeFileSync(path.join(site,name+'.html'),'<html lang="'+lang+'"><body>Article '+name+'</body></html>');
  }
  const rebuild=glob=>indexSite(site,{selection:()=>glob?{glob,root_selector:'body',max_fragments:0}:{}});
  assert.equal(await rebuild('*.html'),0);
  const lang=()=>JSON.parse(fs.readFileSync(entry,'utf8')).languages;
  assert.equal(lang().en.page_count,2);assert.equal(lang().zh.page_count,1);
  const extra=path.join(output,'fragment/keep.txt');fs.writeFileSync(extra,'site file');
  const initial=fs.readdirSync(output,{recursive:true}).filter(name=>/\.pf_(fragment|meta)$/.test(name));
  assert.ok(initial.length);
  assert.equal(await rebuild('one.html'),0);
  assert.equal(lang().en.page_count,1);assert(!lang().zh);
  for(const file of initial)assert.ok(fs.existsSync(path.join(output,file)),file);
  const beforeEmpty=fs.readdirSync(output,{recursive:true}).sort();
  assert.equal(await rebuild(null),0);
  assert.deepEqual(lang(),{});
  assert.equal(fs.readFileSync(extra,'utf8'),'site file');
  assert.deepEqual(fs.readdirSync(output,{recursive:true}).sort(),beforeEmpty);
});

test('native indexing preserves site files under Pagefind names and replaces matching output',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {site,output}=searchFixture(t);
  fs.writeFileSync(path.join(site,'article.html'),'<html lang="en"><body>Article</body></html>');
  const page=path.join(output,'playground/index.html'),fragment=path.join(output,'fragment/custom.pf_fragment');
  const script=path.join(output,'pagefind.js');
  for(const file of [page,fragment,script]) {
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,'site file');
  }
  assert.equal(await indexSite(site,{selection:()=>({glob:'*.html',root_selector:'body'})}),0);
  assert.equal(fs.readFileSync(page,'utf8'),'site file');
  assert.equal(fs.readFileSync(fragment,'utf8'),'site file');
  assert.notEqual(fs.readFileSync(script,'utf8'),'site file');
});
