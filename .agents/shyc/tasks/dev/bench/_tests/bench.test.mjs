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
  for(const args of [['0'],['10001'],['1.5'],['--compare'],['--unknown']]){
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
    if(url===href)return fixture.original;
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
  const title=fixture.original.match(/^title: (.+)$/m)[1];
  const article=JSON.stringify({headline:title,datePublished:'2026-11-01T00:00:00Z',dateModified:'2026-12-01T00:00:00Z'});
  const xml='<url><loc>https://example.org/bench-p/0/</loc><lastmod>2026-12-15</lastmod></url>';
  const get=url=>url===fixture.href?article:xml;
  await assert.rejects(verifyEdit(get,fixture,'date',true),/Stale sitemap/);
  await assert.rejects(verifyEdit(get,fixture,'published',false),/Stale publication date/);
  await assert.rejects(verifyEdit(get,fixture,'lastmod',false),/Stale modification date/);
  await assert.rejects(verifyEdit(get,fixture,'title',false),/Stale article title/);
  await assert.rejects(verifyEdit(get,fixture,'body+lastmod',false),/Stale article body/);
  await assert.rejects(verifyEdit(()=>article+fixture.edits.body,fixture,'body+lastmod',false),/Stale modification date/);
});

test('benchmark edits isolate publication, modification and combined saves',t=>{
  const {original,edits}=seedBenchmark(site(t),32);
  assert.equal(edits.published.replace('2026-11-15','2026-11-01'),original);
  assert.equal(edits.lastmod.replace('2026-12-15','2026-12-01'),original);
  assert.equal(edits['body+lastmod'].replace('2026-12-15','2026-12-01'),edits.body);
  assert.equal(edits.date.replace('2026-12-15','2026-11-01'),edits.lastmod);
});

test('adding and undoing a first reference checks both ends, even in a tiny fixture',async t=>{
  const fixture=seedBenchmark(site(t),1);
  const {section,href,edits}=fixture;
  assert(!section.original.includes('refs:'));
  assert(edits.refs.includes(fixture.key.slice(7,-3)));
  assert.notEqual(section.key,path.posix.dirname(fixture.key)+'/_index.md');
  const link='<a href="'+href+'#from='+section.href.slice(1,-1)+'">VM</a>';
  const page=listed=>{
    const columns=listed?{[section.href]:'0'.repeat(64)}:{};
    const data={columns,home:'/',resources:'/columns/by-path-',default:''};
    const path=listed?' data-directory-reference="'+section.href.slice(0,-1)+'"':'';
    return "<html data-navigation='"+JSON.stringify(data)+"'><nav"+path+"> VM 0</nav></html>";
  };
  for(const rollback of [false,true]){
    const get=url=>{
      if(url===href)return page(!rollback);
      if(url===section.href)return rollback?'':link;
      assert.equal(url,'/columns/by-path-'+'0'.repeat(64)+'.json');
      return JSON.stringify(rollback?'':link);
    };
    await verifyEdit(get,fixture,'refs',rollback);
    await assert.rejects(verifyEdit(()=>page(rollback),fixture,'refs',rollback),/Stale navigation source/);
    await assert.rejects(verifyEdit(url=>url===href?get(url):rollback?link:'',fixture,'refs',rollback),/Stale reference/);
    await assert.rejects(verifyEdit(url=>url.endsWith('.json')?JSON.stringify(rollback?link:''):get(url),fixture,'refs',rollback),/Stale navigation fragment/);
  }
});
