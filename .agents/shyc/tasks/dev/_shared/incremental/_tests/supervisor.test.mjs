import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {copySite,hash,indexFolders,readOne,scan,singleArticle} from '../inputs.mjs';
import {classify,inspectSite} from '../policy.mjs';
import {listen} from '../relay.mjs';
import {sessionAllocator,startPreview} from '../runtime.mjs';
import {updateComplete} from '../backend.mjs';
import {createDateTree,projectDates} from '../dates.mjs';
import {supervise} from '../supervisor.mjs';

const item=s=>({bytes:Buffer.from(s),digest:hash(s)});
const key='content/day/elm/index.md';
const text='---\ntitle: Elm\nparams:\n  offer:\n    amount: 12.20\n---\nNotes\n';
const name='github.com/SwawHQ/shycomet/module';

// Isolate switching and byte-level comparisons from the CLI parser.
const parsers={
  splitFrontMatter:s=>({format:'yaml',body:s.split('\n---\n')[1]}),
  parseFrontMatter:s=>({url:'p/elm/',date:'2025',lastmod:'2025',params:{offer:{amount:Number(s.match(/amount: (\S+)/)?.[1])}}}),
  parseToml:()=>({
    module:{imports:[{path:name}]},baseURL:'https://notes.example/',defaultContentLanguage:'en',
    languages:{en:{title:'Notes'}},defaultContentLanguageInSubdir:false,
    frontmatter:{lastmod:['lastmod','date']},taxonomies:{},cascade:[{build:{publishResources:false}}],
    outputs:{page:['HTML'],section:['HTML','RSS'],home:['HTML','RSS','LLMS']},
    outputFormats:{LLMS:{mediaType:'text/plain',baseName:'llms',isPlainText:true,notAlternative:true}},
    build:{noJSConfigInAssets:true},minify:{disableJS:true},services:{rss:{limit:20}},
    markup:{highlight:{noClasses:false},goldmark:{renderer:{unsafe:false}}}
  })
};
function fixture(t) {
  const base=path.join(os.tmpdir(),'swaw','shycomet','incremental');
  fs.mkdirSync(base,{recursive:true});
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(base,'watch-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const files=new Map([
    ['hugo.toml',item('')],['hugo.work',item('go 1.18\nuse .\nreplace '+name+' => ./module')],
    ['module/go.mod',item('module '+name+'\ngo 1.18')],['module/layouts/page.html',item('Layout\n')],
    ['go.mod',item('module example.org/notes\ngo 1.18\nrequire '+name+' v0.3.0')],
    [key,item(text)],['content/day/elm/image.jpg',item('image')]
  ]);
  const source=path.join(root,'source');
  copySite(files,source);
  return {source,root,files};
}

test('body and numeric offer edits stay separate and structural edits rebuild',()=>{
  const change=s=>classify(item(text),item(s),parsers);
  assert.equal(change(text),'same');
  assert.equal(change(text+'more'),'body');
  assert.equal(change(text.replace('12.20','0')),'price');
  for(const variant of [
    text.replace('12.20','2.34')+'more',text.replace('12.20','2.345'),
    text.replace('Elm','Oak'),text+'{{< item >}}',text+'<!--more-->'
  ])assert.equal(change(variant),'rebuild');
  // A fixed-metadata preview observes these changes through a new generation.
  for(const field of ['description: Notes','lastmod: 2025-01-01','url: p/oak/',
    'robots: noindex','sitemap: {disable: true}','build: {render: never}']){
    assert.equal(change(text.replace('title:',field+'\ntitle:')),'rebuild',field);
  }
  assert.equal(classify(item(text),undefined,parsers),'rebuild');
});

test('module edits, custom templates, assets and presentation settings do not gate preview',t=>{
  const {files}=fixture(t);
  files.set('content/flowers/index.md',item(text));
  files.set('module/layouts/page.html',item('Edited layout'));
  files.set('module/hugo.toml',item('[params]'));
  files.set('module/assets/js/site.js',item('custom script'));
  files.set('layouts/page.html',item('Custom'));
  files.set('layouts/_shortcodes/another.html',item('Hello'));
  files.set('assets/js/site.js',item('Site-level code'));
  files.set('data/options.json',item('{}'));
  files.set('static/image.jpg',item('image'));
  files.set('go.mod',item('module example.org/custom\n\ngo 1.23\n'));
  files.set('module/go.mod',item('module example.org/module\ngo 1.23\n'));
  files.set('hugo.work',item('go 1.23\nuse (\n .\n)\nreplace example.org/module => ./module'));
  const settings={...parsers.parseToml(),markup:{},minify:false,params:{hello:true},title:'Another website'};
  const result=inspectSite(files,{parseToml:()=>settings});
  assert.equal(result.mode,'fast');
});

test('isolation rejects external paths regardless of Go version or TOML capitalization',t=>{
  const {files}=fixture(t);
  const inspect=extra=>inspectSite(files,{parseToml:()=>({...parsers.parseToml(),...extra})});
  for(const extra of [{publishDir:'../other'},{Module:{Mounts:[{source:'../x'}]}},
    {languages:{en:{baseURL:'https://other/'}}},{module:{imports:[{path:'../other'}]}}]){
    assert.throws(()=>inspect(extra),/Use shyc dev/);
  }
  assert.equal(inspect({languages:{en:{timeZone:'Asia/Tokyo'}}}).localDates,false);
  assert.equal(inspect({frontmatter:{lastmod:['date']}}).localDates,false);
  assert.equal(inspect({frontmatter:{date:[':fileModTime']}}).mode,'stock');
  for(const s of ['go 1.23\nuse ../other','use (\n../other\n)','replace example.org/site => ../other']){
    files.set('hugo.work',item(s));assert.throws(()=>inspect(),/external Go/);
  }
});

test('atomic save admits a vanished sibling but verifies every other leaf',t=>{
  const {source,files}=fixture(t);
  const match=keys=>singleArticle({src:source,keys,inputs:files,index:indexFolders(files),
    pages:{[key]:{}},readFile:k=>readOne(source,k)});
  const folder=path.posix.dirname(key);
  const result=match([key,folder,key+'.tmp']);
  assert.equal(result.key,key);
  assert(!match([key,'content/other.md']));
  assert(!match([key,'']));
  fs.writeFileSync(path.join(source,folder,'image.jpg'),'changed');
  assert(!result.valid());
  assert(!match([key,folder]));
  assert.throws(()=>readOne(source,'../foreign'));
  assert.throws(()=>copySite(files,source));
  fs.mkdirSync(path.join(source,'config'));
  assert.throws(()=>scan(source),/shyc dev/);
});

test('cleanup only removes its own generation',async t=>{
  const {source,root}=fixture(t);
  await assert.rejects(startPreview({source,workspace:source}),/separate/);
  const first=sessionAllocator(root),second=sessionAllocator(root);
  const keep=first(),drop=second();
  assert.throws(second,{code:'EEXIST'});
  fs.mkdirSync(keep.directory);
  fs.mkdirSync(drop.directory);
  await drop.dispose();await drop.dispose();
  assert(!fs.existsSync(drop.directory));
  const next=second();
  assert.equal(next.directory,drop.directory);
  fs.mkdirSync(next.directory);
  await drop.dispose();
  assert(fs.existsSync(next.directory));
  await next.dispose();
  const occupied=path.dirname(next.directory);
  fs.mkdirSync(occupied);
  fs.writeFileSync(path.join(occupied,'owner.txt'),'other');
  assert.throws(second,{code:'EEXIST'});
  assert.equal(fs.readFileSync(path.join(occupied,'owner.txt'),'utf8'),'other');
  assert(fs.existsSync(keep.directory));
  assert(fs.existsSync(path.join(source,key)));
  await keep.dispose();
});

test('an in-flight reply cannot cross an edit boundary',async t=>{
  let finish;
  const upstream=http.createServer((req,res)=>{finish=()=>res.end('old')});
  upstream.listen(0,'127.0.0.1');
  await once(upstream,'listening');
  const state={status:200,revision:1,active:{check(){},backend:'http://127.0.0.1:'+upstream.address().port}};
  const relay=await listen(()=>state);
  t.after(()=>{relay.close();upstream.close();upstream.closeAllConnections()});
  const outside=http.get(relay.origin,{headers:{Host:'elsewhere.invalid'}});
  const [denied]=await once(outside,'response');
  denied.resume();
  assert.equal(denied.statusCode,400);
  const arrived=once(upstream,'request');
  const response=fetch(relay.origin);
  await arrived;state.revision++;finish();
  const stale=await response;
  assert.equal(stale.status,503);
  assert.equal(stale.headers.get('cache-control'),'no-store');
  assert(!(await stale.text()).includes('old'));
  state.status=500;
  assert.equal((await fetch(relay.origin)).status,500);
});

test('audit finds missed writes and simultaneous close settles a pending scan', {timeout:6000},async t=>{
  const {source}=fixture(t);
  const results=[],starts=[];
  const app=await supervise({source,parsers,debounce:5,auditInterval:0,
    watch:()=>({on(){},close(){}}),onResult:row=>results.push(row),
    async launch({fast}){
      starts.push(fast);
      if(starts.length===1)throw Error('snapshot failed');
      return {snap:fast?{pages:{}}:undefined,check(){},close(){}};
    }
  });
  try{
    while(!app.idle)await delay(10);
    assert.equal(app.mode,'stock');
    fs.writeFileSync(path.join(source,key),text+'missed');
    await app.audit();
    while(!app.idle)await delay(10);
    assert.deepEqual(starts,[true,false,true]);
    assert.equal(results.at(-1).action,'rebuild');
    assert.equal(app.mode,'fast');
    await Promise.all([app.audit(),app.close(),app.close()]);
  }finally{await app.close()}
});

test('the first save after backend exit restarts from source without waiting for an audit',{timeout:6000},async t=>{
  const {source}=fixture(t);
  let notify,dead=false,closed=0;
  const starts=[],results=[];
  const app=await supervise({source,parsers,debounce:5,auditInterval:0,
    watch(dir,options,cb){
      if(dir===path.join(source,'content'))notify=()=>cb('change',key.slice('content/'.length));
      return {on(){},close(){}};
    },
    onResult:row=>results.push(row),
    async launch({files}){
      starts.push(files.get(key).bytes.toString());
      dead=false;
      return {snap:{pages:{[key]:{href:'/p/elm/'}}},close(){closed++},
        check(){if(dead)throw Error('server stopped')},
        update(){throw Error('invalid edit')}};
    }
  });
  try{
    while(!app.idle)await delay(5);
    dead=true;
    fs.writeFileSync(path.join(source,key),text+'saved');notify();
    while(!app.idle)await delay(5);
    assert.equal(app.status,200);
    assert.equal(results.at(-1).action,'reset');
    assert.equal(closed,1);
    assert.deepEqual(starts,[text,text+'saved']);
    fs.writeFileSync(path.join(source,key),text+'broken');notify();
    while(!app.idle)await delay(5);
    assert.equal(app.status,500);
    assert.equal(results.at(-1).error,'invalid edit');
    assert.equal(starts.length,2);
  }finally{await app.close()}
});

test('only a complete Hugo rebuild with the requested source marks an edit ready',()=>{
  const start='Change detected, rebuilding site (#1).\r\n';
  const target='Source changed /day/elm/index.md\r\n',other='Source changed /day/elm/index.md.bak\r\n';
  const end='Total in 73 ms\r\n';
  assert(!updateComplete(target+end,key));
  assert(!updateComplete(start+other+end,key));
  assert(!updateComplete(start+target+end.trimEnd(),key));
  assert(!updateComplete(start+target+start+other+end,key));
  assert(updateComplete(start+target+other+end,key));
  const complete=start+other+end+start+target+end;
  assert(updateComplete(complete,key));
  assert(!updateComplete(complete+start,key));
  assert(updateComplete(complete+start+other+end,key));
});

test('audit detects a missed repair without continually retrying failed inputs',{timeout:8000},async t=>{
  const {source}=fixture(t);
  let launches=0;
  const app=await supervise({source,parsers,debounce:5,auditInterval:0,
    watch:()=>({on(){},close(){}}),
    async launch({files}){
      launches++;
      if(files.get(key).bytes.toString().endsWith('broken'))throw Error('invalid page');
      return {snap:{pages:{}},check(){},close(){}};
    }
  });
  async function wait(){while(!app.idle)await delay(10)}
  try{
    await wait();
    fs.writeFileSync(path.join(source,key),text+'broken');
    app.rescan();await wait();
    assert.equal(app.status,500);
    const failed=launches;
    await app.audit();await wait();
    assert.equal(launches,failed);
    fs.writeFileSync(path.join(source,key),text);
    await app.audit();await wait();
    assert.equal(app.status,200);
    assert.equal(launches,failed+1);
  }finally{await app.close()}
});

test('stock preview preserves file dates and detects timestamp-only changes',{timeout:8000},async t=>{
  const {source,root}=fixture(t);
  const seen=[];
  const dated={...parsers,parseToml:()=>({frontmatter:{lastmod:[':fileModTime']}})};
  const file=path.join(source,key);
  const date=Date.UTC(2019,10,20);
  fs.utimesSync(file,new Date(date),new Date(date));
  const app=await supervise({source,parsers:dated,debounce:5,auditInterval:0,
    watch:()=>({on(){},close(){}}),
    async launch({files,fast}){
      assert(!fast);
      const dir=path.join(root,'copy-'+seen.length);
      copySite(files,dir);
      seen.push(fs.statSync(path.join(dir,key)).mtimeMs);
      return {check(){},close(){}};
    }
  });
  async function wait(){while(!app.idle)await delay(10)}
  try{
    await wait();
    fs.utimesSync(file,new Date(date),new Date(date+60000));
    await app.audit();await wait();
    assert.deepEqual(seen,[date,date+60000]);
  }finally{await app.close()}
});

test('only search waits for the current bundle and the selection manifest stays private',{timeout:6000},async t=>{
  const hits=[];
  const upstream=http.createServer((req,res)=>{hits.push(req.url);res.end('ready')});
  upstream.listen(0,'127.0.0.1');
  await once(upstream,'listening');
  const state={status:200,revision:0,active:{check(){},backend:'http://127.0.0.1:'+upstream.address().port}};
  const relay=await listen(()=>state);
  t.after(()=>{relay.close();upstream.close();upstream.closeAllConnections()});
  for(const stale of [false,true]){
    hits.length=0;
    const search=Promise.withResolvers(),waiting=Promise.withResolvers();
    Object.defineProperty(state.active,'searchReady',{configurable:true,get(){waiting.resolve();return search.promise}});
    const reply=fetch(relay.origin+'/%70agefind/pagefind-entry.json');
    await waiting.promise;
    assert.equal((await fetch(relay.origin+'/site/search-index.json')).status,404);
    assert.equal(await (await fetch(relay.origin+'/article/')).text(),'ready');
    assert.deepEqual(hits,['/article/']);
    if(stale)state.revision++;
    search.resolve();
    const result=await reply;
    assert.equal(result.status,stale?503:200);
    assert.equal(hits.length,stale?1:2);
  }
});

test('startup verifies pending events before serving HTML and serializes edits behind indexing',{timeout:6000},async t=>{
  const {source}=fixture(t);
  const launched=Promise.withResolvers(),start=Promise.withResolvers(),search=Promise.withResolvers();
  const seen=[],results=[],ready=[];
  const app=await supervise({source,parsers,debounce:5,auditInterval:0,
    onReady:origin=>ready.push(origin),
    watch:()=>({on(){},close(){}}),onResult:row=>results.push(row),
    async launch({files}){
      seen.push(files.get(key).bytes.toString());
      launched.resolve();await start.promise;
      return {snap:{pages:{}},check(){},close(){},searchReady:search.promise};
    }
  });
  try{
    await launched.promise;
    app.rescan();app.rescan();start.resolve();
    while(app.status===503)await delay(5);
    assert.equal(app.status,200);
    assert(!app.idle);
    assert.deepEqual(ready,[app.origin]);
    fs.writeFileSync(path.join(source,key),text+'changed');
    app.rescan();
    assert.equal(app.status,503);
    assert.deepEqual(seen,[text]);
    search.resolve();
    while(!app.idle)await delay(5);
    assert.deepEqual(seen,[text,text+'changed']);
    assert.deepEqual(results.map(r=>[r.action,r.superseded]),[['reset',true],['rebuild',false]]);
    assert.equal(app.status,200);
  }finally{start.resolve();search.resolve();await app.close()}
});

test('shutdown cancels an unfinished server launch without retrying it',{timeout:4000},async t=>{
  const {source}=fixture(t);
  const started=Promise.withResolvers();
  let launches=0;
  const app=await supervise({source,parsers,debounce:5,auditInterval:0,
    watch:()=>({on(){},close(){}}),
    async launch({signal}){
      launches++;started.resolve();
      await once(signal,'abort');
      signal.throwIfAborted();
    }
  });
  await started.promise;
  await app.close();
  assert.equal(launches,1);
});

test('a late indexing failure is reported once and shutdown interrupts an unfinished index',{timeout:6000},async t=>{
  const {source}=fixture(t);
  const search=Promise.withResolvers(),results=[];
  let launches=0,closed=0;
  const app=await supervise({source,parsers,debounce:5,auditInterval:0,
    watch:()=>({on(){},close(){}}),onResult:row=>results.push(row),
    async launch(){
      launches++;
      return {snap:{pages:{}},check(){},close(){closed++},
        searchReady:launches===1?search.promise:new Promise(()=>{})};
    }
  });
  try{
    while(app.status===503)await delay(5);
    search.reject(Error('index failed'));
    while(!app.idle)await delay(5);
    assert.equal(app.status,500);
    assert.equal(results[0].error,'index failed');
    await app.audit();
    assert.equal(app.status,500);
    assert.equal(launches,1);
    app.rescan();
    while(app.status===503)await delay(5);
    assert.equal(app.status,200);
  }finally{await app.close()}
  assert.equal(closed,2);
  assert.equal(results.length,1);
});

test('isolated copies preserve sibling contents and dates without overwriting existing files',t=>{
  const {root,files}=fixture(t);
  const target=path.join(root,'private'),other='content/day/elm/other.md';
  const mtime=Date.UTC(2020,4,1);
  files.set(key,{...item(text),mtimeMs:mtime});
  files.set(other,{...item('other'),mtimeMs:mtime+60000});
  copySite(files,target);
  for(const name of [key,other]){
    assert.deepEqual(fs.readFileSync(path.join(target,name)),files.get(name).bytes);
    assert.equal(fs.statSync(path.join(target,name)).mtimeMs,files.get(name).mtimeMs);
  }
  const collision=path.join(root,'collision');
  assert.throws(()=>copySite([[key,item(text)],[key,item('replacement')]],collision),{code:'EEXIST'});
  assert.equal(fs.readFileSync(path.join(collision,key),'utf8'),text);
});

test('plain body edits may accompany changes to existing date and lastmod fields',()=>{
  const original=text.replace('title:','date: 2024-02-01\nlastmod: 2024-03-01\ntitle:');
  const check=s=>classify(item(original),item(s),parsers);
  const later=original.replace('2024-03-01','2024-04-01T11:23:45+02:00');
  assert.equal(check(later),'date');
  assert.equal(check(later.replace('2024-02-01','2024-01-01')),'date');
  assert.equal(check(later+'body'),'date');
  assert.equal(check(original.replace('2024-02-01','2024-01-01')+'body'),'date');
  for(const s of [later+'{{< item >}}',later+'<!--more-->',later.replace('Elm','Oak')+'body',
    later.replace('12.20','99.99')+'body',later.replace('Elm','Oak'),later.replace('12.20','99.99'),
    later.replace('lastmod:','modified:'),later.replace('2024-02-01','today')]){
    assert.equal(check(s),'rebuild');
  }
});

test('single date saves check the physical chain and never publish a superseded update',{timeout:10000},async t=>{
  const {source}=fixture(t);
  const write=(k,s)=>fs.writeFileSync(path.join(source,k),s);
  const parent='content/day/_index.md',home='content/_index.md';
  const date=day=>'2020-01-'+day;
  const save=day=>write(key,text.replace('title:','date: '+date(day)+'\nlastmod: '+date(day)+'\ntitle:'));
  const front=body=>body.includes('title: Elm')?
    {url:'p/elm/',date:body.match(/^date: (.+)$/m)[1],lastmod:body.match(/^lastmod: (.+)$/m)[1]}:{};
  const group='---\ntitle: Section\n---\n';
  write(parent,group);write(home,group);save(10);
  const rows=[],updates=[];
  let notify,during;
  const app=await supervise({source,parsers:{...parsers,parseFrontMatter:front},debounce:2,auditInterval:0,
    watch(dir,options,cb){
      if(dir===path.join(source,'content'))notify=k=>cb('change',k.slice('content/'.length));
      return {on(){},close(){}};
    },
    onResult:r=>rows.push(r),
    async launch({files,fast}){
      assert(fast);
      const stamp=front(files.get(key).bytes.toString()).date+'T00:00:00Z';
      const dates={date:stamp,lastmod:stamp,publishDate:stamp};
      const attachArticle=createDateTree({
        dates:[{path:'/',file:'_index.md',parent:'',...dates},{path:'/day',file:'day/_index.md',parent:'/',liveDates:true,...dates}],
        bounds:[],table:{members:{},incoming:{},staticIncoming:true}
      });
      const dateNode=attachArticle({path:'/day/elm',parent:'/day',...dates});
      return {snap:{pages:{[key]:{href:'/p/elm/',dateNode}}},check(){},close(){},
        async update(name,body,href,writes,sitemap){
          assert.equal(name,key);
          assert.deepEqual([...writes.keys()],[parent]);
          const day=front(body).date;
          for(const out of writes.values())assert(out.includes('lastmod: '+day+'T00:00:00Z'));
          assert.deepEqual([...sitemap],[['/',day+'T00:00:00Z']]);
          updates.push(day);
          const fn=during;during=undefined;fn?.();
        }};
    }
  });
  async function wait(action){
    while(!app.idle)await delay(5);
    assert.equal(app.status,200,rows.at(-1).error);
    assert.equal(rows.at(-1).action,action);
  }
  try{
    await wait('reset');
    save(12);notify(key);notify(key+'.tmp');
    await wait('date');
    assert.equal(rows.at(-1).reads,6);
    assert.equal(rows.at(-1).sections,1);
    assert.equal(rows.at(-1).posted,1);
    // A second save with no notification still supersedes the current reply.
    during=()=>save(14);
    save(13);notify(key);
    await wait('date');
    assert(rows.at(-2).superseded);
    assert.deepEqual(updates,[12,13,14].map(date));
    // An unreported edit of a parent on either side of the private update
    // must force a fresh snapshot, never an overwrite of the author's file.
    write(parent,group+'before');save(15);notify(key);
    await wait('rebuild');
    assert.equal(updates.length,3);
    during=()=>write(home,group+'during');
    save(16);notify(key);
    await wait('rebuild');
    assert(rows.at(-2).superseded);
    assert.equal(fs.readFileSync(path.join(source,home),'utf8'),group+'during');
    // A real second event on a different file cannot be swallowed by a date write.
    const layout='module/layouts/page.html';
    during=()=>{write(parent,group+'next');notify(parent)};
    save(17);notify(key);
    await wait('rebuild');
    assert(rows.at(-2).superseded);
    save(18);notify(key);write(parent,group+'multi');notify(parent);
    await wait('rebuild');
    assert.equal(updates.length,5);
    // As with body edits, the periodic audit repairs lost unrelated events.
    write(layout,'missed');save(19);notify(key);
    await wait('date');
    await app.audit();
    await wait('rebuild');
  }finally{await app.close()}
});

test('date projection follows physical parents, mapped ranges and a committed rollback',()=>{
  const at=day=>'2020-01-'+day+'T00:00:00Z';
  const values=day=>({date:at(day),lastmod:at(day),publishDate:at(day)});
  const record={
    dates:[{path:'/',file:'_index.md',parent:'',...values('10')},
      {path:'/day',file:'day/_index.md',parent:'/',...values('10')}],
    pages:{'day/elm/index.md':{path:'/day/elm',parent:'/day',...values('10')},
      'day/ash.md':{path:'/day/ash',parent:'/day',...values('10')}},
    bounds:[{source:'/market',start:at('05'),end:at('07')},
      {source:'/days',start:at('07'),end:at('14')}],
    table:{members:{},incoming:{'/day/elm':['/market/green']},staticIncoming:true}
  };
  const attachArticle=createDateTree(record);
  const elm=attachArticle(record.pages['day/elm/index.md']);
  attachArticle(record.pages['day/ash.md']);
  const plan=(day,section={},prior='10')=>{
    const files=new Map([[key,item('before')],['content/day/_index.md',item('section')],['content/_index.md',item('home')]]);
    const parseFrontMatter=s=>s==='before'?values(prior):s==='article'?{url:'p/elm/',...values(day)}:section;
    return projectDates(elm,key,files,item('article'),{parseFrontMatter});
  };
  assert.equal(plan('05'),undefined);
  assert.equal(plan('06'),undefined);
  assert.equal(plan('07').sitemap.size,0);
  assert.equal(plan('12',{date:at('10')}),undefined);
  const up=plan('12');
  assert.equal(up.sections.size,0);
  assert.deepEqual([...up.sitemap],[['/day',at('12')],['/',at('12')]]);
  assert.equal(plan('10').sitemap.size,0);
  up.commit();
  assert.equal(plan('12',{},'12').sitemap.size,0);
  const back=plan('09',{},'12');
  assert.deepEqual([...back.sitemap],[['/day',null],['/',null]]);
  back.commit();
  assert.equal(plan('10',{},'09').sitemap.size,0);
  assert.equal(createDateTree({...record,table:{}}),undefined);
  assert.equal(attachArticle({path:'/other/elm',parent:'/other'}),undefined);
});
