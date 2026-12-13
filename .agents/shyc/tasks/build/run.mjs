import path from 'node:path';
import fs from 'node:fs';
import {run as hugo} from '../base/hugo/run.mjs';
import {prepareTools} from '../_shared/tools/selection.mjs';
import {toolExecutable} from '../_shared/tools/operations.mjs';
import {execute} from '../_shared/tools/process.mjs';
import {searchSelection} from './search.mjs';
import {indexDirectories} from './pagefind.mjs';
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
  const args=['--minify','--noBuildLock','--cleanDestinationDir','--destination',destination];
  if(options.baseURL)args.push('--baseURL',options.baseURL);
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

// Only discard known Pagefind outputs. A site may also publish its own files here.
function generatedFile(name) {
  return /^pagefind(?:-entry\.json|(?:-worker|-highlight)?\.js|-(?:component-|modular-)?ui\.(?:css|js)|\.[^/]+\.pf_meta)$/.test(name)
    ||/^wasm\.[^/]+\.pagefind$/.test(name)
    ||/^playground\/(?:index\.html|pagefind-playground\.(?:css|js))$/.test(name)
    ||/^(fragment|index|filter)\/[^/]+\.pf_\1$/.test(name);
}

function checkOutputDirectory(output) {
  const existing=fs.lstatSync(output,{throwIfNoEntry:false});
  if(existing&&!existing.isDirectory())throw new Error('Expected a regular Pagefind directory: '+output);
  return existing;
}

function publishIndex(output,fresh,previous) {
  const entry=path.join(fresh,'pagefind-entry.json');
  const languages=fs.lstatSync(entry,{throwIfNoEntry:false})?.isFile()&&JSON.parse(fs.readFileSync(entry,'utf8'))?.languages;
  if(!languages||typeof languages!=='object'||Array.isArray(languages))
    throw new Error('Pagefind did not produce a valid search entry.');
  if(!checkOutputDirectory(output))return fs.renameSync(fresh,output);
  const managed=fs.lstatSync(path.join(output,'pagefind-entry.json'),{throwIfNoEntry:false})?.isFile();
  const extras=[];
  for(const item of fs.readdirSync(output,{recursive:true,withFileTypes:true})) {
    const file=path.join(item.parentPath,item.name),name=path.relative(output,file).split(path.sep).join('/');
    if(item.isDirectory()) {
      if(!managed||!['fragment','index','filter','playground'].includes(name))fs.mkdirSync(path.join(fresh,name),{recursive:true});
      continue;
    }
    if(!item.isFile())throw new Error('Unexpected link or special file in Pagefind output: '+file);
    // Without an entry, replace only known Pagefind files supplied by the new bundle.
    if(generatedFile(name)&&(managed||fs.existsSync(path.join(fresh,name))))continue;
    extras.push(name);
  }
  stageFiles(output,fresh,extras);
  fs.renameSync(output,previous);
  try {fs.renameSync(fresh,output);}
  catch(error){fs.renameSync(previous,output);throw error;}
  fs.rmSync(previous,{recursive:true,force:true});
}

export async function indexSite(destination,{index=execute,prepare=prepareTools,executable=toolExecutable,selection=searchSelection}={}) {
  const search=selection(destination);
  if(!search)return 0;
  // The Hugo-to-indexer handoff is build input, not a public site resource.
  fs.rmSync(path.join(destination,'site/search-index.json'),{force:true});
  const output=path.resolve(destination,'pagefind');
  if(search.glob) {
    checkOutputDirectory(output);
    await prepare(['pagefind']);
  }
  const {paths,additional,...settings}=search,work=searchWorkspace(destination);
  const fresh=path.join(work,'output'),previous=path.join(work,'previous');
  try {
    if(search.glob) {
      const site=paths?path.join(work,'input'):destination;
      if(paths)stageFiles(destination,site,paths);
      let status;
      if(additional) {
        const other=path.join(work,'candidates');
        fs.mkdirSync(other);
        stageFiles(destination,other,additional.paths);
        const inputs=[{path:site,glob:settings.glob},{path:other,glob:additional.glob}];
        status=await index(executable('pagefind'),['--service'],{cwd:work,
          interact:child=>indexDirectories(child,inputs,fresh,settings)});
      } else {
        const config={site,output_path:fresh,...settings};
        fs.writeFileSync(path.join(work,'pagefind.json'),JSON.stringify(config));
        status=await index(executable('pagefind'),[],{cwd:work});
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
