import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {seedBenchmark} from '../../../bench/fixture.mjs';
import {openBackend} from '../backend.mjs';
import {copySite,hash,scan} from '../inputs.mjs';
import {startPreview} from '../runtime.mjs';

// Both servers use the same public origin and preview settings. Pagefind
// intentionally indexes only at startup and has its own restart coverage.
function outputs(root){
  const files=new Map();
  for(const file of fs.readdirSync(root,{recursive:true,withFileTypes:true})){
    if(!file.isFile())continue;
    const absolute=path.join(file.parentPath,file.name);
    const key=path.relative(root,absolute).split(path.sep).join('/');
    if(/\.(html|xml)$|(^|\/)llms\.txt$|^columns\/.*\.json$/.test(key)){
      let content=fs.readFileSync(absolute,'utf8');
      // The three powered-by pages print the process start time.
      if(key.endsWith('powered-by/index.html'))content=content.replace(
        /<time data-site-build-version title="(v\d{14})" datetime="[\d:T-]+Z">\1<\/time>/,
        '<time data-site-build-version></time>').replace(/data-site-page-version="v\d{14}"/,'data-site-page-version=""');
      files.set(key,hash(content));
    }
  }
  for(const pattern of [/\.html$/, /^columns\/.*\.json$/, /sitemap\.xml$/, /\/index\.xml$/, /llms\.txt$/]){
    assert([...files.keys()].some(key=>pattern.test(key)),'No outputs matching '+pattern);
  }
  return files;
}

export async function checkParity({seed,workspace,parsers,tools}){
  const source=path.join(workspace,'source');
  copySite(scan(seed),source);
  const {key,original,edits}=seedBenchmark(source,32);
  const map='content/vps-lab/featured/_index.md';
  const refs=fs.readFileSync(path.join(source,map),'utf8');
  // Keep prior edits in place until the reverse sequence undoes them.
  const body=edits.body,price=edits.price+body.slice(original.length);
  const date=price.replace('2026-11-01','2026-12-15').replace('2026-12-01','2026-12-15');
  // A single save changes the opening paragraph and moves the article
  // to the top of its physical and mapped columns. Undo both at once.
  const combined=edits.date.replace('\n## ','\nCombined edit.\n\n## ');
  assert.notEqual(combined,edits.date,'The combined edit must also change the article body');
  const steps=[['initial',key,original],['date',key,combined],['date',key,original],
    ['body',key,body],['price',key,price],['date',key,date],
    ['date',key,price],['rebuild',map,refs.replace('vm-31','vm-30')],
    ['date',key,date],['rebuild',map,refs],
    // The restored map starts a generation at the later date. Dropping
    // below its initial maximum must let Hugo find the next winner.
    ['rebuild',key,price],['price',key,body],['body',key,original]];
  await compareSteps({source,workspace,parsers,tools,steps});
}

async function compareSteps({source,workspace,parsers,tools,steps}){
  let last;
  const session=path.join(workspace,'session');
  fs.mkdirSync(session);
  const app=await startPreview({source,workspace:session,tools,parsers,auditInterval:0,
    onResult(row){if(row.action!=='same')last=row}});
  const snapshots=[];
  let directory;
  const origin=app.origin;
  try{
    for(const [action,file,text] of steps){
      const before=app.active,rev=app.revision;
      if(action!=='initial')fs.writeFileSync(path.join(source,file),text);
      const deadline=Date.now()+60000;
      while(!app.idle||(action!=='initial'&&app.revision===rev)){
        if(Date.now()>deadline)throw Error('Timeout: '+action);
        await delay(30);
      }
      assert.equal(app.status,200,last?.error);
      assert.equal(app.mode,'fast',last?.fallback);
      if(action!=='initial'){
        assert.equal(last.action,action);
        assert.equal(app.active!==before,action==='rebuild',action);
      }
      await app.active.searchReady;
      directory??=app.active.dir;
      assert.equal(app.active.dir,directory);
      snapshots.push(outputs(app.active.out));
    }
  }finally{await app.close()}

  assert.deepEqual(snapshots.at(-1),snapshots[0],'Rollback did not restore the original outputs');
  // Development bundles embed absolute paths. Reuse the exact directory
  // after shutdown, with fresh inputs and an empty output for every step.
  assert.equal(path.dirname(path.dirname(directory)),fs.realpathSync.native(session));
  fs.mkdirSync(path.dirname(directory));
  for(const [index,[action,file,text]] of steps.entries()){
    fs.writeFileSync(path.join(source,file),text);
    const cold=await openBackend({...tools,files:scan(source),fast:false,origin,directory});
    try{
      await cold.searchReady;
      const fast=snapshots[index],full=outputs(cold.out);
      const diff=[...new Set([...fast.keys(),...full.keys()])].filter(k=>fast.get(k)!==full.get(k));
      assert.deepEqual(diff,[],`Step ${index} (${action}) differs from a fresh preview: ${diff.slice(0,8)}`);
    }finally{await cold.close()}
    assert.equal(fs.realpathSync.native(directory),directory);
    fs.rmSync(directory,{recursive:true,maxRetries:3});
  }
}

export async function checkShared({seed,workspace,parsers,tools}){
  const source=path.join(workspace,'source');
  copySite(scan(seed),source);
  const branch='content/products/shared/',page=branch+'one.md',section=branch+'_index.md';
  const write=(name,body)=>{fs.mkdirSync(path.dirname(path.join(source,name)),{recursive:true});fs.writeFileSync(path.join(source,name),body)};
  const current='---\ntitle: Shared\ndescription: Shared products\nsites: {matrix: {languages: "**"}}\nparams:\n  slots: [breadcrumb, meta]\n  refs: ["/articles/product-info/shycomet"]\n---\n';
  const article=year=>'---\ntitle: One\nurl: p/shared-one/\ndescription: Shared article\ndate: '+year+'-03-10\nlastmod: '+year+'-03-10\nparams: {offer: {amount: 2, currency: "$"}}\n---\n\nOne\n';
  write(section,current);
  write(page,article(2023));
  write(branch+'one.zh.md',article(2022));
  write(branch+'one.ar.md',article(2021));
  const simple='content/products/ordinary-shared/';
  write(simple+'_index.md',current.replace('[breadcrumb, meta]','[breadcrumb]').replace('title: Shared','title: Simple'));
  const other=year=>article(year).replace('p/shared-one/','p/simple-one/');
  write(simple+'one.md',other(2020));
  write(simple+'one.zh.md',other(2019));
  write(simple+'one.ar.md',other(2018));
  const zh='content/products/themes/_index.zh.md',translated=fs.readFileSync(path.join(source,zh),'utf8');
  const empty=translated.replace(/---\s*$/,'params: {refs: []}\n---\n');
  const clear=current.replace('["/articles/product-info/shycomet"]','[]');
  const steps=[['initial',page,article(2023)],['date',page,article(2025)],['date',page,article(2023)],
    ['date',simple+'one.zh.md',other(2025)],['date',simple+'one.zh.md',other(2019)],
    ['rebuild',section,clear],['rebuild',section,current],['rebuild',zh,empty],['rebuild',zh,translated]];
  await compareSteps({source,workspace,parsers,tools,steps});
}
