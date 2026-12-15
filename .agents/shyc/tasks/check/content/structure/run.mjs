import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {printCheck} from '../../../_shared/cli.mjs';
import {readHugoConfig} from '../../../_shared/hugo.mjs';
import {mountComponents} from '../../../_shared/shycomet.mjs';
import {hugoEnvironment} from '../../../base/hugo/run.mjs';
import {toolExecutable} from '../../../_shared/tools/operations.mjs';
import {execute} from '../../../_shared/tools/process.mjs';
import {pageChecks,siteChecks,verifyAudit} from './audit.mjs';

function configFiles(root) {
  if(process.env.HUGO_CONFIG)return process.env.HUGO_CONFIG;
  for(const name of ['hugo','config']) {
    for(const ext of ['toml','yaml','yml','json']) {
      const file=name+'.'+ext;
      if(fs.existsSync(path.join(root,file)))return file;
    }
  }
  return '';
}

function writeAuditLayouts(root,layouts,config) {
  const result=spawnSync(toolExecutable('hugo'),['config','mounts','--quiet','--noBuildLock',...config],{
    cwd:root,env:hugoEnvironment(),encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,windowsHide:true});
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error(result.stderr.trim()||'Could not resolve Hugo layout mounts.');

  // Standalone templates bypass baseof. Shadow their names in the temporary
  // mount, keeping the original filters on partials, shortcodes and render hooks.
  const names=new Set(['baseof.html','page.html','section.html']);
  function collect(source,target,stat) {
    if(!stat||/(^|\/)(?:_?partials|_?shortcodes|_markup)(\/|$)/i.test(target))return;
    if(stat.isDirectory()) {
      for(const item of fs.readdirSync(source,{withFileTypes:true}))
        collect(path.join(source,item.name),path.posix.join(target,item.name),item);
    } else if(/\.html$/i.test(target))names.add(target);
  }
  const components=mountComponents(result.stdout);
  if(!components.length)throw new Error('Hugo returned no module mounts.');
  for(const {dir,mounts} of components) {
    for(const mount of mounts??[]) {
      const [component,...parts]=mount.target.split(/[\\/]/);
      if(component!=='layouts')continue;
      const source=path.resolve(dir,mount.source);
      collect(source,parts.join('/'),fs.statSync(source,{throwIfNoEntry:false}));
    }
  }
  for(const name of names) {
    const file=path.resolve(layouts,name);
    if(!file.startsWith(layouts+path.sep))throw new Error('Invalid layout target: '+name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,pageChecks);
  }
}

export async function checkStructure(site='.',{buildDrafts=false}={}) {
  const root=fs.realpathSync.native(site);
  const parent=path.join(fs.realpathSync.native(os.tmpdir()),'swaw/shycomet/check-structure');
  const relative=path.relative(root,parent);
  if(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep))
    throw new Error('Use a temporary directory outside the site.');
  fs.mkdirSync(parent,{recursive:true});
  const work=fs.mkdtempSync(path.join(parent,'check-'));
  try {
    const files=configFiles(root);
    const config=files?['--config',files]:[];
    const settings=await readHugoConfig(root,'',config);
    const output=path.join(work,'output'),layouts=path.join(work,'layouts'),overlay=path.join(work,'check.json');
    const marker=randomUUID(),segment='shycstructure'+marker.replaceAll('-','');
    fs.mkdirSync(layouts);
    fs.writeFileSync(path.join(layouts,'robots.txt'),siteChecks(marker));
    writeAuditLayouts(root,layouts,config);

    // Preserve site shortcodes, partial overrides and mounted content. The
    // segment renders only the audit hook and minimal HTML for output path diagnostics.
    const auditMount={source:layouts,target:'layouts'};
    fs.writeFileSync(overlay,JSON.stringify({
      module:{mounts:[auditMount]},
      segments:{[segment]:{includes:[{kind:'robotstxt'},{output:'html'}]}}
    }));
    const args=['--noBuildLock','--cleanDestinationDir=false','--destination',output,'--config',[files,overlay].filter(Boolean).join(','),
      '--renderSegments',segment,'--logLevel','warn'];
    if(buildDrafts)args.push('--buildDrafts');
    // Hugo reads config/ after --config. The overlay establishes a typed
    // mounts list, and the environment preserves the effective site mounts.
    const env=hugoEnvironment({...process.env,HUGO_PUBLISHDIR:output,HUGO_RESOURCEDIR:path.join(work,'resources'),
      // Keep panicOnWarning diagnostics concise if two pages share a target.
      GOTRACEBACK:process.env.GOTRACEBACK??'none',
      // Hugo writes build statistics and JS configuration outside publishDir.
      HUGO_BUILD_BUILDSTATS_ENABLE:'false',HUGO_BUILD_WRITESTATS:'false',HUGO_BUILD_NOJSCONFIGINASSETS:'true',
      HUGO_MODULE_MOUNTS:JSON.stringify([auditMount,...(settings.module?.mounts??[])]),
      HUGO_ENABLEROBOTSTXT:'true',HUGO_DISABLEALIASES:'true',
      HUGO_DISABLEKINDS:(settings.disablekinds??[]).filter(kind=>kind.toLowerCase()!=='robotstxt').join(' ')});
    // --quiet also hides template errors. Only suppress Hugo's build statistics.
    const status=await execute(toolExecutable('hugo'),args,{cwd:root,env,stdio:['ignore','ignore','inherit']});
    if(status!==0)return status;
    verifyAudit(output,marker);
    printCheck('check/content/structure',{});
    return 0;
  } finally {
    fs.rmSync(work,{recursive:true,force:true,maxRetries:3});
  }
}
