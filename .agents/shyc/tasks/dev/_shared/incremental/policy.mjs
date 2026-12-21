const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const text=file=>decoder.decode(file.bytes);

// Preview owns one private copy. Validate its I/O boundary, not a particular
// release, module name, repository layout fingerprint or reference hugo.toml.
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
const roots=['contentdir','layoutdir','assetdir','datadir','i18ndir','publishdir','resourcedir',
  'themesdir','archetypedir','cachedir','caches','workingdir','themedir','theme','security'];

function checkConfig(input) {
  const config=lower(input);
  const key=Object.keys(config).find(k=>roots.includes(k)||/^staticdir\d*$/.test(k));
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
  let fileDates=/:filemodtime/i.test(JSON.stringify(config.frontmatter));
  for(const lang of Object.values(config.languages??{})){
    if('baseurl' in lower(lang))unsupported('per-language hosts');
    if(checkConfig(lang))fileDates=true;
  }
  return fileDates;
}

// Local propagation uses the standard article date, publishDate and
// lastmod sources. Custom precedence or time zones need Hugo's resolution.
function standardDates(input){
  const config=lower(input),sources=lower(config.frontmatter);
  return (!config.timezone||config.timezone==='UTC')&&
    !config.permalinks&&!config.enablegitinfo&&
    Object.keys(sources).every(k=>k==='lastmod')&&
    (!sources.lastmod||JSON.stringify(sources.lastmod)==='["lastmod","date"]')&&
    !/"(?:date|lastmod|publishdate|published|modified)"\s*:/i.test(JSON.stringify(config.cascade))&&
    Object.values(config.languages??{}).every(standardDates);
}

export function inspectSite(inputs,{parseToml}) {
  checkWorkspace(inputs);
  const config=parseToml(text(inputs.get('hugo.toml')));
  let fileDates=checkConfig(config),localDates=standardDates(config);
  // Check all copy boundaries before selecting either preview backend.
  for(const [name,file] of inputs){
    if(/^module\/_vendor\//i.test(name))unsupported('vendored modules');
    if(!/^module\/(?:config\/|(?:hugo|config)\.)/i.test(name))continue;
    if(!name.endsWith('.toml'))unsupported('non-TOML module configuration');
    const module=parseToml(text(file));
    if(checkConfig(module))fileDates=true;
    if(!standardDates(module))localDates=false;
  }
  // Pinned dates cannot follow the mtime of a changed source.
  if(fileDates)return {mode:'stock',reason:'file modification dates'};
  for(const [name,file] of inputs){
    if(!name.startsWith('content/'))continue;
    if(/\/_content\.|(?:\.html|\.adoc|\.rst|\.org|\.markdown|\.gotmpl)$/i.test(name))return {mode:'stock',reason:'content adapter or alternate renderer'};
    if(!name.endsWith('.md'))continue;
    const source=text(file);
    if(!/^---\r?\n/.test(source)||/(?:publishdate|expirydate)\s*:/i.test(source.split(/\r?\n---[ \t]*(?:\r?\n|$)/,1)[0])){
      return {mode:'stock',reason:'unsupported or scheduled content'};
    }
  }
  return {mode:'fast',localDates};
}

const dateLine=/^(date|lastmod): \d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?(?=\r?$)/gm;
const amount=/^    amount: (?:0|[1-9]\d{0,7})(?:\.\d{1,2})?(?=\r?$)/gm;
function fields(file,{parseFrontMatter,splitFrontMatter}) {
  const s=text(file),{format,body}=splitFrontMatter(s);
  if(format!=='yaml'||!/^---\r?\n/.test(s)||s.includes('\0')||/\{\{|<!--/.test(body))throw new Error('complex content');
  const fm=parseFrontMatter(s);
  if(!fm.url||!fm.date||!fm.lastmod||fm.build||fm.cascade||fm.outputs||fm.expirydate||fm.publishdate)throw new Error('metadata');
  return {body,header:s.slice(0,s.length-body.length),amount:fm.params?.offer?.amount};
}

// Only a single, already rendered article can retain a snapshot.
export function classify(previous,current,parsers) {
  if(!previous||!current)return 'rebuild';
  if(previous.digest===current.digest)return 'same';
  try{
    const a=fields(previous,parsers),b=fields(current,parsers);
    if(a.header===b.header)return 'body';
    // The date update writes the complete article and checks its ancestors.
    // Both bodies have already passed the plain-content checks above.
    if(a.header.replace(dateLine,'$1:')===b.header.replace(dateLine,'$1:'))return 'date';
    if(a.body!==b.body)return 'rebuild';
    if(Number.isFinite(a.amount)&&Number.isFinite(b.amount)&&a.amount!==b.amount
      &&[a,b].every(x=>x.header.match(amount)?.length===1)
      &&a.header.replace(amount,'PRICE')===b.header.replace(amount,'PRICE'))return 'price';
  }catch{/* Unsupported encodings and metadata require a full rebuild. */}
  return 'rebuild';
}
