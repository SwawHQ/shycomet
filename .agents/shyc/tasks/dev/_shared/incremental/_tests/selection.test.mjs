import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openBackend} from '../backend.mjs';
import {scan} from '../inputs.mjs';
import {checkOrdering} from './ordering.mjs';
import {checkParity,checkShared} from './parity.mjs';
import {checkSearch} from './search.mjs';
import {checkSelections,checkSectionDates} from './selection.mjs';

// Use the invoking checkout's installed tools. The Module under test belongs
// to this file's checkout, which can be an unprovisioned Git worktree.
const tasks=path.resolve('.agents/shyc/tasks');
const parsers=await import(pathToFileURL(path.join(tasks,'_shared/parsers.mjs')));
const {toolExecutable}=await import(pathToFileURL(path.join(tasks,'_shared/tools/operations.mjs')));

async function run(customLlms,check=checkSelections){
  const seed=path.resolve(import.meta.dirname,'../../../../../../..');
  const hugo=toolExecutable('hugo'),goBin=path.dirname(toolExecutable('go'));
  const base=path.join(os.tmpdir(),'swaw','shycomet','incremental');
  fs.mkdirSync(base,{recursive:true});
  const workspace=fs.mkdtempSync(path.join(base,'selection-'));
  const tools={
    entry:path.join(tasks,'dev/entry.mjs'),hugo,goBin,
    environment:{...process.env,HUGO_CACHEDIR:path.join(workspace,'cache')}
  };
  // Test timeouts can trigger t.after before the server has stopped writing.
  try{await check({seed,workspace,parsers,tools,customLlms})}
  finally{fs.rmSync(workspace,{recursive:true,force:true,maxRetries:3})}
}

test('fast and fallback servers keep Hugo and Pagefind writes inside the copy',{timeout:180000},()=>
  run(false,async({seed,workspace,tools})=>{
    const outside=path.join(workspace,'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside,'index.html'),'keep');
    const environment={...tools.environment,HUGO_PUBLISHDIR:outside,HUGO_RESOURCEDIR:outside};
    const files=scan(seed);
    for(const fast of [true,false]){
      const directory=path.join(workspace,fast?'fast':'fallback');
      const server=await openBackend({...tools,directory,files,fast,environment,origin:'http://127.0.0.1:48881'});
      try{
        await server.searchReady;
        assert(fs.existsSync(path.join(server.out,'index.html')));
        assert(fs.existsSync(path.join(server.out,'pagefind/pagefind-entry.json')));
      }finally{await server.close()}
      assert.deepEqual(fs.readdirSync(outside),['index.html']);
      assert.equal(fs.readFileSync(path.join(outside,'index.html'),'utf8'),'keep');
    }
  }));

test('cancelling discovery stops Hugo before launching the server',{timeout:60000},()=>
  run(false,async({seed,workspace,tools})=>{
    const stop=new AbortController();
    const directory=path.join(workspace,'cancel');
    const pending=openBackend({...tools,directory,files:scan(seed),fast:true,
      origin:'http://127.0.0.1:48881',signal:stop.signal});
    assert(fs.readdirSync(directory).some(name=>name.startsWith('.preview-snapshot-')));
    stop.abort();
    await assert.rejects(pending,{name:'AbortError'});
    assert(!fs.existsSync(path.join(directory,'assets/shycomet-preview.json')));
  }));

test('incremental outputs match fresh renders after successive edits and rollback',
  {timeout:600000},()=>run(false,checkParity));
test('RSS ordering, metadata edits and alternate links follow live changes and rollback',
  {timeout:180000},()=>run(false,checkOrdering));
test('one-item RSS follows cross-listing, live summaries and date rollback',
  {timeout:180000},()=>run(true));
test('RSS, sitemap and llms.txt follow price-based selection and rollback',
  {timeout:180000},()=>run(false));
test('a fixed mapping still observes a price-dependent eligibility rule',
  {timeout:180000},()=>run(false,options=>checkSelections({...options,fixedMap:true})));
test('section dates follow independent edits, language boundaries and rollback',
  {timeout:180000},()=>run(false,checkSectionDates));
// Eight sequential checks, each with its own 60 s deadline, including cold restarts.
test('a preview only reindexes after restarting and respects each search language',
  {timeout:8*60000},()=>run(false,checkSearch));

test('shared sections retain independent language dates, refs and explicit opt-outs',
  {timeout:300000},()=>run(false,checkShared));
