import path from 'node:path';
import fs from 'node:fs';
import {run as hugo} from '../base/hugo/run.mjs';
import {prepareTools} from '../_shared/tools/selection.mjs';
import {toolExecutable} from '../_shared/tools/operations.mjs';
import {execute} from '../_shared/tools/process.mjs';
import {searchSelection} from './search.mjs';
import {indexDirectories,pagefindOptions} from './pagefind.mjs';
import {readHugoConfig} from '../_shared/hugo.mjs';
import {usageError} from '../_shared/usage.mjs';

function resolvedPath(value) {
  let parent=value;
  while(!fs.existsSync(parent))parent=path.dirname(parent);
  return path.resolve(fs.realpathSync(parent),path.relative(parent,value));
}
function contains(parent,child) {
  const relative=path.relative(parent,child);
  return !relative||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep));
}

// Hugo's mount.files uses the first match. Only "! " excludes a path.
// In Hugo the slash after ** is required, even at the mount root.
function staticMountIncludes(file,patterns) {
  const name=file.split(path.sep).join('/').toLowerCase();
  let hasInclude=false;
  for(const rule of patterns) {
    const exclude=rule.startsWith('! ');
    const glob=(exclude?rule.slice(2):rule).toLowerCase().replaceAll('\\','/').replace(/^\//,'')
      .replace(/(^|\/)\*\*\//g,'$1*/**/');
    if(path.posix.matchesGlob(name,glob))return !exclude;
    if(exclude&&path.posix.matchesGlob(name,glob+'/**'))return false;
    if(!exclude)hasInclude=true;
  }
  return !hasInclude;
}

// Hugo copies static mounts independently of rendering and may silently overwrite
// a column. Inspect the configured sources once at startup, never per article.
function checkStaticColumns(root,mount) {
  const target=mount.target?.replaceAll('\\','/');
  if(!/^static(?:\/|$)/.test(target))return;
  const source=path.resolve(root,mount.source),stat=fs.statSync(source,{throwIfNoEntry:false});
  if(!stat)return;
  const conflict=file=>{throw usageError(file+' uses column.json, which is reserved for navigation. Change the static filename or mount target.');};
  if(/\/column\.json(?:\/|$)/i.test(target))conflict(target);
  if(!stat.isDirectory())return;
  const patterns=mount.files||[];
  // Read one directory at a time so large static trees need no per-file stat or full path list.
  const pending=[source];
  while(pending.length) {
    const directory=pending.pop();
    for(const entry of fs.readdirSync(directory,{withFileTypes:true})) {
      if(entry.name.toLowerCase()==='column.json') {
        const file=path.join(directory,entry.name);
        if(staticMountIncludes(path.relative(source,file),patterns))conflict(file);
      }
      if(entry.isDirectory())pending.push(path.join(directory,entry.name));
    }
  }
}

export function buildArguments(options,cwd=process.cwd(),config={}) {
  const destination=path.resolve(cwd,options.destination),resolved=resolvedPath(destination),root=fs.realpathSync(cwd);
  const sources=['content','assets','layouts','static','data','i18n','archetypes','config','themes','module','tests','tools','resources','.agents','.git','.codex','.aws'];
  for(const settings of [config,...Object.values(config.languages||{})]) {
    for(const key of ['contentdir','assetdir','layoutdir','staticdir','datadir','i18ndir','archetypedir','themesdir','configdir'])
      for(const value of [settings[key]].flat())if(typeof value==='string'&&value)sources.push(value);
    for(const mount of settings.module?.mounts||[])if(mount.source)sources.push(mount.source);
  }
  if(process.env.HUGO_CONFIGDIR)sources.push(process.env.HUGO_CONFIGDIR);
  if(contains(resolved,root)||sources.some(value=>{
    const source=resolvedPath(path.resolve(root,value));return contains(source,resolved)||contains(resolved,source);
  })||['hugo.toml','hugo.yaml','hugo.yml','hugo.json','config.toml','config.yaml','config.yml','config.json'].some(file=>fs.existsSync(path.join(destination,file))))
    throw usageError('Build destination must not contain site source.');
  for(const mount of config.module?.mounts||[])checkStaticColumns(root,mount);
  const args=['--minify','--noBuildLock','--cleanDestinationDir','--destination',destination];
  if(options.baseURL)args.push('--baseURL',options.baseURL);
  if(options.templateMetrics)args.push('--templateMetrics');
  return {destination,args};
}
export async function build(options,{render=hugo,index=execute,prepare=prepareTools,executable=toolExecutable,selection=searchSelection,configuration=readHugoConfig}={}) {
  buildArguments(options);
  const {destination,args}=buildArguments(options,process.cwd(),await configuration());
  const status=await render(args);
  if(status!==0)return status;
  return indexSite(destination,{index,prepare,executable,selection});
}

function searchWorkspace(destination) {
  // Publish by renaming on the same volume, preferably from outside the site.
  const parent=path.dirname(fs.realpathSync(destination));
  try {
    if(fs.statSync(parent).dev===fs.statSync(destination).dev)
      return fs.mkdtempSync(path.join(parent,'.shyc-pagefind-'));
  } catch(error){if(!['EACCES','EPERM','EROFS'].includes(error.code))throw error;}
  return fs.mkdtempSync(path.join(destination,'.shyc-pagefind-'));
}

function stageFiles(destination,site,paths) {
  fs.mkdirSync(site,{recursive:true});
  for(const file of paths) {
    const source=path.join(destination,file),target=path.join(site,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    try {fs.linkSync(source,target);}
    catch(error) {
      if(!['EXDEV','EPERM','EACCES','ENOSYS','ENOTSUP','EMLINK'].includes(error.code))throw error;
      fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);
    }
  }
}

function checkOutputDirectory(output) {
  const existing=fs.lstatSync(output,{throwIfNoEntry:false});
  if(existing&&!existing.isDirectory())throw new Error('Expected a regular Pagefind directory: '+output);
  return existing;
}

function bundleEntries(directory) {
  // Recursive readdir can follow directory links before returning their types.
  const entries=[],directories=[directory];
  for(const parent of directories) {
    for(const item of fs.readdirSync(parent,{withFileTypes:true})) {
      if(item.isDirectory())directories.push(path.join(parent,item.name));
      else if(!item.isFile())throw new Error('Unexpected link or special file in Pagefind output: '+path.join(parent,item.name));
      entries.push(item);
    }
  }
  return entries;
}

function publishIndex(output,fresh,previous) {
  checkOutputDirectory(fresh);
  const entry=path.join(fresh,'pagefind-entry.json');
  const languages=fs.lstatSync(entry,{throwIfNoEntry:false})?.isFile()&&JSON.parse(fs.readFileSync(entry,'utf8'))?.languages;
  if(!languages||typeof languages!=='object'||Array.isArray(languages))
    throw new Error('Pagefind did not produce a valid search entry.');
  bundleEntries(fresh);
  if(!checkOutputDirectory(output))return fs.renameSync(fresh,output);
  // Move first so a concurrent writer cannot add files to the old path after
  // the scan and lose them during cleanup. Only new files replace old ones.
  fs.renameSync(output,previous);
  try {
    checkOutputDirectory(previous);
    const extras=[];
    for(const item of bundleEntries(previous)) {
      const name=path.relative(previous,path.join(item.parentPath,item.name));
      const target=path.join(fresh,name);
      if(item.isDirectory())fs.mkdirSync(target,{recursive:true});
      else if(!fs.lstatSync(target,{throwIfNoEntry:false})?.isFile())extras.push(name);
    }
    stageFiles(previous,fresh,extras);
    fs.renameSync(fresh,output);
  } catch(error) {
    try {fs.renameSync(previous,output);}
    catch(rollback) {
      throw new AggregateError([error,rollback],
        `Pagefind publication failed (${error.message}). Rollback failed (${rollback.message}). Recover the previous bundle from ${previous}`);
    }
    throw error;
  }
  fs.rmSync(previous,{recursive:true,force:true});
}

export async function indexSite(destination,{index=execute,prepare=prepareTools,executable=toolExecutable,selection=searchSelection,previewSession}={}) {
  const search=await selection(destination,previewSession);
  if(!search)return 0;
  // The Hugo-to-indexer handoff is build input, not a public site resource.
  fs.rmSync(path.join(destination,'site/search-index.json'),{force:true});
  const output=path.resolve(destination,'pagefind');
  if(search.glob) {
    checkOutputDirectory(output);
    await prepare(['pagefind']);
  }
  const {paths,additional,glob}=search,work=searchWorkspace(destination);
  const fresh=path.join(work,'output'),previous=path.join(work,'previous');
  try {
    if(glob) {
      const {env,config}=pagefindOptions(search);
      const site=paths?path.join(work,'input'):destination;
      if(paths)stageFiles(destination,site,paths);
      let status;
      if(additional) {
        const inputs=[{path:site,glob}];
        for(const input of additional) {
          const other=path.join(work,'candidates-'+inputs.length);
          stageFiles(destination,other,input.paths);
          inputs.push({path:other,glob:input.glob});
        }
        status=await index(executable('pagefind'),['--service'],{cwd:work,env,
          interact:child=>indexDirectories(child,inputs,fresh,config)});
      } else {
        fs.writeFileSync(path.join(work,'pagefind.json'),JSON.stringify({site,output_path:fresh,glob,...config}));
        status=await index(executable('pagefind'),[],{cwd:work,env});
      }
      if(status!==0)return status;
    } else {
      fs.mkdirSync(fresh,{recursive:true});
      fs.writeFileSync(path.join(fresh,'pagefind-entry.json'),JSON.stringify({languages:{}}));
    }
    publishIndex(output,fresh,previous);
    return 0;
  } finally {
    // Leave the old bundle recoverable if the filesystem also refused rollback.
    if(!fs.existsSync(previous))fs.rmSync(work,{recursive:true,force:true});
  }
}
