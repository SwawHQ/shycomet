import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {seedBenchmark,verifyEdit} from '../fixture.mjs';

function site(t){
  const root=path.join(os.tmpdir(),'swaw/shycomet/bench');
  fs.mkdirSync(root,{recursive:true});
  const dir=fs.mkdtempSync(path.join(root,'site-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.mkdirSync(path.join(dir,'content/products'),{recursive:true});
  fs.writeFileSync(path.join(dir,'content/products/_index.md'),'---\ntitle: Products\n---\n');
  return dir;
}

test('benchmark rejects invalid counts and options before accessing the site',t=>{
  const dir=site(t);
  const entry=path.resolve(import.meta.dirname,'../entry.mjs');
  for(const args of [['0'],['10001'],['1.5'],['--compare','--compare'],['--unknown']]){
    const result=spawnSync(process.execPath,[entry,...args],{cwd:dir,encoding:'utf8',windowsHide:true});
    assert.equal(result.status,1,result.stderr);
    assert.match(result.stderr,/^\[shyc\] /);
    if(args.length===1&&!args[0].startsWith('-'))assert.match(result.stderr,/1 to 10000/);
  }
  assert.deepEqual(fs.readdirSync(dir),['content']);
});

test('benchmark projects the edited article once into each additional column',async t=>{
  const dir=site(t);
  const fixture=seedBenchmark(dir,32);
  const {key,href,owners}=fixture;
  assert.equal(key,'content/vps-lab/zone-0/merchant-1/vm-31.md');
  assert.throws(()=>seedBenchmark(dir,32),{code:'EEXIST'});
  for(const name of owners.slice(1)){
    const section=fs.readFileSync(path.join(dir,'content/vps-lab',name,'_index.md'),'utf8');
    const refs=JSON.parse(section.match(/^  refs: (.+)$/m)[1]);
    assert.equal(refs.filter(ref=>ref===key.slice(7,-3)).length,1);
  }
  const get=async url=>{
    const name=owners.find(name=>url==='/vps-lab/'+name+'/');
    const link=name===owners[0]?href:href+'#from=vps-lab/'+name;
    const amount=name==='picks'?fixture.price:'123.50';
    return '<div data-list-item data-sort-price="'+amount+'"><a href="'+link+'">VM</a></div>';
  };
  await assert.rejects(verifyEdit(get,fixture,'price',false),/Stale price in picks/);
});

test('single-page fixture catches stale body and sitemap after rollback',async t=>{
  const fixture=seedBenchmark(site(t),1);
  await verifyEdit(()=>fixture.original,fixture,'body',true);
  await assert.rejects(verifyEdit(()=>fixture.edits.body,fixture,'body',true),/Stale article/);
  const xml='<url><loc>https://example.org/bench-p/0/</loc><lastmod>2026-12-15</lastmod></url>';
  await verifyEdit(()=>xml,fixture,'date',false);
  await assert.rejects(verifyEdit(()=>xml,fixture,'date',true),/Stale sitemap/);
});
