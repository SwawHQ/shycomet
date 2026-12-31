import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {seedBenchmark} from '../fixture.mjs';
import {openPreview} from '../preview.mjs';
import {copySite,scan,sessionAllocator} from '../workspace.mjs';

// Both servers use the same public origin and preview settings. Pagefind
// intentionally indexes only at startup and has its own restart coverage.
function outputs(root){
  const files=new Map();
  for(const file of fs.readdirSync(root,{recursive:true,withFileTypes:true})){
    if(!file.isFile())continue;
    const absolute=path.join(file.parentPath,file.name);
    const key=path.relative(root,absolute).split(path.sep).join('/');
    if(/\.(html|xml)$|(^|\/)llms\.txt$|(?:^|\/)column\.json$/.test(key)){
      let content=fs.readFileSync(absolute,'utf8');
      // The three powered-by pages print the process start time.
      if(key.endsWith('powered-by/index.html'))content=content.replace(
        /<time data-site-build-version title="(v\d{14})" datetime="[\d:T-]+Z">\1<\/time>/,
        '<time data-site-build-version></time>').replace(/data-site-page-version="v\d{14}"/,'data-site-page-version=""');
      files.set(key,createHash('sha256').update(content).digest('hex'));
    }
  }
  for(const pattern of [/\.html$/, /(?:^|\/)column\.json$/, /sitemap\.xml$/, /\/index\.xml$/, /llms\.txt$/]){
    assert([...files.keys()].some(key=>pattern.test(key)),'No outputs matching '+pattern);
  }
  return files;
}

export async function checkParity({seed,workspace,tools}){
  const source=path.join(workspace,'source');
  copySite(scan(seed),source);
  const {key,original,edits,section}=seedBenchmark(source,32);
  const map='content/vps-lab/featured/_index.md';
  const refs=fs.readFileSync(path.join(source,map),'utf8');
  // Keep prior edits in place until the reverse sequence undoes them.
  const body=edits.body,price=edits.price+body.slice(original.length);
  const date=price.replace('2026-11-01','2026-12-15').replace('2026-12-01','2026-12-15');
  // A single save changes the opening paragraph and moves the article
  // to the top of its physical and mapped columns. Undo both at once.
  const combined=edits.date.replace('\n## ','\nCombined edit.\n\n## ');
  assert.notEqual(combined,edits.date,'The combined edit must also change the article body');
  const steps=[['initial',key,original],
    ...['body+lastmod','lastmod','published','title'].flatMap(kind=>[
      [kind,key,edits[kind]],['undo '+kind,key,original]
    ]),
    ['refs',section.key,edits.refs],['undo refs',section.key,section.original],
    ['date',key,combined],['date',key,original],
    ['body',key,body],['price',key,price],['date',key,date],
    ['date',key,price],['refs',map,refs.replace('vm-31','vm-30')],
    ['date',key,date],['refs',map,refs],
    ['date',key,price],['price',key,body],['body',key,original]];
  await compareSteps({source,workspace,tools,steps});
}

async function compareSteps({source,workspace,tools,steps}){
  // Development bundles embed absolute paths. The same private directory
  // and origin are used for the live server and every cold comparison.
  const allocate=sessionAllocator(workspace);
  const snapshots=[];
  async function preview(check,origin){
    const session=allocate();
    let app;
    try{
      app=await openPreview({...tools,directory:session.directory,files:scan(source),origin});
      await app.searchReady;
      await check(app);
      return app.origin;
    }finally{await app?.close();await session.dispose()}
  }
  const origin=await preview(async app=>{
    for(const [action,key,content] of steps){
      if(action!=='initial')await app.update(key,content);
      snapshots.push(outputs(app.out));
    }
  });
  for(const [index,[action,key,content]] of steps.entries()){
    fs.writeFileSync(path.join(source,key),content);
    await preview(app=>{
      const live=snapshots[index],full=outputs(app.out);
      const diff=[...new Set([...live.keys(),...full.keys()])].filter(k=>live.get(k)!==full.get(k));
      assert.deepEqual(diff,[],`Step ${index} (${action}) differs from a fresh preview: ${diff.slice(0,8)}`);
    },origin);
  }
}

export async function checkShared({seed,workspace,tools}){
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
    ['refs',section,clear],['refs',section,current],['refs',zh,empty],['refs',zh,translated]];
  await compareSteps({source,workspace,tools,steps});
}
