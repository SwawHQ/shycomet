import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {hugoEnvironment} from '../../../base/hugo/run.mjs';
import {openPreview} from '../preview.mjs';
import {scan} from '../workspace.mjs';
import {checkOrdering} from './ordering.mjs';
import {checkParity,checkShared} from './parity.mjs';
import {checkSelections,checkSectionDates} from './selection.mjs';

async function run(check){
  const seed=path.resolve(import.meta.dirname,'../../../../../..');
  const base=path.join(os.tmpdir(),'swaw','shycomet','bench');
  fs.mkdirSync(base,{recursive:true});
  const workspace=fs.realpathSync.native(fs.mkdtempSync(path.join(base,'preview-')));
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^HUGO_/i.test(key)));
  const tools={entry:path.resolve(import.meta.dirname,'../../entry.mjs'),
    environment:hugoEnvironment({...env,HUGO_CACHEDIR:path.join(workspace,'cache')})};
  try{await check({seed,workspace,tools})}
  finally{fs.rmSync(workspace,{recursive:true,force:true,maxRetries:3})}
}

test('preview keeps Hugo and Pagefind writes inside the copy',{timeout:180000},()=>
  run(async({seed,workspace,tools})=>{
    const outside=path.join(workspace,'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside,'index.html'),'keep');
    const environment={...tools.environment,HUGO_PUBLISHDIR:outside,HUGO_RESOURCEDIR:outside};
    const server=await openPreview({...tools,directory:path.join(workspace,'site'),files:scan(seed),environment});
    try{
      await server.searchReady;
      assert(fs.existsSync(path.join(server.out,'index.html')));
      assert(fs.existsSync(path.join(server.out,'pagefind/pagefind-entry.json')));
    }finally{await server.close()}
    assert.deepEqual(fs.readdirSync(outside),['index.html']);
    assert.equal(fs.readFileSync(path.join(outside,'index.html'),'utf8'),'keep');
  }));

test('RSS ordering, metadata edits and alternate links follow live changes and rollback',
  {timeout:180000},()=>run(checkOrdering));
test('one-item RSS follows cross-listing, live summaries and date rollback',
  {timeout:180000},()=>run(checkSelections));
test('RSS, sitemap and llms.txt follow price-based selection and rollback',
  {timeout:180000},()=>run(options=>checkSelections({...options,customLlms:false})));
test('section dates follow independent edits, language boundaries and rollback',
  {timeout:180000},()=>run(checkSectionDates));
test('incremental outputs match fresh renders after successive edits and rollback',
  {timeout:600000},()=>run(checkParity));
test('shared sections retain independent language dates, refs and explicit opt-outs',
  {timeout:300000},()=>run(checkShared));

test('Pagefind keeps the startup index through edits and respects languages on restart',
  {timeout:180000},()=>run(async({seed,workspace,tools})=>{
    const files=scan(seed);
    const article='content/articles/product-info/shycomet/index.zh.md';
    const body=files.get(article).bytes.toString()+'\n\nSessionIndexProbe\n';
    const read=(app,name)=>fs.readFileSync(path.join(app.out,name),'utf8');
    const index=app=>JSON.parse(read(app,'pagefind/pagefind-entry.json')).languages;
    const first=await openPreview({...tools,directory:path.join(workspace,'initial'),files});
    let initial;
    try{
      await first.searchReady;
      initial=index(first);
      assert(initial.en&&initial.zh&&initial.ar);
      await first.update(article,body);
      assert.match(read(first,'zh/p/shycomet/index.html'),/SessionIndexProbe/);
      assert.deepEqual(index(first),initial);
    }finally{await first.close()}
    files.set(article,{bytes:Buffer.from(body)});
    const english=files.get('content/search/_index.md');
    english.bytes=Buffer.from(english.bytes.toString().replace('layout: page-search','layout: page-search\nbuild: {render: never}'));
    const second=await openPreview({...tools,directory:path.join(workspace,'restart'),files});
    try{
      await second.searchReady;
      const updated=index(second);
      assert.deepEqual(Object.keys(updated).sort(),['ar','zh']);
      assert.equal(updated.ar.page_count,initial.ar.page_count);
      assert.notDeepEqual(updated.zh,initial.zh);
    }finally{await second.close()}
  }));
