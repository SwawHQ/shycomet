import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspect} from '../inspect.mjs';

test('ink-check.css loads exactly once on pages with an Ink template',async t=>{
  const parent=path.join(os.tmpdir(),'swaw/shycomet/ink-style-tests');
  fs.mkdirSync(parent,{recursive:true});
  const root=fs.mkdtempSync(path.join(parent,'run-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'css'));
  const link=name=>{
    fs.writeFileSync(path.join(root,'css',name+'.css'),'');
    return '<link rel=stylesheet href="/css/'+name+'.css">';
  };
  const base=link('page')+link('prose'),ink=link('ink-check.min.0123456789abcdef'),other=link('ink-check.fedcba9876543210');
  const marker='<template data-ink-check></template>';
  async function check(body,styles='') {
    fs.writeFileSync(path.join(root,'index.html'),
      '<html><head><link rel=canonical href="https://example.test/">'+base+styles+'</head>'+
      '<body><article class=prose>'+body+'</article></body></html>');
    return (await inspect(root)).issues.join('\n');
  }
  assert.equal(await check(marker,ink),'');
  assert.equal(await check(marker+marker,other),'');
  assert.match(await check(marker),/requires 1 ink-check\.css reference, got 0/);
  assert.match(await check(marker,ink+ink),/stylesheet references must be unique/);
  assert.match(await check(marker,ink+other),/requires 1 ink-check\.css reference, got 2/);
  assert.match(await check('',ink),/unexpected stylesheet families: \/css\/ink-check\./);
  assert.match(await check('<section data-art="wind"></section>',ink.replace('<link ','<link data-art-style="wind" ')),
    /requires 0 ink-check\.css reference, got 1/);
  assert.equal(await check('<!-- '+marker+' --><script>const example="'+marker+'";</script>'+
    '<template data-ink-check-copy title="example data-ink-check text"></template><p data-ink-check></p>'),'');
});
