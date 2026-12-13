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
      [['--destination','content'],'Build destination must not contain site source.']
    ]) {
      const result=spawnSync(process.execPath,[entry,...args],{encoding:'utf8'});
      assert.equal(result.status,1);
      assert.ok(result.stderr.includes(message),result.stderr);
      assert.ok(result.stderr.includes('shyc '+command+'/help'),result.stderr);
    }
  }
});

test('build passes search settings through pagefind.json and stops on failure',async t=>{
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
  const groups=[{source:'posts/',root:'/docs/',selector:'.page-content'}];
  deps.render=async args=>{calls.push(args);return 0;};
  for(const settings of [{},{max_fragments:0},{max_fragments:1000}]) {
    calls.length=0;
    fs.writeFileSync(file,JSON.stringify({base:options.baseURL,groups,...settings}));
    assert.equal(await build(options,deps),3);
    assert.equal(calls[0][calls[0].indexOf('--destination')+1],destination);
    const [exe,args,config,work]=calls[2];
    assert.equal(exe,'pagefind');assert.deepEqual(args,[]);
    assert.deepEqual(config,{site:destination,output_path:path.join(work,'output'),root_selector:'.page-content',glob:'posts/**/*.html',...settings});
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
  const site=fs.mkdtempSync(path.join(parent,'rebuild-'));
  t.after(()=>fs.rmSync(site,{recursive:true,force:true}));
  const output=path.join(site,'pagefind'),entry=path.join(output,'pagefind-entry.json');
  return {site,output,entry};
}

test('first indexing publishes only a validated bundle and can retry after interruption',async t=>{
  const {site,output,entry}=searchFixture(t);
  let work;
  const attempt=(status,manifest)=>indexSite(site,{
    selection:()=>({glob:'*.html'}),prepare:async()=>{},executable:()=> 'pagefind',
    index:async(exe,args,{cwd})=>{
      work=cwd;
      const {output_path:target}=JSON.parse(fs.readFileSync(path.join(cwd,'pagefind.json'),'utf8'));
      fs.mkdirSync(target);
      fs.writeFileSync(path.join(target,'pagefind.js'),'script');
      if(manifest)fs.writeFileSync(path.join(target,'pagefind-entry.json'),JSON.stringify(manifest));
      return status;
    }
  });
  assert.equal(await attempt(130),130);
  assert(!fs.existsSync(output));assert(!fs.existsSync(work));
  await assert.rejects(attempt(0),/valid search entry/);
  await assert.rejects(attempt(0,{languages:[]}),/valid search entry/);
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

test('native reindexing removes obsolete bundles and fragments while preserving site files',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {site,output,entry}=searchFixture(t);
  for(const [name,lang] of [['one','en'],['two','en'],['three','zh']]) {
    fs.writeFileSync(path.join(site,name+'.html'),'<html lang="'+lang+'"><body>Article '+name+'</body></html>');
  }
  const rebuild=glob=>indexSite(site,{selection:()=>glob?{glob,root_selector:'body',max_fragments:0}:{}});
  assert.equal(await rebuild('*.html'),0);
  const lang=()=>JSON.parse(fs.readFileSync(entry,'utf8')).languages;
  assert.equal(lang().en.page_count,2);assert.equal(lang().zh.page_count,1);
  const extra=path.join(output,'fragment/keep.txt');fs.writeFileSync(extra,'site file');
  assert.equal(await rebuild('one.html'),0);
  assert.equal(lang().en.page_count,1);assert(!lang().zh);
  assert.equal(fs.readdirSync(path.join(output,'fragment')).filter(name=>name.endsWith('.pf_fragment')).length,1);
  assert.equal(fs.readdirSync(output).filter(name=>name.endsWith('.pf_meta')).length,1);
  assert.equal(await rebuild(null),0);
  assert.deepEqual(lang(),{});
  assert.equal(fs.readFileSync(extra,'utf8'),'site file');
  assert.deepEqual(fs.readdirSync(output).sort(),['fragment','pagefind-entry.json']);
  assert.deepEqual(fs.readdirSync(path.join(output,'fragment')),['keep.txt']);
});

test('native reindexing replaces and removes the Pagefind playground while preserving site files',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const {site,output}=searchFixture(t);
  fs.writeFileSync(path.join(site,'article.html'),'<html lang="en"><body>Article</body></html>');
  const playground=path.join(output,'playground'),extra=path.join(playground,'custom.css');
  const previous=process.env.PAGEFIND_WRITE_PLAYGROUND;
  t.after(()=>{
    if(previous===undefined)delete process.env.PAGEFIND_WRITE_PLAYGROUND;
    else process.env.PAGEFIND_WRITE_PLAYGROUND=previous;
  });
  const rebuild=async enabled=>{
    process.env.PAGEFIND_WRITE_PLAYGROUND=String(enabled);
    assert.equal(await indexSite(site,{selection:()=>({glob:'*.html',root_selector:'body'})}),0);
  };
  const files=['index.html','pagefind-playground.css','pagefind-playground.js'];
  await rebuild(true);
  assert.deepEqual(fs.readdirSync(playground).sort(),files);
  fs.writeFileSync(extra,'site file');
  await rebuild(true);
  assert.deepEqual(fs.readdirSync(playground).sort(),['custom.css',...files]);
  await rebuild(false);
  assert.deepEqual(fs.readdirSync(playground),['custom.css']);
  assert.equal(fs.readFileSync(extra,'utf8'),'site file');
  fs.unlinkSync(extra);
  await rebuild(true);
  await rebuild(false);
  assert(!fs.existsSync(playground));
});
