import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {prepareHugo,hugoEnvironment} from '../../base/hugo/run.mjs';
import {execute} from '../../_shared/tools/process.mjs';
import {copySite,scan,inspectSite,sessionAllocator} from './workspace.mjs';
import {openPreview} from './preview.mjs';
import {seedBenchmark,verifyEdit} from './fixture.mjs';

const elapsed=start=>Math.round(performance.now()-start);
const indexPath='/pagefind/pagefind-entry.json';
function verifyIndex(text,fixture){
  assert(JSON.parse(text).languages.en?.page_count>=fixture.count,'Incomplete English search index');
}

async function measure(options,fixture){
  console.log('\ndev (ms)');
  const app=await openPreview(options);
  try{
    const get=async url=>{
      const response=await fetch(app.origin+url,{
        redirect:'error',signal:AbortSignal.any([options.signal,AbortSignal.timeout(12000)])});
      assert.equal(response.status,200,url);
      return response.text();
    };
    await verifyEdit(get,fixture,'body',true);
    console.log('article',elapsed(app.start));
    await app.searchReady;
    verifyIndex(await get(indexPath),fixture);
    console.log('search ',elapsed(app.start));
    console.log('edit                HTTP    Hugo    checks  rendered');
    for(const [kind,body] of Object.entries(fixture.edits)){
      const {key,original}=kind==='refs'?fixture.section:fixture;
      const name=kind==='date'?'date+lastmod':kind;
      for(const rollback of [false,true]){
        const stamp=performance.now();
        const stats=await app.update(key,rollback?original:body);
        await verifyEdit(get,fixture,kind,rollback);
        const label=rollback?'undo '+name:name;
        console.log(label.padEnd(17),String(elapsed(stamp)).padStart(6),String(stats.hugo).padStart(7),
          String(stats.checks).padStart(9),String(stats.rendered).padStart(9));
      }
    }
  }finally{await app.close()}
}

export async function benchmark(count){
  await prepareHugo();
  const root=fs.realpathSync.native(process.cwd());
  const files=scan(root);
  inspectSite(files);
  const parent=path.join(root,'temp_workspace');
  fs.mkdirSync(parent,{recursive:true});
  if(fs.realpathSync.native(parent)!==parent)throw new Error('Expected a local temp_workspace directory.');
  const session=sessionAllocator(parent)();
  const source=session.directory,workspace=path.dirname(source);
  const controller=new AbortController(),stop=()=>controller.abort();
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{
    const signal=controller.signal;
    copySite(files,source);
    const fixture=seedBenchmark(source,count);
    // Keep local output overrides and previously warmed Hugo caches out of the fixture.
    const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^HUGO_/i.test(name)));
    const environment=hugoEnvironment({...env,HUGO_CACHEDIR:path.join(workspace,'cache')});
    console.log('Reference site + '+count+' articles');
    const build=path.join(workspace,'build'),start=performance.now();
    const status=await execute(process.execPath,[path.resolve(import.meta.dirname,'../build/entry.mjs'),
      '--destination',build],{cwd:source,env:environment,signal});
    if(status!==0)throw new Error('dev/build failed');
    const duration=elapsed(start);
    verifyIndex(fs.readFileSync(path.join(build,indexPath),'utf8'),fixture);
    await verifyEdit(url=>fs.readFileSync(path.join(build,url,'index.html'),'utf8'),fixture,'body',true);
    console.log('dev/build '+duration+' ms');
    await measure({entry:path.resolve(import.meta.dirname,'../entry.mjs'),directory:path.join(workspace,'preview'),
      files:scan(source),environment,signal},fixture);
  }finally{
    process.off('SIGINT',stop);process.off('SIGTERM',stop);
    await session.dispose();
  }
}
