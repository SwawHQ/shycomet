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

async function searchPath(value,base,destination) {
  if(typeof value!=='string'||!value.trim())throw new Error('Invalid search URL.');
  const url=new URL(value,base);
  if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname))throw new Error('Search URL outside site.');
  let relative=decodeURIComponent(url.pathname.slice(base.pathname.length));
  if(!relative||relative.endsWith('/'))relative+='index.html';
  if(relative.split('/').some(part=>!part||part==='.'||part==='..')||/[\\\x00-\x1f]/.test(relative)||path.isAbsolute(relative))
    throw new Error('Invalid search file path.');
  const target=await fs.promises.realpath(path.join(destination,relative));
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

function globPrefix(glob) {
  const special=glob.search(/[[\]{}<>\\$(),*?]/);
  return special===0?'':glob.slice(0,glob.lastIndexOf('/',special<0?glob.length:special)+1);
}

// Resolve directory and simple filename patterns only for a sparse, mixed-language tree.
// For other Wax expressions keep all candidates under the literal prefix for Pagefind.
function stageSelection(paths,globs,files) {
  const native=new Set(),candidates=new Set();
  for(const glob of globs) {
    const prefix=globPrefix(glob);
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
      ...(native.size?{additional:[{glob:union(native),paths:candidates}]}:{})
    };
  }
  for(const file of candidates)paths.add(file);
  return {glob,paths};
}

function selectFiles(destination,paths,globs,tree) {
  const direct=union(new Set([...globs,...Array.from(paths,literal)]));
  if(!paths.size||Buffer.byteLength(direct)<=globBudget)return {glob:direct};
  const {files,barriers}=tree??inventory(destination);
  const selected=new Set(Array.from(paths,fileKey));
  const excluded=files.filter(file=>!selected.has(fileKey(file)));
  const glob=compactGlob(paths,globs,barriers.concat(excluded));
  if(Buffer.byteLength(glob)<=globBudget)return {glob};
  return stageSelection(paths,globs,excluded);
}

function languageRoot(value,site) {
  const root=new URL(value,site);
  if(root.origin!==site.origin||!root.pathname.startsWith(site.pathname))throw new Error('Search root outside site.');
  const relative=decodeURIComponent(root.pathname.slice(site.pathname.length));
  if(relative.includes('..')||/[\\:\x00-\x1f]/.test(relative)||relative.startsWith('/')||(relative&&!relative.endsWith('/')))
    throw new Error('Invalid search root.');
  return relative;
}

// A recursive glob at the site root must never widen another language's
// selection. Stage only overlapping scopes. Pagefind still evaluates Wax.
function scopedSelection(output,paths,byRoot,roots) {
  const globs=new Set(),separate=[];
  let tree;
  for(const [root,patterns] of byRoot) {
    const children=roots.filter(dir=>dir!==root&&dir.startsWith(root));
    const overlaps=children.length&&[...patterns].some(pattern=>{
      // A filename alone cannot reach a child language directory.
      if(!pattern.includes('/',literal(root).length))return false;
      const prefix=globPrefix(pattern.replace(/^\(\?i\)/,'')).toLowerCase();
      return children.some(dir=>dir.toLowerCase().startsWith(prefix)||prefix.startsWith(dir.toLowerCase()));
    });
    if(!overlaps) {
      for(const pattern of patterns)globs.add(pattern);
      continue;
    }
    tree??=inventory(output);
    const selected=new Set(Array.from(paths,fileKey));
    const files=tree.files.filter(file=>{
      const key=fileKey(file);
      return key.startsWith(fileKey(root))&&!selected.has(key)&&!children.some(dir=>key.startsWith(fileKey(dir)));
    });
    // Pagefind must still validate the pattern if every file was excluded.
    separate.push({glob:union(patterns),paths:files});
  }
  // Without explicit URLs, valid globs can match zero files. Use the service
  // even for one input (additional: []) because the CLI exits 1 in that case.
  if(!paths.size&&!globs.size) {
    const [first,...additional]=separate;
    return first?{...first,additional}:{};
  }
  const primary=selectFiles(output,paths,globs,tree);
  if(!paths.size||separate.length)primary.additional=[...(primary.additional??[]),...separate];
  return primary;
}

export async function searchSelection(destination,previewSession) {
  const file=path.join(destination,'site/search-index.json');
  if(!fs.existsSync(file))return null;
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  // Check ownership before resolving old URLs or consuming the handoff.
  if(manifest.previewSession!==previewSession) {
    if(previewSession&&!manifest.previewSession)
      console.warn('[shyc] Skipped a search manifest without a preview ID. If search is enabled, check that shyc and the Module match.');
    return null;
  }
  const {base,groups,max_fragments,disabledRoots=[]}=manifest;
  const selectors=new Set(groups.map(group=>group.selector)),[root_selector]=selectors;
  if(selectors.size!==1||typeof root_selector!=='string'||!root_selector.trim())
    throw new Error('Search pages must use the same nonempty index selector across languages.');
  const site=new URL(base),output=await fs.promises.realpath(destination),paths=new Set(),byRoot=new Map();
  const roots=new Set(disabledRoots.map(root=>languageRoot(root,site)));
  for(const group of groups) {
    const root=languageRoot(group.root??base,site);
    roots.add(root);
    // Hugo has resolved layout and RSS membership for this language.
    if(group.source==='rss'||Object.hasOwn(group.source??{},'layout')) {
      if(!Array.isArray(group.urls))throw new Error('Search URLs must be an array.');
      // Bound filesystem work and report failures in manifest order.
      for(let i=0;i<group.urls.length;i+=4) {
        const batch=group.urls.slice(i,i+4).map(value=>searchPath(value,site,output));
        for(const result of await Promise.allSettled(batch)) {
          if(result.status==='rejected')throw result.reason;
          paths.add(result.value);
        }
      }
    } else {
      if(!byRoot.has(root))byRoot.set(root,new Set());
      for(const glob of sourceGlobs(group.source,root))byRoot.get(root).add(glob);
    }
  }
  const selection=scopedSelection(output,paths,byRoot,[...roots]);
  if(!selection.glob)return {};
  return {...selection,root_selector,max_fragments};
}
