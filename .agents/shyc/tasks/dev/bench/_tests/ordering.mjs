import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {openPreview} from '../preview.mjs';
import {scan} from '../workspace.mjs';

export async function checkOrdering({seed,workspace,tools}){
  const files=scan(seed);
  for(const key of files.keys()){
    if(key.startsWith('content/')&&!/^content\/_index(?:\.[^.]+)?\.md$/.test(key))files.delete(key);
  }
  function set(key,text){
    const bytes=Buffer.from(text);
    files.set(key,{bytes});
  }
  const config=files.get('hugo.toml').bytes.toString();
  set('hugo.toml',config.replace(/(\[services\.rss\][^\[]*?\blimit\s*=\s*)\d+/,'$1 1'));
  for(const name of ['garden','garden/trees','picked','archive','archive/branch']){
    set('content/'+name+'/_index.md','---\ntitle: '+name+'\nlayout: page-collection-directory\n---\n');
  }
  // A nested aggregate adds articles from outside its physical ancestors.
  set('content/archive/branch/all-trees/_index.md','---\ntitle: Trees\nlayout: page-collection-directory-all\nparams:\n  aggregate: /garden\n---\n');
  set('content/may/_index.md',[
    '---','title: Recent','layout: page-collection-directory-all','params:','  aggregate: /garden',
    '  time_range: {start: "2023-05-15", end: "2023-06-01"}','---',''
  ].join('\n'));
  set('content/picked/_index.md','---\ntitle: picked\nlayout: page-collection-directory\nparams: {refs: ["/garden/trees/oak", "/garden/trees/ash"]}\n---\n');
  const article=(slug,title,date='2023-04-01')=>[
    '---','layout: page-article-rss','title: '+title,'url: p/'+slug+'/',
    'date: '+date,'lastmod: 2023-05-10','---','',slug+' summary',''
  ].join('\n');
  const key='content/garden/trees/oak.md',before=article('oak','Oak');
  set(key,before);
  for(const name of ['garden','garden/trees']){
    set('content/'+name+'/_index.zh.md','---\ntitle: '+name+'\nlayout: page-collection-directory\n---\n');
  }
  set('content/garden/trees/oak.zh.md',article('oak','橡树'));
  set('content/garden/trees/ash.md',article('ash','Ash'));
  set('content/garden/trees/hidden.md',article('hidden','AAA').replace('title:', 'outputs: [RSS]\ntitle:'));
  const directory=path.join(workspace,'site');
  const origin='http://127.0.0.1:48881';
  const backend=await openPreview({...tools,directory,files,origin});
  try{
    const read=k=>fs.readFileSync(path.join(backend.out,k),'utf8');
    const feeds=['','garden/','garden/trees/','archive/','archive/branch/','archive/branch/all-trees/','picked/'];
    function check(winner){
      for(const dir of feeds){
        const xml=read(dir+'index.xml');
        assert.equal((xml.match(/<item>/g)||[]).length,1,dir);
        assert.ok(xml.includes('/p/'+(dir==='picked/'?'oak':winner)+'/</guid>'),dir+'index.xml');
      }
      assert.doesNotMatch(read('garden/trees/index.html'),/\/p\/hidden\//);
    }
    check('ash');
    const empty=read('may/index.html');
    const filesToCheck=['en/sitemap.xml','zh/sitemap.xml','sitemap.xml','llms.txt'];
    const metadata=()=>filesToCheck.map(read);
    const baseline=metadata();
    const oakLink='hreflang="en" href="'+origin+'/p/oak/"';
    assert.ok(baseline[1].includes(oakLink));
    assert.doesNotMatch(baseline[0]+baseline[3],/\/p\/hidden\//);
    const original=feeds.map(dir=>read(dir+'index.xml'));
    for(const [next,winner] of [[article('oak','Alder'),'oak'],[before,'ash'],
        [article('oak','Oak','2023-04-02'),'oak'],[before,'ash']]){
      await backend.update(key,next);
      check(winner);
      assert.equal(read('llms.txt').includes('[Alder]'),next.includes('title: Alder'));
      if(next===before)assert.deepEqual(metadata(),baseline);
      if(next===before)assert.deepEqual(feeds.map(dir=>read(dir+'index.xml')),original);
    }
    // The maximum moves to an article outside the previous RSS selection.
    // Date groups change their rows and must release icons when empty again.
    const moved=before.replace('lastmod: 2023-05-10','lastmod: 2023-05-20');
    await backend.update(key,moved);
    assert.match(read('garden/index.html'),/data-sort-date="20230520000000"/);
    assert.match(read('may/index.html'),/\/p\/oak\//);
    assert.match(read('en/sitemap.xml'),/\/p\/oak\/<\/loc>\s*<lastmod>2023-05-20/);
    await backend.update(key,before);
    assert.match(read('garden/index.html'),/data-sort-date="20230510000000"/);
    assert.equal(read('may/index.html'),empty);
    // After a body edit the next change must still wake the deferred outputs.
    const body=before+'More body.\n';
    await backend.update(key,body);
    assert.deepEqual(metadata(),baseline);
    // Reordering by URL must also move the article in both LLMS groups.
    function checkOrder(expected){
      const [en,,,llms]=metadata();
      const locs=Array.from(en.matchAll(/<loc>[^<]+\/p\/(\w+)\/<\/loc>/g),m=>m[1]);
      assert.deepEqual(locs,expected);
      const groups=llms.split(/^## /m).map(group=>Array.from(group.matchAll(/\/p\/(\w+)\/>\)/g),m=>m[1]));
      assert.deepEqual(groups.filter(group=>group.length),[expected,expected]);
    }
    const chinese=read('zh/llms.txt');
    checkOrder(['ash','oak']);
    await backend.update(key,body.replace('url: p/oak/','url: p/acorn/'));
    checkOrder(['acorn','ash']);
    assert.equal(read('zh/sitemap.xml'),baseline[1].replaceAll(origin+'/p/oak/',origin+'/p/acorn/'));
    assert.equal(read('zh/llms.txt'),chinese);
    await backend.update(key,body);
    assert.deepEqual(metadata(),baseline);
    // Replacing one reference can change LLMS groups without changing any sitemap entry.
    const picked='content/picked/_index.md',refs=files.get(picked).bytes.toString();
    for(const name of ['oak','ash']){
      await backend.update(picked,refs.replace(/\[.*\]/,'["/garden/trees/'+name+'"]'));
      assert.deepEqual(metadata().slice(0,3),baseline.slice(0,3));
      assert.equal(read('zh/llms.txt'),chinese);
      const group=read('llms.txt').split(/^## /m).find(part=>/^picked\r?\n/.test(part));
      assert.ok(group?.includes('/p/'+name+'/>)'));
      assert.ok(!group.includes('/p/'+(name==='oak'?'ash':'oak')+'/>)'));
    }
    await backend.update(picked,refs);
    assert.deepEqual(metadata(),baseline);
    // An excluded ancestor can still contribute its title to a group heading.
    const parent='content/garden/_index.md',garden=files.get(parent).bytes.toString();
    const hidden=garden.replace('title:', 'sitemap: {disable: true}\ntitle:');
    await backend.update(parent,hidden);
    const withoutParent=metadata();
    assert.ok(withoutParent[3].includes('## garden / garden/trees'));
    await backend.update(parent,hidden.replace('title: garden','title: Grove'));
    assert.deepEqual(metadata().slice(0,3),withoutParent.slice(0,3));
    assert.ok(read('llms.txt').includes('## Grove / garden/trees'));
    assert.equal(read('zh/llms.txt'),chinese);
    await backend.update(parent,garden);
    assert.deepEqual(metadata(),baseline);

    // A sitemap-only edit must refresh the sorted entry even when its URL and date stay put.
    await backend.update(key,body.replace('title:', 'sitemap: {changefreq: weekly}\ntitle:'));
    const oak=read('en/sitemap.xml').split('<url>').find(entry=>entry.includes('<loc>'+origin+'/p/oak/</loc>'));
    assert.ok(oak?.includes('<changefreq>weekly</changefreq>'));
    assert.equal(read('llms.txt'),baseline[3]);
    await backend.update(key,body);
    assert.deepEqual(metadata(),baseline);
    await backend.update(key,before.replace('title:', 'description: New summary\ntitle:'));
    assert.equal(read('llms.txt').split('New summary').length-1,2,'physical and mapped groups');
    for(const field of ['robots: noindex','sitemap: {disable: true}']){
      await backend.update(key,before.replace('title:',field+'\ntitle:'));
      const [en,zh,,llms]=metadata();
      assert.ok(!en.includes('<loc>'+origin+'/p/oak/</loc>')&&!llms.includes('/p/oak/'));
      assert.ok(zh.includes('/zh/p/oak/')&&!zh.includes(oakLink),'only the published translation remains');
      await backend.update(key,before);
      assert.deepEqual(metadata(),baseline);
    }
  }finally{await backend.close()}
}
