import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {stagePreview} from '../stage.mjs';
import {renderSnapshot} from '../snapshot.mjs';

const article='content/docs/post.md';
const section='content/docs/_index.md';
const original='module/layouts/sitemap.xml';
const yaml='---\r\ntitle: Docs\r\ndate: 2020-02-20\r\n---\r\n';
const read=(root,key)=>fs.readFileSync(path.join(root,key),'utf8');
const date='2026-12-12T00:00:00Z';
const entry=text=>({bytes:Buffer.from(text)});

function fixture(t) {
  const folder=path.join(os.tmpdir(),'swaw','shycomet','incremental');
  fs.mkdirSync(folder,{recursive:true});
  const parent=fs.mkdtempSync(path.join(folder,'stage-'));
  t.after(()=>fs.rmSync(parent,{force:true,recursive:true}));
  const directory=path.join(parent,'preview');
  const inputs=new Map([[original,entry('original')],[section,entry(yaml)],[article,entry('post')]]);
  const record={
    checked:true,languages:['en'],lang:'en',table:{columns:{},incoming:{}},
    pages:{'docs\\post.md':{href:'/p/post/'}},
    dates:[{file:'docs\\_index.md',date,lastmod:date,publishDate:'0001-01-01T00:00:00Z'}]
  };
  return {directory,inputs,record,renderSnapshot:()=>[record]};
}

test('a fresh isolated root uses site overrides and preserves all module bytes',async t=>{
  const f=fixture(t),root=f.directory;
  const result=await stagePreview({...f,renderSnapshot(dir){
    assert.equal(dir,root);
    assert.equal(read(root,original),'original');
    assert.equal(read(root,section),yaml);
    assert(!fs.existsSync(path.join(root,'layouts/sitemap.xml')));
    assert(!fs.existsSync(path.join(root,'layouts/_partials/entry-baseof/audit-column-urls.html')));
    assert.match(read(dir,'layouts/home.snap.json'),/audit-column-urls/);
    return [f.record];
  }});
  assert.equal(result.pages[article].href,'/p/post/');
  assert.equal(result.pages[article].dateNode,undefined);
  assert.equal(result.summary.pinned,1);
  assert.deepEqual(JSON.parse(read(root,'assets/shycomet-preview.json')),{en:f.record.table});
  assert.equal(read(root,original),'original');
  assert.equal(read(root,article),'post');
  assert.equal(read(root,section),yaml.replace('title:', 'lastmod: '+date+'\r\ntitle:'));
  assert.equal(f.inputs.get(section).bytes.toString(),yaml);
  assert(!fs.existsSync(path.join(root,'layouts/home.snap.json')));
  assert(!fs.existsSync(path.join(root,'preview-snapshot.toml')));
  for(const file of ['sitemap.xml','sitemapindex.xml','home.llms.txt','_partials/preview-sitemap.xml','_partials/preview-sitemapindex.xml']){
    assert(!fs.existsSync(path.join(root,'layouts',file)),file);
  }
  // No preview template or asset may mask the developer's Module.
  const added=fs.readdirSync(root,{recursive:true,withFileTypes:true})
    .filter(entry=>entry.isFile())
    .map(entry=>path.relative(root,path.join(entry.parentPath,entry.name)).split(path.sep).join('/'))
    .filter(key=>!f.inputs.has(key));
  assert.deepEqual(added,['assets/shycomet-preview.json']);
  assert(!fs.existsSync(path.join(root,'layouts/rss.xml')));
});

test('each language attaches the same logical article to its own physical parent',async t=>{
  const f=fixture(t);
  const records=['en','zh'].map(lang=>{
    const file='docs/post.'+lang+'.md',parent='docs/_index.'+lang+'.md';
    f.inputs.set('content/'+file,entry('post'));
    f.inputs.set('content/'+parent,entry(yaml));
    return {lang,checked:true,languages:['en','zh'],bounds:[],
      table:{columns:{},members:{},incoming:{},staticIncoming:true},
      dates:[{...f.record.dates[0],file:parent,path:'/docs',parent:'/'}],
      pages:{[file]:{href:'/'+lang+'/post/',path:'/docs/post',parent:'/docs'}}};
  });
  const {pages}=await stagePreview({...f,renderSnapshot:()=>records});
  for(const {lang} of records){
    const page=pages['content/docs/post.'+lang+'.md'];
    assert.equal(page.lang,lang);
    assert.equal(page.dateNode.parent.key,'content/docs/_index.'+lang+'.md');
    assert.equal(page.dateNode.parent.children.length,1);
  }
});

test('existing sites and overrides are never overwritten',async t=>{
  const f=fixture(t);
  fs.mkdirSync(f.directory);
  await assert.rejects(stagePreview(f),{code:'EEXIST'});
  assert.deepEqual(fs.readdirSync(f.directory),[]);
  for(const name of ['layouts/home.snap.json','layouts/_partials/preview-stub.html','assets/shycomet-preview.json',
    'module/layouts/home.snap.json','module/assets/shycomet-preview.json']){
    const copy=fixture(t);
    copy.inputs.set(name,entry('custom'));
    await assert.rejects(stagePreview(copy),/Reserved preview path/);
    assert(!fs.existsSync(copy.directory));
  }
});

test('site layouts take priority and unrelated custom code remains available',async t=>{
  const f=fixture(t);
  const names=['layouts/sitemap.xml','layouts/_partials/feature-browse/collection/render.html',
    'layouts/_shortcodes/my-own.html','assets/js/example.js','static/logo.svg'];
  for(const key of names)f.inputs.set(key,entry('site '+key));
  await stagePreview(f);
  for(const key of names)assert.equal(read(f.directory,key),'site '+key);
  assert.equal(read(f.directory,original),'original');
});


test('a partial or invalid snapshot is never made available to the live server',async t=>{
  for(const [name,mutate] of [
    ['missing language',r=>r.languages.push('zh')],
    ['unchecked pages',r=>r.checked=false],
    ['unknown article',r=>r.pages['other.md']={href:'/other/'}],
    ['non-local article',r=>r.pages['docs\\post.md'].href='//example.org/'],
    ['traversal',r=>r.dates[0].file='../_index.md'],
    ['date injection',r=>r.dates[0].lastmod=date+'\nkey: other']
  ]){
    const f=fixture(t);mutate(f.record);
    await assert.rejects(stagePreview(f),name);
    assert(!fs.existsSync(path.join(f.directory,'assets/shycomet-preview.json')));
  }
  const f=fixture(t);
  await assert.rejects(stagePreview({...f,renderSnapshot:()=>[]}),/Missing snapshot/);
  const g=fixture(t);
  await assert.rejects(stagePreview({...g,renderSnapshot:()=>[g.record,g.record]}),/Ambiguous/);
});

test('unsafe source paths and non-loopback origins fail before use',async t=>{
  const f=fixture(t);
  f.inputs.set('../outside',entry('hidden'));
  await assert.rejects(stagePreview(f),/Invalid input path/);
  assert(!fs.existsSync(path.join(path.dirname(f.directory),'outside')));
  assert(!fs.existsSync(path.join(f.directory,'..','outside')));
  for(const origin of ['https://example.org','http://127.0.0.1/test','http://user@127.0.0.1']){
    await assert.rejects(renderSnapshot({origin,directory:f.directory}),/loopback/);
  }
});
