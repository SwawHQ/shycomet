import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {copySite,scan,inspectSite,sessionAllocator} from '../workspace.mjs';
import {updateComplete,updateMetrics} from '../preview.mjs';

const item=s=>({bytes:Buffer.from(s)});
const key='content/day/elm/index.md';
const text='---\ntitle: Elm\nparams:\n  offer:\n    amount: 12.20\n---\nNotes\n';
const name='github.com/SwawHQ/shycomet/module';
function fixture(t) {
  const base=path.join(os.tmpdir(),'swaw','shycomet','bench');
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

test('isolation rejects external paths regardless of Go version or TOML capitalization',t=>{
  const {files,source}=fixture(t);
  for(const config of ['publishDir="../other"','[Module]\nMounts=[{source="../x"}]',
    '[languages.en]\nbaseURL="https://other/"','[module]\nimports=[{path="../other"}]']){
    files.set('hugo.toml',item(config));
    assert.throws(()=>inspectSite(files),/Use shyc dev/);
  }
  files.set('hugo.toml',item(''));
  for(const s of ['go 1.23\nuse ../other','use (\n../other\n)','replace example.org/site => ../other']){
    files.set('hugo.work',item(s));assert.throws(()=>inspectSite(files),/external Go/);
  }
  fs.mkdirSync(path.join(source,'config'));
  assert.throws(()=>scan(source),/shyc dev/);
  assert.throws(()=>copySite([['../outside',item('bad')]],path.join(source,'unsafe')),/Invalid input/);
});

test('cleanup only removes its own benchmark directory',async t=>{
  const {source,root}=fixture(t);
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

test('benchmark distinguishes dependency checks from render counts',()=>{
  assert.deepEqual(updateMetrics('build: step render pages 16\nchange set changes 1 checked 214\n'+
    'change set changes 3 checked 861\nTotal in 43 ms\n'),{hugo:43,checks:1075,rendered:16});
  assert.deepEqual(updateMetrics(''),{hugo:'-',checks:'-',rendered:'-'});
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
