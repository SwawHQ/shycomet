import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {parseToml} from '../../_shared/parsers.mjs';

// Development bundles include absolute source paths. Keep the path stable
// within one session, but always create a new directory exclusively.
export function sessionAllocator(workspace) {
  const parent=fs.realpathSync.native(workspace);
  const root=path.join(parent,'preview-'+randomUUID());
  return ()=>allocate(parent,root);
}

function allocate(parent,root) {
  if(fs.realpathSync.native(parent)!==parent)throw new Error('Preview parent changed: '+parent);
  fs.mkdirSync(root);
  const owner=fs.lstatSync(root,{bigint:true});
  let disposed=false;
  return {
    directory:path.join(root,'site'),
    async dispose(){
      if(disposed)return;
      const current=fs.lstatSync(root,{bigint:true});
      if(!current.isDirectory()||current.dev!==owner.dev||current.ino!==owner.ino||
         path.dirname(root)!==parent||fs.realpathSync.native(root)!==root){
        throw new Error('Preview workspace changed. Preserved '+root);
      }
      disposed=true;
      await fs.promises.rm(root,{recursive:true,force:false,maxRetries:3,retryDelay:100});
    }
  };
}

const required=['hugo.toml','hugo.work','go.mod','content','module'];
const directories=['content','module','assets','layouts','i18n','data','static','archetypes'];
const roots=new Set([...directories,...required,'go.sum']);
const relevant=k=>!k||roots.has(k.toLowerCase())||/^(?:hugo(?:\..+)?|config(?:\..+)?|go\.(?:mod|sum|work)|themes|_vendor|\.env)$/i.test(k);

function physical(root,key) {
  if(!key || key.split('/').some(part=>!part||part==='.'||part==='..'||/[:\\\0]/.test(part))) {
    throw new Error('Invalid input path: '+key);
  }
  return path.join(root,key);
}

function read(file,key,info) {
  const bytes=fs.readFileSync(file);
  return {bytes,mtimeMs:key.startsWith('content/')?info.mtimeMs:undefined};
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
    // Preserve :fileModTime through the exclusive handle.
    const fd=fs.openSync(file,'wx');
    try{
      fs.writeFileSync(fd,bytes);
      if(mtimeMs!==undefined)fs.futimesSync(fd,mtimeMs/1000,mtimeMs/1000);
    }finally{fs.closeSync(fd)}
  }
}

const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const text=file=>decoder.decode(file.bytes);

// Check the reference site's I/O boundaries before running commands in a copy.
function unsupported(detail) {
  throw new Error('Use shyc dev for '+detail+'.');
}

function checkWorkspace(inputs) {
  for(const name of ['hugo.work','go.mod','module/go.mod']){
    const file=inputs.get(name);
    if(!file)continue;
    let useBlock=false;
    for(const raw of text(file).split(/\r?\n/)){
      const line=raw.split('//',1)[0].trim();
      if(!line)continue;
      if(line===')'){useBlock=false;continue}
      if(/^use\s*\($/.test(line)){useBlock=true;continue}
      const use=useBlock?line:line.match(/^use\s+(.+)/)?.[1];
      if(use&&!/^(?:\.|\.\/module)\/?$/.test(use.replace(/^"([^"]+)"$/,'$1')))unsupported('an external Go workspace');
      if(!line.includes('=>'))continue;
      const target=line.slice(line.indexOf('=>')+2).trim();
      // A versioned dependency has no local path. Local replacements must
      // stay inside the copied source roots.
      if(/^[\w.-]+(?:\/[\w.-]+)*\s+v\S+$/.test(target)&&!target.startsWith('.'))continue;
      const local=target.replace(/^"([^"]+)"$/,'$1');
      if(!/^\.\/module\/?$/.test(local)&&local!=='.')unsupported('an external Go replacement');
    }
  }
}

const lower=obj=>Object.fromEntries(Object.entries(obj??{}).map(([k,v])=>[k.toLowerCase(),v]));
const customDirs=['contentdir','layoutdir','assetdir','datadir','i18ndir','publishdir','resourcedir',
  'themesdir','archetypedir','cachedir','caches','workingdir','themedir','theme','security'];

function checkConfig(input) {
  const config=lower(input);
  const key=Object.keys(config).find(k=>customDirs.includes(k)||/^staticdir\d*$/.test(k));
  if(key)unsupported('custom '+key);
  const mod=lower(config.module);
  if(mod.mounts?.length||mod.replacements||mod.workspace)unsupported('custom Hugo mounts or workspaces');
  for(const item of mod.imports??[]){
    const entry=lower(item);
    if(entry.mounts?.length||typeof entry.path!=='string'||/(^\.|^\/|\\|:|(?:^|\/)\.\.(?:\/|$))/.test(entry.path)){
      unsupported('external Hugo inputs');
    }
  }
  if(config.baseurl){
    const url=new URL(config.baseurl);
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash){
      unsupported('a non-root preview URL');
    }
  }
  for(const lang of Object.values(config.languages??{})){
    if('baseurl' in lower(lang))unsupported('per-language hosts');
    checkConfig(lang);
  }
}

export function inspectSite(inputs) {
  checkWorkspace(inputs);
  const config=parseToml(text(inputs.get('hugo.toml')));
  checkConfig(config);
  for(const [name,file] of inputs){
    if(/^module\/_vendor\//i.test(name))unsupported('vendored modules');
    if(!/^module\/(?:config\/|(?:hugo|config)\.)/i.test(name))continue;
    if(!name.endsWith('.toml'))unsupported('non-TOML module configuration');
    checkConfig(parseToml(text(file)));
  }
}
