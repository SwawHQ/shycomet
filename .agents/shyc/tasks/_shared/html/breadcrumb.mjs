import fs from 'node:fs';
import path from 'node:path';
import {insideOutput,localReference} from '../output.mjs';
import {decodeHtmlAttribute,extractCanonicalHref,extractStartTags,extractTagAttribute,hasClassToken,isRedirectPage} from './markup.mjs';
import {extractBlocks} from './blocks.mjs';

const textContent=html=>decodeHtmlAttribute(html.replace(/<[^>]*>/g,'')).trim();
export function readNavigationResource(text,options) {
  const html=JSON.parse(text);
  if(typeof html!=='string')throw new Error('Invalid navigation resource HTML');
  return readNavigationFragment(html,options);
}
const localLink=(href,siteURL)=>{
  if(!href)return false;
  try {const url=new URL(href,siteURL);return ['http:','https:'].includes(url.protocol)&&url.origin===new URL(siteURL).origin;}
  catch{return false;}
};

const sortFields={name:['name'],section:['name','date','count'],all:['name','date','size'],products:['name','date','price']};
function readSort(tag) {
  const sortVariant=extractTagAttribute(tag,'data-sort-variant'),defaultSort=extractTagAttribute(tag,'data-default-sort');
  const field=/^([a-z]+)-(?:asc|desc)$/.exec(defaultSort)?.[1];
  if(sortVariant?(!Object.hasOwn(sortFields,sortVariant)||!sortFields[sortVariant].includes(field)):defaultSort)
    throw new Error('Invalid navigation fragment metadata');
  return {sortVariant,defaultSort};
}

// Generated lists, sprites and sort controls each have one type of direct child.
function childrenOnly(html,tag) {
  const blocks=extractBlocks(html,tag);
  let offset=0;
  for(const block of blocks) {
    if(block.index<offset||html.slice(offset,block.index).trim())throw new Error('Expected direct navigation children: '+tag);
    offset=block.index+block.html.length;
  }
  if(html.slice(offset).trim())throw new Error('Unexpected content after navigation children: '+tag);
  return blocks;
}

export function readNavigationFragment(text,{siteURL='https://output.invalid/'}={}) {
  const roots=extractBlocks(text,'div',tag=>/\sdata-breadcrumb-column-path(?:\s|=|>)/i.test(tag));
  if(roots.length!==1||roots[0].html.trim()!==text.trim()
    ||!hasClassToken(roots[0].open,'item-list')||!hasClassToken(roots[0].open,'item-list--breadcrumb-column'))
    throw new Error('Expected one navigation fragment root');
  const root=roots[0],logicalPath=extractTagAttribute(root.open,'data-breadcrumb-column-path');
  const {sortVariant,defaultSort}=readSort(root.open);
  if(logicalPath!=='/'&&!/^\/(?!\/).+\/$/.test(logicalPath))throw new Error('Invalid navigation fragment metadata');
  const header=extractBlocks(root.inner,'div')[0];
  if(!header||root.inner.slice(0,header.index).trim()||!/\sdata-list-header(?:\s|=|>)/i.test(header.open))
    throw new Error('Navigation fragment needs its header first');
  const sprites=extractBlocks(text,'svg',tag=>hasClassToken(tag,'icon-sprite-root'));
  const [sprite]=sprites,ids=new Set();
  if(sprites.length>1)throw new Error('Invalid column sprite');
  if(sprite) {
    const [field]=extractBlocks(header.inner,'span',tag=>extractTagAttribute(tag,'data-item-field')==='name');
    const content=field?.inner.trim();
    if(field?.html!==header.inner.trim()||!(content.startsWith(sprite.html)||content.endsWith(sprite.html)))
      throw new Error('Invalid column sprite location');
    childrenOnly(sprite.inner,'symbol');
  }
  let toggles=0;
  for(const match of text.matchAll(/<([a-z][\w:-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const nodeName=match[1].toLowerCase();
    const drawing=sprite&&match.index>=sprite.end&&match.index<sprite.index+sprite.html.length;
    if(!(drawing?['symbol','g','path','rect','circle','ellipse','line','polygon','polyline']:['div','span','a','bdi','svg','use','img']).includes(nodeName))
      throw new Error('Unexpected navigation fragment element: '+match[1]);
    if(nodeName==='symbol'){
      const id=extractTagAttribute(match[0],'id');
      if(!/^icon-[a-z0-9_-]+$/.test(id)||ids.has(id))throw new Error('Invalid or duplicate column symbol');
      ids.add(id);
    }
    if(nodeName==='use'&&!ids.has(extractTagAttribute(match[0],'href').slice(1)))throw new Error('Missing column symbol');
    const attributes=match[0].replace(/^<[\w:-]+/,'').replace(/\/?\s*>$/,'');
    for(const attribute of attributes.matchAll(/([^\s"'<>\/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?/g)) {
      const name=attribute[1].toLowerCase();
      if(match.index===sprite?.index) {
        if(!['class','width','height','aria-hidden','focusable'].includes(name))throw new Error('Unexpected column sprite attribute: '+name);
        continue;
      }
      if(drawing) {
        if(nodeName==='symbol'&&(name==='id'||name==='viewbox'))continue;
        // The browser drops unsupported passive attributes. Reject active ones even after such an attribute.
        if(name.includes(':')||name==='xmlns'||/^on|^(?:style|href|src|id)$/.test(name)||/url\s*\(/i.test(extractTagAttribute(match[0],name)))
          throw new Error('Unsafe column drawing attribute: '+name);
        continue;
      }
      if(name==='data-breadcrumb-sort-toggle')toggles++;
      if(nodeName==='a'&&name==='data-prefetch-slot')throw new Error('Breadcrumb anchor must not use data-prefetch-slot');
      if(!/^(?:class|title|href|src|alt|width|height|decoding|focusable|role|aria-[\w-]+|data-[\w-]+)$/.test(name))
        throw new Error('Unexpected navigation fragment attribute: '+name);
    }
    for(const name of ['href','src']) {
      if(!new RegExp('\\s'+name+'(?:\\s|=|>)','i').test(match[0]))continue;
      const href=extractTagAttribute(match[0],name);
      if(!localLink(href,siteURL)||(name==='href'&&(!['a','use'].includes(nodeName)||(nodeName==='use'&&!href.startsWith('#'))))
        ||(name==='src'&&(nodeName!=='img'||!/^\/(?!\/)/.test(href))))
        throw new Error('Invalid or cross-origin navigation fragment link');
    }
  }
  const href=extractTagAttribute(root.open,'data-collection-href'),label=extractTagAttribute(root.open,'aria-label').trim();
  if(!label||extractTagAttribute(root.open,'role')!=='group'||!localLink(href,siteURL))
    throw new Error('Invalid navigation fragment label or collection URL');
  if(toggles!==(sortVariant?1:0))throw new Error('Unexpected number of navigation sort controls');
  if(sortVariant) {
    const [toggle]=extractBlocks(header.inner,'a',tag=>extractTagAttribute(tag,'data-breadcrumb-sort-toggle')==='true');
    const parts=toggle?childrenOnly(toggle.inner,'span'):[];
    if(parts.length!==2||!extractTagAttribute(toggle.open,'href')
      ||!hasClassToken(parts[0].open,'breadcrumb-sort-label')
      ||!/\sdata-sort-indicator(?:\s|=|>)/i.test(parts[1].open))
      throw new Error('Navigation fragment needs a complete sort control');
  }
  const seen=new Set();
  const body=root.inner.slice(header.index+header.html.length);
  const rows=childrenOnly(body,'a').map(block=>{
    const titles=extractBlocks(block.inner,'span',tag=>hasClassToken(tag,'item-title'));
    const kind=extractTagAttribute(block.open,'data-kind');
    if(!/\sdata-list-item(?:\s|=|>)/i.test(block.open)||!/\sdata-list-entry(?:\s|=|>)/i.test(block.open)
      ||extractStartTags(block.inner).some(tag=>/\sdata-list-(?:item|entry)(?:\s|=|>)/i.test(tag))
      ||titles.length!==1||!['page','section'].includes(kind))throw new Error('Invalid navigation fragment row');
    const labels=childrenOnly(titles[0].inner,'bdi');
    if(labels.length!==1)throw new Error('Invalid navigation row title');
    const href=extractTagAttribute(block.open,'href'),text=textContent(labels[0].inner);
    if(!text||!localLink(href,siteURL)||seen.has(href))throw new Error('Invalid or duplicate navigation fragment row link');
    seen.add(href);
    const row={kind,href,text};
    const child=readSort(block.open);
    if(child.sortVariant)Object.assign(row,{sort_variant:child.sortVariant,default_sort:child.defaultSort});
    for(const field of ['name','date','count','size','price'])
      if(new RegExp('\\sdata-sort-'+field+'(?:\\s|=|>)', 'i').test(block.open))row['sort_'+field]=extractTagAttribute(block.open,'data-sort-'+field);
    const title=extractTagAttribute(block.open,'title');if(title&&title!==text)row.title=title;
    const icons=extractBlocks(block.inner,'span',tag=>hasClassToken(tag,'icon--text'));
    const image=extractStartTags(block.inner,'img')[0],use=extractStartTags(block.inner,'use')[0];
    if(icons.length)row.icon={text:textContent(icons[0].inner)};
    else if(image)row.icon={image:extractTagAttribute(image,'src'),...(hasClassToken(image,'icon--monochrome')?{monochrome:true}:{})};
    else if(use){const icon=extractTagAttribute(use,'href');if(icon.startsWith('#icon-'))row.icon=icon.slice(6);}
    return row;
  });
  return {provider:'collection',logicalPath,href,label,sortVariant,defaultSort,rows};
}

function readColumn(href,logicalPath,expectedHref,{directory,pagePath,cache}) {
  const root=path.resolve(directory),siteKey='site:'+root;
  if(!cache.has(siteKey)) {
    const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
    let siteURL=extractCanonicalHref(home)||'https://output.invalid/';
    const lang=extractTagAttribute(extractStartTags(home,'html')[0]||'','lang');
    const url=new URL(siteURL);
    // Hugo's root language redirect names the language home, not the publish root.
    if(isRedirectPage(home)&&lang&&url.pathname.endsWith('/')
      &&decodeURIComponent(url.pathname.split('/').at(-2))===lang)
      siteURL=new URL('../',url).href;
    cache.set(siteKey,siteURL);
  }
  const siteURL=cache.get(siteKey),base=new URL(siteURL),url=new URL(href,new URL(pagePath||'index.html',base));
  if(!['http:','https:'].includes(url.protocol)||url.origin!==base.origin||!url.pathname.startsWith(base.pathname))
    throw new Error('Breadcrumb column URL leaves the published site: '+href);
  const file=insideOutput(root,localReference(href,{siteURL,page:pagePath||'index.html'}));
  if(!cache.has(file)) {
    let real;
    try {real=fs.realpathSync(file);} catch(cause) {
      throw new Error('Cannot read breadcrumb column '+href+': '+cause.code);
    }
    const remainder=path.relative(fs.realpathSync(root),real);
    if(remainder==='..'||remainder.startsWith('..'+path.sep)||path.isAbsolute(remainder))
      throw new Error('Breadcrumb column URL leaves the output directory: '+href);
    try {cache.set(file,readNavigationResource(fs.readFileSync(real,'utf8'),{siteURL}));} catch(cause) {
      throw new Error('Invalid breadcrumb column fragment '+href+': '+cause.message);
    }
  }
  const payload=cache.get(file);
  if(payload.logicalPath!==logicalPath||new URL(payload.href,base).href!==new URL(expectedHref,base).href)
    throw new Error('Invalid breadcrumb column fragment for '+logicalPath+': '+href);
  return payload;
}

export function normalizeLogicalPath(value) {
  try {value=decodeURIComponent(value);} catch {}
  if(value==='/')return '/';
  const parts=value.split('/').filter(Boolean);return parts.length?'/'+parts.join('/')+'/':'';
}

export function readBreadcrumbData(text,{directory,pagePath,cache=new Map()}={}) {
  const root=extractStartTags(text,'html')[0]||'',navigationText=extractTagAttribute(root,'data-navigation');
  let sources=[],defaultColumns=[],columns={},columnURLs={},routes=[],navigation=null,error='';
  try {
    if(!navigationText)return {sources,defaultColumns,columns,columnURLs,routes,navigation,navigationText,error};
    navigation=JSON.parse(navigationText);
    if(!navigation||typeof navigation!=='object'||Array.isArray(navigation))throw new Error('data-navigation is not a JSON object');
    if(!navigation.columns||typeof navigation.columns!=='object'||Array.isArray(navigation.columns))
      throw new Error('Navigation columns is not a JSON object');
    if(typeof navigation.home!=='string'||!navigation.home.startsWith('/')||navigation.home.startsWith('//')||!navigation.home.endsWith('/'))
      throw new Error('Navigation home is not a site path');
    if(typeof navigation.resources!=='string'||(!navigation.resources.endsWith('/columns/by-path-')
      &&(navigation.resources!==''||Object.keys(navigation.columns).length>0)))
      throw new Error('Navigation resources directory is missing');
    if(typeof navigation.default!=='string')throw new Error('Navigation default is not a column path');
    const keys=new Map(),hrefFor=key=>navigation.home+key.replace(/^\/+/,'');
    for(const [logicalPath,hash] of Object.entries(navigation.columns)) {
      if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))throw new Error('Invalid breadcrumb column hash for '+logicalPath);
      const href=navigation.resources+hash+'.json';columnURLs[logicalPath]=href;
      if(directory)columns[logicalPath]=readColumn(href,logicalPath,hrefFor(logicalPath),{directory,pagePath,cache});
      keys.set(normalizeLogicalPath(logicalPath),logicalPath);
    }
    const canonical=extractCanonicalHref(text),currentPath=canonical?new URL(canonical).pathname:'/'+(pagePath||'').replace(/index\.html$/,'');
    const hydrate=column=>{
      const logicalPath=column?.column;
      if(typeof logicalPath!=='string'||!Object.hasOwn(columnURLs,logicalPath))
        throw new Error('Missing breadcrumb column URL for '+logicalPath);
      if(column.selected!==undefined&&typeof column.selected!=='string')throw new Error('Invalid selected breadcrumb URL for '+logicalPath);
      const payload=columns[logicalPath],source={logicalPath},href=column.selected||currentPath;
      if(payload)Object.assign(source,{provider:payload.provider,href:payload.href,label:payload.label,sortVariant:payload.sortVariant,defaultSort:payload.defaultSort});
      let selected={href};
      if(payload)for(const row of payload.rows) {
        if(new URL(row.href,'https://output.invalid').pathname===new URL(href,'https://output.invalid').pathname){selected={...row,current:true};break;}
      }
      return {source,selected,payload};
    };
    const routeFor=logicalPath=>{
      const raw=keys.get(normalizeLogicalPath(logicalPath)),parts=normalizeLogicalPath(raw||'').split('/').filter(Boolean);
      if(raw==='/')return {root:navigation.home,columns:[hydrate({column:raw})]};
      const path=parts.map((_,index)=>keys.get('/'+parts.slice(0,index+1).join('/')+'/')).filter(Boolean);
      return {root:raw?navigation.home+raw.replace(/^\/+/, '').split('/')[0]+'/':'',columns:path.map((column,index)=>
        hydrate({column,...(index+1<path.length?{selected:hrefFor(path[index+1])}:{})}))};
    };
    if(navigation.default&&!keys.has(normalizeLogicalPath(navigation.default)))throw new Error('Missing breadcrumb column URL for '+navigation.default);
    defaultColumns=navigation.default?routeFor(navigation.default).columns:[];
    const currentCollection=normalizeLogicalPath(extractTagAttribute(root,'data-collection-path'));
    // Sources are inspection data, recovered from terminal rows rather than an inline whitelist.
    for(const [logicalPath,payload] of Object.entries(columns)) {
      let contains=false;
      for(const row of payload.rows) {
        if(row.href&&new URL(row.href,'https://output.invalid').pathname===currentPath){contains=true;break;}
      }
      if(!contains||normalizeLogicalPath(logicalPath)===currentCollection)continue;
      const route=routeFor(logicalPath);routes.push(route);
      sources.push({logicalPath,rootItem:{href:route.root},columns:navigation.default?route.columns.slice(0,-1):[],
        currentColumn:hydrate({column:logicalPath})});
    }
  } catch(cause) {error=cause.message;sources=[];defaultColumns=[];columns={};routes=[];}
  return {sources,defaultColumns,columns,columnURLs,routes,navigation,navigationText,error};
}
