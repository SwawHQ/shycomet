import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {copySite,scan} from '../inputs.mjs';
import {startPreview} from '../runtime.mjs';

// A running server consumes the manifest once. Changing the configured
// languages or the selection needs a new server and a new Pagefind index.
export async function checkSearch({seed,workspace,tools,parsers,report=()=>{}}){
  const source=path.join(workspace,'input');
  copySite(scan(seed),source);
  const file=k=>path.join(source,'content',k);
  const zh=file('search/_index.zh.md'),en=file('search/_index.md');
  const article=file('articles/product-info/shycomet/index.zh.md');
  const read=k=>fs.readFileSync(k,'utf8');
  const original=read(zh),english=read(en),body=read(article);
  const disable=text=>text.replace('layout: page-search','layout: page-search\nbuild: {render: never}');
  const session=path.join(workspace,'session');
  fs.mkdirSync(session);
  let last;
  const app=await startPreview({source,workspace:session,tools,parsers,auditInterval:0,
    onResult(row){if(row.action!=='same')last=row}});
  async function check(action,target,text){
    const before=app.active,rev=app.revision;
    if(target)fs.writeFileSync(target,text);
    const until=Date.now()+60000;
    while(!app.idle||app.revision<rev+(target?1:0)){
      if(Date.now()>until)throw Error('Timeout waiting for '+action);
      await delay(40);
    }
    if(action==='invalid'){
      assert.equal(app.status,500);
      assert.match(last.error,/params\.index\.source\.layout/);
      report({action,status:app.status});return;
    }
    assert.equal(app.status,200,last?.error);
    assert.equal(app.mode,'fast',last?.fallback);
    assert.equal(last.action,action);
    assert.equal(app.active===before,action==='body');
    const out=app.active.out;
    assert(!fs.existsSync(path.join(out,'site/search-index.json')),'Unexpected second search manifest');
    const entry=JSON.parse(read(path.join(out,'pagefind/pagefind-entry.json')));
    const counts=Object.fromEntries(Object.entries(entry.languages).map(([k,v])=>[k,v.page_count]));
    report({action,status:app.status,counts});
    return {counts,entry,out};
  }
  try{
    const start=await check('reset');
    const {en:enCount,zh:zhCount,ar:arCount}=start.counts;
    assert(enCount>0&&zhCount>0&&arCount>0);
    const changed=await check('body',article,body+'\n\nSessionIndexProbe\n');
    assert.match(read(path.join(changed.out,'zh/p/shycomet/index.html')),/SessionIndexProbe/);
    assert.deepEqual(changed.entry,start.entry);
    const narrow=original.replace(/source:\r?\n +layout: page-article-rss/,'source: ["p/shycomet/"]');
    assert.notEqual(narrow,original);
    const limited=await check('rebuild',zh,narrow);
    assert.deepEqual(limited.counts,{en:enCount,ar:arCount,zh:1});
    const withoutZh=await check('rebuild',zh,disable(original));
    assert.deepEqual(withoutZh.counts,{en:enCount,ar:arCount});
    assert(!fs.existsSync(path.join(withoutZh.out,'zh/search/index.html')));
    assert(fs.existsSync(path.join(withoutZh.out,'search/index.html')));
    const arOnly=await check('rebuild',en,disable(english));
    assert.deepEqual(arOnly.counts,{ar:arCount});
    await check('invalid',zh,original.replace('layout: page-article-rss','layout: []'));
    const restored=await check('reset',zh,original);
    assert.deepEqual(restored.counts,{zh:zhCount,ar:arCount});
    assert.notDeepEqual(restored.entry.languages.zh,start.entry.languages.zh);
    const all=await check('rebuild',en,english);
    assert.deepEqual(all.counts,start.counts);
  }finally{await app.close()}
}
