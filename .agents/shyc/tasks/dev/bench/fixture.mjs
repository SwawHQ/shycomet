import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {extractBlocks} from '../../_shared/html/blocks.mjs';
import {extractTagAttribute as attr} from '../../_shared/html/markup.mjs';

const folder=id=>'zone-'+Math.floor(id/900)+'/merchant-'+Math.floor(id/30);
const slug=id=>folder(id)+'/vm-'+id;
const price=id=>(4+id%19+0.99).toFixed(2);
const marker='BenchmarkBodyEdit';
const mapped=['featured','picks'];

// Match the scale experiments: the reference site plus 30 plans per merchant,
// 30 merchants per region and one target listed in two additional columns.
export function seedBenchmark(site,count){
  const root=path.join(site,'content/vps-lab');
  fs.mkdirSync(root);
  const write=(name,text)=>fs.writeFileSync(path.join(root,name),text,{flag:'wx'});
  function section(name,title,refs){
    fs.mkdirSync(path.join(root,name));
    write(name+'/_index.md','---\ntitle: '+title+'\ndescription: Synthetic directory\n'+(refs?'params:\n  refs: '+JSON.stringify(refs)+'\n':'')+'---\n');
  }
  fs.copyFileSync(path.join(site,'content/products/_index.md'),path.join(root,'_index.md'));
  for(let id=0;id<count;id++){
    const group=Math.floor(id/30),region=Math.floor(id/900);
    if(id%900===0)section('zone-'+region,'Region '+region);
    if(id%30===0)section(folder(id),'Merchant '+group);
    const city=['Osaka','Tokyo','Singapore','Hong Kong','Los Angeles'][id%5];
    write(slug(id)+'.md',`---
title: Merchant ${group} · ${city} VM ${id}
url: bench-p/${id}/
date: 2026-11-01
lastmod: 2026-12-01
description: Synthetic price and configuration for VM ${id}
params:
  offer:
    amount: ${price(id)}
    currency: "$"
---

## ${city} VPS ${id}

Merchant ${group} offers a ${1+id%4} vCPU plan with ${1+id%8} GB memory, ${20+id%64} GB SSD and ${500+id%8*100} GB monthly traffic. The port speed is 1 Gbps.

## Payment

Monthly price USD ${price(id)}. Annual payment and renewal are unverified. This is a synthetic record for a local benchmark.
`);
  }
  const target=Math.min(456,count-1);
  for(const [index,name] of mapped.entries()){
    const refs=['/vps-lab/'+slug(target)];
    for(let id=1+120*index;id<count&&refs.length<30;id+=30){
      if(id!==target)refs.push('/vps-lab/'+slug(id));
    }
    section(name,name,refs);
  }
  const key='content/vps-lab/'+slug(target)+'.md';
  const original=fs.readFileSync(path.join(site,key),'utf8');
  return {count,key,original,href:'/bench-p/'+target+'/',price:price(target),owners:[folder(target),...mapped],
    edits:{
      body:original+'\n'+marker+'\n',
      price:original.replace('amount: '+price(target),'amount: 123.50'),
      date:original.replace('date: 2026-11-01','date: 2026-12-15').replace('lastmod: 2026-12-01','lastmod: 2026-12-15')
    }};
}

// A successful rebuild or an HTTP 200 alone cannot prove that the new
// content reached the article, its mapped owners and the language sitemap.
export async function verifyEdit(get,fixture,kind,rollback){
  const {href,owners}=fixture;
  if(kind==='body'){
    const html=await get(href);
    assert(html.includes(' VM '+path.posix.basename(href)),'Unexpected benchmark article');
    assert.equal(html.includes(marker),!rollback,'Stale article body');
  }else if(kind==='price'){
    for(const name of owners){
      const html=await get('/vps-lab/'+name+'/');
      const rows=extractBlocks(html,'div',tag=>/\sdata-list-item\b/.test(tag));
      const link=mapped.includes(name)?href+'#from=vps-lab/'+name:href;
      const row=rows.find(item=>item.inner.includes('href="'+link+'"'));
      assert(row,'Missing offer in '+name);
      assert.equal(Number(attr(row.open,'data-sort-price')),rollback?Number(fixture.price):123.5,'Stale price in '+name);
    }
  }else{
    const xml=await get('/en/sitemap.xml');
    const entry=xml.split(href+'</loc>')[1]?.split('</url>')[0];
    assert(entry?.includes('<lastmod>'+(rollback?'2026-12-01':'2026-12-15')),'Stale sitemap date');
  }
}
