import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {aborted} from 'node:util';
import {prepareHugo,hugoEnvironment} from '../../base/hugo/run.mjs';
import {execute} from '../../_shared/tools/process.mjs';
import {toolExecutable} from '../../_shared/tools/operations.mjs';
import * as parsers from '../../_shared/parsers.mjs';
import {copySite,scan} from '../_shared/incremental/inputs.mjs';
import {inspectSite} from '../_shared/incremental/policy.mjs';
import {sessionAllocator,startPreview} from '../_shared/incremental/runtime.mjs';
import {openBackend,reservePort,updateComplete,updateMetrics} from '../_shared/incremental/backend.mjs';
import {seedBenchmark,verifyEdit} from './fixture.mjs';

const elapsed=start=>Math.round(performance.now()-start);
const sum=values=>values.length?values.reduce((a,b)=>a+b,0):'-';
const indexPath='/pagefind/pagefind-entry.json';
function verifyIndex(text,fixture){
  assert(JSON.parse(text).languages.en?.page_count>=fixture.count,'Incomplete English search index');
}

async function until(ready,signal,timeout=210000){
  const deadline=performance.now()+timeout;
  while(!ready()){
    if(performance.now()>deadline)throw new Error('Timed out waiting for preview');
    await delay(15,undefined,{signal});
  }
}

async function measure({source,workspace,tools,signal},fixture,fast){
  const name=fast?'dev/fast':'dev';
  console.log('\n'+name+' (ms)');
  let app,last,log='',start=performance.now();
  try{
    if(fast){
      app=await startPreview({source,workspace,tools,parsers,
        onResult(row){if(row.action!=='same')last=row}});
      await until(()=>app.status!==503,signal,600000);
      assert.equal(app.status,200,last?.error);
    }else{
      // Plain dev watches the fixture directly. Exclude the private copy
      // prepared by openBackend from the server launch time.
      const port=await reservePort();
      app=await openBackend({...tools,signal,files:scan(source),directory:path.join(workspace,'regular'),
        origin:'http://127.0.0.1:'+port,port,fast:false,onOutput:s=>{log=(log+s).slice(-262144)}});
      start=performance.now()-app.start.web;
    }
    const server=fast?app.active:app;
    const get=async url=>{
      const response=await fetch((fast?app.origin:app.backend)+url,{
        redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
      assert.equal(response.status,200,url);
      return response.text();
    };
    await verifyEdit(get,fixture,'body',true);
    console.log('article',elapsed(start));
    await Promise.race([server.searchReady,aborted(signal,server)]);
    signal.throwIfAborted();
    if(fast)await until(()=>app.idle,signal);
    verifyIndex(await get(indexPath),fixture);
    console.log('search ',elapsed(start));
    if(fast)assert.equal(app.mode,'fast',last?.fallback||last?.reason);
    console.log('edit          HTTP    Hugo    checks');
    for(const [kind,body] of Object.entries(fixture.edits)){
      for(const rollback of [false,true]){
        const revision=app.revision;
        log='';
        const stamp=performance.now();
        fs.writeFileSync(path.join(fast?source:app.dir,fixture.key),rollback?fixture.original:body);
        if(fast){
          await until(()=>app.idle&&app.revision>revision,signal);
          assert.equal(app.status,200,last?.error);
          assert.equal(last.action,kind,'Expected an incremental '+kind+' update');
          assert(app.active===server,'Unexpected preview restart');
        }else{
          await until(()=>{app.check();return updateComplete(log,fixture.key)},signal);
        }
        await verifyEdit(get,fixture,kind,rollback);
        const total=elapsed(stamp);
        const {hugo,checks}=fast?last:updateMetrics(log);
        const label=rollback?'undo '+kind:kind;
        console.log(label.padEnd(11),String(total).padStart(6),String(sum(hugo)).padStart(7),
          String(sum(checks.map(row=>row[1]))).padStart(9));
      }
    }
  }finally{await app?.close()}
}

export async function benchmark(count,compare){
  await prepareHugo();
  const root=fs.realpathSync.native(process.cwd());
  const files=scan(root);
  inspectSite(files,parsers);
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
    const tools={entry:path.resolve(import.meta.dirname,'../entry.mjs'),
      hugo:toolExecutable('hugo'),goBin:path.dirname(toolExecutable('go')),environment};
    console.log('Reference site + '+count+' articles');
    const build=path.join(workspace,'build'),start=performance.now();
    const status=await execute(process.execPath,[path.resolve(import.meta.dirname,'../build/entry.mjs'),
      '--destination',build],{cwd:source,env:environment,signal});
    if(status!==0)throw new Error('dev/build failed');
    const duration=elapsed(start);
    verifyIndex(fs.readFileSync(path.join(build,indexPath),'utf8'),fixture);
    await verifyEdit(url=>fs.readFileSync(path.join(build,url,'index.html'),'utf8'),fixture,'body',true);
    console.log('dev/build '+duration+' ms');
    const preview=path.join(source,'temp_workspace');
    fs.mkdirSync(preview);
    const options={source,workspace:preview,tools,signal};
    await measure(options,fixture,true);
    if(compare)await measure(options,fixture,false);
  }finally{
    process.off('SIGINT',stop);process.off('SIGTERM',stop);
    await session.dispose();
  }
}
