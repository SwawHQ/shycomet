import fs from 'node:fs';
import path from 'node:path';
import {createDateTree} from './dates.mjs';
import {copySite,physical} from './inputs.mjs';

const base=import.meta.dirname;
const dataFile='assets/shycomet-preview.json';

function snapshotFiles() {
  const folder=path.join(base,'snapshot');
  const files=[];
  function visit(dir) {
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {
      const source=path.join(dir,entry.name);
      if(entry.isDirectory())visit(source);
      else if(entry.isFile())files.push([path.relative(folder,source).split(path.sep).join('/'),source]);
      else throw new Error('Unexpected snapshot link: '+source);
    }
  }
  visit(folder);
  return files;
}

function install(root,files) {
  for(const [key,source] of files) {
    const target=physical(root,key);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);
  }
}

// Hugo may derive a column date from every descendant. Only the private copy
// receives these values. Dates from the author take precedence.
export function pinnedText(input,row) {
  const text=input.bytes.toString('utf8');
  const header=text.match(/^---(\r?\n)([\s\S]*?)^---[ \t]*\r?$/m);
  if(!header||header.index!==0)throw new Error('Unsupported section header: '+row.file);
  const fields=[];
  for(const name of ['date','lastmod','publishDate']) {
    const value=row[name];
    if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT[0-9:.+Z-]+$/.test(value))throw new Error('Invalid '+name+' for '+row.file);
    if(!value.startsWith('0001-')&&!new RegExp('^'+name+'\\s*:','im').test(header[2]))fields.push(name+': '+value);
  }
  if(!fields.length)return;
  const start=3+header[1].length;
  return text.slice(0,start)+fields.join(header[1])+header[1]+text.slice(start);
}

function pinDates(root,inputs,dates) {
  // A matrix section can have different inherited dates in each language.
  // Leave its one source file untouched so Hugo aggregates each tree.
  const owners=new Map();
  for(const row of dates){
    const previous=owners.get(row.file);
    if(previous){
      previous.sharedFile=true;
      row.sharedFile=true;
    }else owners.set(row.file,row);
  }
  let pinned=0;
  for(const row of dates) {
    const key='content/'+row.file.replaceAll('\\','/');
    const input=inputs.get(key);
    if(!input||!/(^|\/)_index(?:\.[^/]+)?\.md$/.test(key))throw new Error('Unrecognized section: '+key);
    if(row.sharedFile)continue;
    const body=pinnedText(input,row);
    if(body){fs.writeFileSync(physical(root,key),body);pinned++}
  }
  return pinned;
}

function collect(root,inputs,records) {
  const pages=Object.create(null),data=Object.create(null),counts=Object.create(null);
  const dates=[];
  if(!records.length)throw new Error('Missing snapshot');
  for(const record of records) {
    const {lang,table,pages:articles,dates:sections}=record;
    if(!lang||Object.hasOwn(data,lang))throw new Error('Ambiguous snapshot language');
    data[lang]=table;
    const attachArticle=createDateTree(record);
    const entries=Object.entries(articles);
    counts[lang]=[entries.length,Object.keys(table.columns).length,Object.keys(table.incoming).length];
    for(const [name,info] of entries) {
      const key='content/'+name.replaceAll('\\','/');
      if(!inputs.has(key)||Object.hasOwn(pages,key)||!info.href?.startsWith('/')||info.href.startsWith('//')) {
        throw new Error('Unrecognized preview article: '+key);
      }
      pages[key]={href:info.href,lang,dateNode:attachArticle?.(info)};
    }
    dates.push(...sections);
  }
  const languages=Object.keys(data).sort();
  for(const record of records) {
    if(record.checked!==true||!Array.isArray(record.languages)||
       JSON.stringify([...record.languages].sort())!==JSON.stringify(languages)) {
      throw new Error('Incomplete preview validation');
    }
  }
  const pinned=pinDates(root,inputs,dates);
  const json=JSON.stringify(data);
  fs.writeFileSync(physical(root,dataFile),json,{flag:'wx'});
  return {pages,summary:{counts,pinned,bytes:Buffer.byteLength(json)}};
}

// Only the discovery pass installs private files. The live server uses the
// site's layouts, scripts and Module directly.
export async function stagePreview({directory,inputs,renderSnapshot}) {
  const root=path.resolve(directory),snapshot=snapshotFiles();
  for(const key of [dataFile,...snapshot.map(([name])=>name)]){
    if(inputs.has(key)||inputs.has('module/'+key))throw new Error('Reserved preview path already exists: '+key);
  }
  copySite(inputs,root);
  fs.mkdirSync(path.join(root,'assets'),{recursive:true});
  install(root,snapshot);
  const records=await renderSnapshot(root);
  for(const [key] of snapshot)fs.unlinkSync(physical(root,key));
  return collect(root,inputs,records);
}
