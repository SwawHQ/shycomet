import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {isMainThread,parentPort,workerData} from 'node:worker_threads';

const required=['hugo.toml','hugo.work','go.mod','content','module'];
const directories=['content','module','assets','layouts','i18n','data','static','archetypes'];
const roots=new Set([...directories,...required,'go.sum']);
const relevant=k=>!k||roots.has(k.toLowerCase())||/^(?:hugo(?:\..+)?|config(?:\..+)?|go\.(?:mod|sum|work)|themes|_vendor|\.env)$/i.test(k);
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const digest=(files,dates=false)=>hash(JSON.stringify([...files.keys()].sort().map(k=>{
  const file=files.get(k);
  return dates?[k,file.digest,file.mtimeMs]:[k,file.digest];
})));
export function sameInputs(a,b,dates=false){
  if(a.size!==b.size)return false;
  for(const [key,file] of a){
    const other=b.get(key);
    if(!other||other.digest!==file.digest||(dates&&other.mtimeMs!==file.mtimeMs))return false;
  }
  return true;
}

export function physical(root,key) {
  if(!key || key.split('/').some(part=>!part||part==='.'||part==='..'||/[:\\\0]/.test(part))) {
    throw new Error('Invalid input path: '+key);
  }
  return path.join(root,key);
}

function read(file,key,info) {
  const bytes=fs.readFileSync(file);
  return {bytes,digest:hash(bytes),mtimeMs:key.startsWith('content/')?info.mtimeMs:undefined};
}

export function readOne(src,key) {
  const file=physical(src,key);
  const info=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!info)return;
  if(!info.isFile()||fs.realpathSync.native(file)!==file)throw new Error('Changed input path: '+key);
  return read(file,key,info);
}

export function scan(src) {
  if(fs.realpathSync.native(src)!==src)throw new Error('Use a physical workspace path');
  const files=new Map(),names=fs.readdirSync(src);
  for(const name of required)if(!names.includes(name))throw new Error('Missing input '+name);
  function visit(key) {
    const file=physical(src,key),info=fs.lstatSync(file);
    if(info.isDirectory()){
      for(const child of fs.readdirSync(file))visit(key+'/'+child);
    }else if(info.isFile())files.set(key,read(file,key,info));
    else throw new Error('Unsupported link or special file: '+key);
  }
  for(const name of names)if(relevant(name)){
    if(!roots.has(name))throw new Error('Use shyc dev for '+name);
    visit(name);
  }
  return files;
}

export function copySite(inputs,dir) {
  fs.mkdirSync(dir);
  const created=new Set([dir]);
  for(const [key,{bytes,mtimeMs}] of inputs) {
    const file=physical(dir,key),parent=path.dirname(file);
    if(!created.has(parent)){
      fs.mkdirSync(parent,{recursive:true});
      created.add(parent);
    }
    // Use the same exclusive handle for both operations. A stock preview
    // may derive dates from :fileModTime, including on the initial build.
    const fd=fs.openSync(file,'wx');
    try{
      fs.writeFileSync(fd,bytes);
      if(mtimeMs!==undefined)fs.futimesSync(fd,mtimeMs/1000,mtimeMs/1000);
    }finally{fs.closeSync(fd)}
  }
}

// Only observe known Hugo roots. The launcher and output directories must
// never feed their own changes back into the watcher.
export function observe(src,notify,watch=fs.watch) {
  const listeners=[];
  function close(){for(const w of listeners)w.close()}
  function attach(file,recursive,handle) {
    const listener=watch(file,{recursive},(_,name)=>handle(name?.replaceAll('\\','/')));
    listener.on('error',()=>notify(''));
    listeners.push(listener);
  }
  try{
    attach(src,false,key=>{if(relevant(key))notify('')});
    for(const dir of directories){
      const file=path.join(src,dir),st=fs.lstatSync(file,{throwIfNoEntry:false});
      if(!st)continue;
      if(!st.isDirectory())throw new Error('Unexpected input directory: '+dir);
      attach(file,true,key=>notify(key?dir+'/'+key:''));
    }
    return close;
  }catch(error){close();throw error}
}

// Editors using atomic replacement can also report a temporary sibling or
// the parent folder. Verify a small, flat folder if Windows reports it.
export function indexFolders(inputs) {
  const dirs=new Set(),leaves=new Map();
  for(const key of inputs.keys()){
    // Only an article's own folder and temporary siblings can be admitted.
    if(!key.startsWith('content/'))continue;
    let dir=path.posix.dirname(key);
    if(!leaves.has(dir))leaves.set(dir,new Set());
    leaves.get(dir).add(key);
    while(dir!=='.'&&!dirs.has(dir)){dirs.add(dir);dir=path.posix.dirname(dir)}
  }
  for(const dir of dirs)leaves.delete(path.posix.dirname(dir));
  return {dirs,leaves};
}

export function singleArticle({src,keys,inputs,index,pages,readFile}) {
  if(!pages||!keys.length||keys.length>4||keys.includes(''))return;
  const articles=keys.filter(k=>Object.hasOwn(pages,k));
  if(articles.length!==1)return;
  const [key]=articles,folder=path.posix.dirname(key),others=keys.filter(k=>k!==key);
  function confirm(k) {
    if(k!==folder){
      return path.posix.dirname(k)===folder&&!inputs.has(k)&&!index.dirs.has(k)
        &&!fs.lstatSync(physical(src,k),{throwIfNoEntry:false});
    }
    const original=index.leaves.get(folder),dir=physical(src,folder);
    if(!original||original.size>64||fs.realpathSync.native(dir)!==dir)return false;
    const entries=fs.readdirSync(dir,{withFileTypes:true});
    return entries.length===original.size&&entries.every(entry=>{
      const name=folder+'/'+entry.name;
      return entry.isFile()&&original.has(name)&&(name===key||readFile(name)?.digest===inputs.get(name)?.digest);
    });
  }
  const valid=()=>others.every(confirm);
  if(valid())return {key,valid};
}

if(!isMainThread&&workerData?.previewScan)parentPort.postMessage(digest(scan(workerData.previewScan),workerData.dates));
