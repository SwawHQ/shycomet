import fs from 'node:fs';
import path from 'node:path';

const literal=value=>value.replace(/[\\*?\[\]{}<>(),:$]/g,'\\$&');
export function sourceGlobs(source,root='') {
  const sources=Array.isArray(source)?source:[source];
  if(!sources.length)throw new Error('Search source array must not be empty.');
  return sources.map(value=>{
    if(typeof value!=='string'||!value||value.startsWith('/')||/[\\:\x00-\x1f]/.test(value)||value.includes('..')||value.startsWith('./'))
      throw new Error('Search source must be a relative HTML glob or directory ending in /.');
    if(value.endsWith('/'))value+='**/*.html';
    if(!value.endsWith('.html'))throw new Error('Search source must specify a layout, rss, an HTML glob, or a directory ending in /.');
    return literal(root)+value;
  });
}

function searchPath(value,base,destination) {
  const url=new URL(value,base);
  if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname))throw new Error('Search URL outside site.');
  let relative=decodeURIComponent(url.pathname.slice(base.pathname.length));
  if(!relative||relative.endsWith('/'))relative+='index.html';
  if(relative.split('/').some(part=>!part||part==='.'||part==='..')||/[\\\x00-\x1f]/.test(relative)||path.isAbsolute(relative))
    throw new Error('Invalid search file path.');
  const target=fs.realpathSync(path.join(destination,relative));
  if(!target.startsWith(destination+path.sep))throw new Error('Search file outside build.');
  return relative;
}

// Wax compiles the whole glob. Use a conservative planning budget, not a page count.
const globBudget=32*1024;
const union=patterns=>patterns.size===1?[...patterns][0]:'{'+[...patterns].join(',')+'}';
// Native Wax patterns may opt into case-insensitive matching with (?i).
const htmlSuffix=/\.html$/i;
const matchesDefaultHTML=file=>process.platform==='win32'?htmlSuffix.test(file):file.endsWith('.html');
// Wax matches case-insensitively on Windows. Keep the original URL spelling for publication.
const fileKey=file=>process.platform==='win32'?file.toLowerCase():file;

function inventory(root) {
  const files=[],barriers=[];
  function visit(prefix) {
    for(const entry of fs.readdirSync(path.join(root,prefix),{withFileTypes:true})) {
      const relative=prefix+entry.name;
      if(entry.isDirectory())visit(relative+'/');
      if(entry.isSymbolicLink()||(entry.isDirectory()&&htmlSuffix.test(entry.name)))barriers.push(relative);
      else if(entry.isFile()&&htmlSuffix.test(entry.name))files.push(relative);
    }
  }
  visit('');
  return {files,barriers};
}

// A sibling alias, old article or unlisted page blocks every ancestor wildcard.
function compactGlob(paths,globs,excluded) {
  const blocked=new Set();
  for(const file of excluded) {
    blocked.add('');
    for(let i=file.indexOf('/');i!==-1;i=file.indexOf('/',i+1))blocked.add(fileKey(file.slice(0,i+1)));
  }
  const patterns=new Set(globs),folders=new Map();
  for(const file of paths) {
    let prefix='';
    while(blocked.has(fileKey(prefix))) {
      const end=file.indexOf('/',prefix.length);
      if(end<0)break;
      prefix=file.slice(0,end+1);
    }
    if(blocked.has(fileKey(prefix))||!matchesDefaultHTML(file))patterns.add(literal(file));
    else folders.set(prefix,folders.has(prefix)?null:file);
  }
  for(const [prefix,single] of folders)patterns.add(single?literal(single):literal(prefix)+'**/*.html');
  return union(patterns);
}

// Resolve directory and simple filename patterns only for a sparse, mixed-language tree.
// For other Wax expressions keep all candidates under the literal prefix for Pagefind.
function stageSelection(paths,globs,files) {
  const native=new Set(),candidates=new Set();
  for(const glob of globs) {
    const special=glob.search(/[[\]{}<>\\$(),*?]/);
    const prefix=special===0?'':glob.slice(0,glob.lastIndexOf('/',special<0?glob.length:special)+1);
    const suffix=glob.slice(prefix.length);
    const flags=process.platform==='win32'?'iu':'u';
    const match=new RegExp('^'+RegExp.escape(prefix),flags);
    if(!['**/*.html','*.html'].includes(suffix))native.add(glob);
    for(const file of files) {
      if(!match.test(file))continue;
      const rest=file.slice(prefix.length);
      if(native.has(glob))candidates.add(file);
      else if(matchesDefaultHTML(file)&&(suffix==='**/*.html'||!rest.includes('/')))paths.add(file);
    }
  }
  for(const file of paths)candidates.delete(file);
  const glob=compactGlob(paths,native,candidates);
  if(Buffer.byteLength(glob)>globBudget) {
    // The exact selection can include .htm or other custom HTML suffixes. In its
    // own tree a suffix glob covers only selected files, even with overlapping
    // native globs. Pagefind evaluates those against the remaining files.
    const suffixes=new Set(Array.from(paths,file=>'**/*'+literal(path.posix.extname(file))));
    const exact=union(suffixes);
    return {
      glob:Buffer.byteLength(exact)<=globBudget?exact:'**/*',paths,
      ...(native.size?{additional:{glob:union(native),paths:candidates}}:{})
    };
  }
  for(const file of candidates)paths.add(file);
  return {glob,paths};
}

function selectFiles(destination,paths,globs) {
  const direct=union(new Set([...globs,...Array.from(paths,literal)]));
  if(!paths.size||Buffer.byteLength(direct)<=globBudget)return {glob:direct};
  const {files,barriers}=inventory(destination);
  const selected=new Set(Array.from(paths,fileKey));
  const excluded=files.filter(file=>!selected.has(fileKey(file)));
  const glob=compactGlob(paths,globs,barriers.concat(excluded));
  if(Buffer.byteLength(glob)<=globBudget)return {glob};
  return stageSelection(paths,globs,excluded);
}

export function searchSelection(destination) {
  const file=path.join(destination,'site/search-index.json');
  if(!fs.existsSync(file))return null;
  const {base,groups,max_fragments}=JSON.parse(fs.readFileSync(file,'utf8'));
  const selectors=new Set(groups.map(group=>group.selector)),[root_selector]=selectors;
  if(selectors.size!==1||typeof root_selector!=='string'||!root_selector.trim())
    throw new Error('Search pages must use the same nonempty index selector across languages.');
  const site=new URL(base),output=fs.realpathSync(destination),paths=new Set(),globs=new Set();
  for(const group of groups) {
    // Hugo has resolved layout and RSS membership for this language.
    if(group.source==='rss'||Object.hasOwn(group.source??{},'layout')) {
      for(const value of group.urls)paths.add(searchPath(value,site,output));
    } else {
      const root=new URL(group.root,site);
      if(root.origin!==site.origin||!root.pathname.startsWith(site.pathname))throw new Error('Search root outside site.');
      const relative=decodeURIComponent(root.pathname.slice(site.pathname.length));
      if(relative.includes('..')||/[\\:\x00-\x1f]/.test(relative))throw new Error('Invalid search root.');
      for(const glob of sourceGlobs(group.source,relative))globs.add(glob);
    }
  }
  if(!paths.size&&!globs.size)return {};
  const selection=selectFiles(output,paths,globs);
  return {...selection,root_selector,max_fragments};
}
