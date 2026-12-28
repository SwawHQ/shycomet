import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {extractBlocks} from '../../_shared/html/blocks.mjs';
import {readBreadcrumbData} from '../../_shared/html/breadcrumb.mjs';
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
  const article='/vps-lab/'+slug(target);
  const key='content'+article+'.md';
  const original=fs.readFileSync(path.join(site,key),'utf8');
  const lastmod=original.replace('lastmod: 2026-12-01','lastmod: 2026-12-15');
  // Add the first reference to another merchant, without moving the article.
  const other=folder(target<30?30:0);
  if(target<30)section(other,'Merchant 1');
  const owner='/vps-lab/'+other+'/';
  const ownerKey='content'+owner+'_index.md';
  const sectionText=fs.readFileSync(path.join(site,ownerKey),'utf8');
  return {count,key,original,href:'/bench-p/'+target+'/',price:price(target),owners:[folder(target),...mapped],
    section:{key:ownerKey,original:sectionText,href:owner},
    edits:{
      body:original+'\n'+marker+'\n',
      price:original.replace('amount: '+price(target),'amount: 123.50'),
      lastmod,
      'body+lastmod':lastmod+'\n'+marker+'\n',
      title:original.replace('title: ','title: Revised '),
      published:original.replace('date: 2026-11-01','date: 2026-11-15'),
      date:lastmod.replace('date: 2026-11-01','date: 2026-12-15'),
      refs:sectionText.replace(/---\n$/,'params:\n  refs: ["'+article+'"]\n---\n')
    }};
}

// A successful rebuild or an HTTP 200 alone cannot prove that the new
// content reached the article, its mapped owners and the language sitemap.
export async function verifyEdit(get,fixture,kind,rollback){
  const {href,owners}=fixture;
  const article=await get(href);
  assert(article.includes(' VM '+path.posix.basename(href)),'Unexpected benchmark article');
  assert.equal(article.includes(marker),!rollback&&(kind==='body'||kind==='body+lastmod'),'Stale article body');
  if(kind==='body')return;
  if(kind==='refs'){
    const owner=fixture.section.href;
    const {columnURLs,error}=readBreadcrumbData(article);
    assert.equal(error,'');
    assert.equal(Object.hasOwn(columnURLs,owner),!rollback,'Stale navigation source');
    assert.equal(article.includes('data-directory-reference="'+owner.slice(0,-1)+'"'),!rollback,'Stale directory path');
    const link=href+'#from='+owner.slice(1,-1);
    assert.equal((await get(owner)).includes('href="'+link+'"'),!rollback,'Stale reference in '+owner);
    // The article stops linking to this column on undo. Check the same URL both times.
    if(!rollback)fixture.section.column=columnURLs[owner];
    const column=JSON.parse(await get(fixture.section.column));
    assert.equal(column.includes(link),!rollback,'Stale navigation fragment in '+owner);
    return;
  }
  const expected=rollback?fixture.original:fixture.edits[kind];
  const title=expected.match(/^title: (.+)$/m)[1];
  const modified=expected.match(/^lastmod: (.+)$/m)[1];
  if(kind!=='price'){
    const published=expected.match(/^date: (.+)$/m)[1];
    assert.equal(article.match(/"datePublished"\s*:\s*"([-\d]+)T/)?.[1],published,'Stale publication date');
    assert.equal(article.match(/"dateModified"\s*:\s*"([-\d]+)T/)?.[1],modified,'Stale modification date');
    assert.equal(article.match(/"headline"\s*:\s*"([^"]+)"/)?.[1],title,'Stale article title');
    const xml=await get('/en/sitemap.xml');
    const entry=xml.split(href+'</loc>')[1]?.split('</url>')[0];
    assert(entry?.includes('<lastmod>'+modified),'Stale sitemap date');
  }
  for(const name of owners){
    const html=await get('/vps-lab/'+name+'/');
    const rows=extractBlocks(html,'div',tag=>/\sdata-list-item\b/.test(tag));
    const link=mapped.includes(name)?href+'#from=vps-lab/'+name:href;
    const row=rows.find(item=>item.inner.includes('href="'+link+'"'));
    assert(row,'Missing offer in '+name);
    if(kind==='price')assert.equal(Number(attr(row.open,'data-sort-price')),rollback?Number(fixture.price):123.5,'Stale price in '+name);
    else if(kind==='title')assert(row.inner.includes('title="'+title+'"'),'Stale title in '+name);
    else assert.equal(attr(row.open,'data-sort-date').slice(0,8),modified.replaceAll('-',''),'Stale date in '+name);
  }
}
