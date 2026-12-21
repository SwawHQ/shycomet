import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {checkOrdering} from './ordering.mjs';
import {checkSearch} from './search.mjs';
import {checkSelections,checkSectionDates} from './selection.mjs';

// Use the invoking checkout's installed tools. The Module under test belongs
// to this file's checkout, which can be an unprovisioned Git worktree.
const tasks=path.resolve('.agents/shyc/tasks');
const parsers=await import(pathToFileURL(path.join(tasks,'_shared/parsers.mjs')));
const {toolExecutable}=await import(pathToFileURL(path.join(tasks,'_shared/tools/operations.mjs')));

async function run(t,customLlms,check=checkSelections){
  const base=path.join(os.tmpdir(),'swaw','shycomet','incremental');
  fs.mkdirSync(base,{recursive:true});
  const workspace=fs.mkdtempSync(path.join(base,'selection-'));
  t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}));
  const seed=path.resolve(import.meta.dirname,'../../../../../../..');
  const tools={
    entry:path.join(tasks,'dev/entry.mjs'),
    hugo:toolExecutable('hugo'),
    goBin:path.dirname(toolExecutable('go')),
    environment:{...process.env,HUGO_CACHEDIR:path.join(workspace,'cache')}
  };
  await check({seed,workspace,parsers,tools,customLlms});
}

test('RSS ordering, metadata edits and alternate links follow live changes and rollback',
  {timeout:180000},t=>run(t,false,checkOrdering));
test('one-item RSS follows cross-listing, live summaries and date rollback',
  {timeout:180000},t=>run(t,true));
test('RSS, sitemap and llms.txt follow price-based selection and rollback',
  {timeout:180000},t=>run(t,false));
test('a fixed mapping still observes a price-dependent eligibility rule',
  {timeout:180000},t=>run(t,false,options=>checkSelections({...options,fixedMap:true})));
test('section dates follow independent edits, language boundaries and rollback',
  {timeout:180000},t=>run(t,false,checkSectionDates));
test('a preview only reindexes after restarting and respects each search language',
  {timeout:180000},t=>run(t,false,checkSearch));
