import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspect} from '../inspect.mjs';

test('search.css loads exactly once on search pages and nowhere else',async t=>{
  const parent=path.join(os.tmpdir(),'swaw/shycomet/search-style-tests');
  fs.mkdirSync(parent,{recursive:true});
  const root=fs.mkdtempSync(path.join(parent,'run-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'css'));
  const link=name=>{
    fs.writeFileSync(path.join(root,'css',name+'.css'),'');
    return '<link rel=stylesheet href="/css/'+name+'.css">';
  };
  const base=link('page'),style=link('search.min.0123456789abcdef'),other=link('search.fedcba9876543210');
  const search='<section class="search-page" data-search-page></section>';
  async function check(body,styles='') {
    fs.writeFileSync(path.join(root,'index.html'),
      '<html><head><link rel=canonical href="https://example.test/">'+base+styles+'</head><body>'+body+'</body></html>');
    return (await inspect(root)).issues.join('\n');
  }
  assert.equal(await check(search,style),'');
  assert.match(await check(search),/requires 1 search\.css reference, got 0/);
  assert.match(await check(search,style+other),/requires 1 search\.css reference, got 2/);
  const nav='<a class="search-page-link" href="/search/">Search</a>';
  assert.equal(await check(nav),'');
  assert.match(await check(nav,style),/requires 0 search\.css reference, got 1/);
});
