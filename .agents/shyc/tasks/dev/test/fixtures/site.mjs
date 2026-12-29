import path from 'node:path';
import fs from 'node:fs';
import {hugoEnvironment} from '../../../base/hugo/run.mjs';
import {loadDependency} from '../../../_shared/dependencies.mjs';
import {parseFrontMatter,splitFrontMatter} from '../../../_shared/parsers.mjs';

export const fixtureSiteMounts='\n[[module.mounts]]\nsource = "assets"\ntarget = "assets"\n'+
  '[[module.mounts]]\nsource = "layouts/_shortcodes"\ntarget = "layouts/_shortcodes"\n';
export function fixtureSiteFiles(directory) {
  fs.cpSync(new URL('../../../../../../i18n/',import.meta.url),path.join(directory,'i18n'),{recursive:true});
  fs.mkdirSync(path.join(directory,'content'),{recursive:true});
  const siteAssets=path.join(directory,'assets/site');
  fs.mkdirSync(siteAssets,{recursive:true});
  fs.cpSync(new URL('../../../../../../assets/deploy/',import.meta.url),path.join(directory,'assets/deploy'),{recursive:true});
  for(const file of ['favicon.ico','favicon.link.svg','apple-touch-icon.png','pwa-192.png','pwa-256.png','pwa-512.png'])
    fs.copyFileSync(new URL('../../../../../../assets/site/'+file,import.meta.url),path.join(siteAssets,file));
}

export function fixtureSitePages(directory,names) {
  for(const name of names)
    fs.cpSync(new URL('../../../../../../content/'+name+'/',import.meta.url),path.join(directory,'content',name),{recursive:true});
}

// A standalone diagnostics page can have a custom URL and no child sample.
export function panelPage(url,suffix='') {
  return fs.readFileSync(new URL('../../../../../../content/powered-by/_index'+suffix+'.md',import.meta.url),'utf8')
    .replace(/^outputs:.*$/m,'url: '+url)
    .replace(/^\[.*\]\(ink\/\)$/m,'');
}

export function setRefs(file,refs) {
  const {format,header,body}=splitFrontMatter(fs.readFileSync(file,'utf8'));
  if(format!=='yaml')throw new Error('Expected YAML front matter in '+file);
  const doc=loadDependency('yaml').parseDocument(header);
  if(doc.errors.length)throw doc.errors[0];
  if(refs===undefined)doc.deleteIn(['params','refs']);
  else doc.setIn(['params','refs'],refs);
  fs.writeFileSync(file,'---\n'+doc.toString()+'---'+body);
}

export function setSearchSource(content,source,suffixes=['','.zh','.ar']) {
  for(const suffix of suffixes) {
    const file=path.join(content,'search','_index'+suffix+'.md');
    const text=fs.readFileSync(file,'utf8'),page=parseFrontMatter(text);
    page.params.index.source=source;
    fs.writeFileSync(file,JSON.stringify(page)+splitFrontMatter(text).body);
  }
}

export function fixtureDelivery(...tables) {
  const toml=loadDependency('@iarna/toml');
  const source=file=>toml.parse(fs.readFileSync(new URL('../../../../../../'+file,import.meta.url),'utf8'));
  const settings=source('assets/deploy/settings.toml'),policy=source('module/assets/deploy/policy.toml');
  return toml.stringify(Object.assign({...policy,...settings,prefetch:{...settings.prefetch,...policy.prefetch}},
    ...tables.map(table=>toml.parse(table??''))));
}

export function writeDelivery(assets,text) {
  const toml=loadDependency('@iarna/toml');
  const {platform,redirects,sw,prefetch,pagefind,...policy}=toml.parse(text);
  const settings={platform,sw,pagefind};
  if (prefetch && typeof prefetch === 'object') {
    const {enabled,...rules}=prefetch;
    settings.prefetch=enabled===undefined?{}:{enabled};
    policy.prefetch=rules;
  } else if (prefetch!==undefined) policy.prefetch=prefetch;
  const dir=path.join(assets,"deploy");fs.mkdirSync(dir,{recursive:true});
  for(const [name,value] of Object.entries({settings,policy,redirects:redirects===undefined?{}:{redirects}}))
    fs.writeFileSync(path.join(dir,name+".toml"),toml.stringify(value));
}

export function previewWorkspace(source) {
  for (const name of ['go.mod','go.sum','hugo.work']) {
    fs.copyFileSync(new URL('../../../../../../'+name,import.meta.url),path.join(source,name));
  }
}

export function fixtureEnvironment(work) {
  return hugoEnvironment({...process.env,
    HUGO_CACHEDIR:path.join(work,'cache'),
    HUGO_RESOURCEDIR:path.join(work,'resources'),
    GIT_OPTIONAL_LOCKS:'0'
  });
}

export function referenceSiteEnvironment(work) {
  return {...fixtureEnvironment(work),HUGO_MODULE_WORKSPACE:'hugo.work'};
}

export function serviceWorkerPolicy(mode,contentCheckInterval=5) {
  return '[sw]\nmode = '+JSON.stringify(mode)+'\ncontent_check_interval = '+contentCheckInterval+'\n';
}

export function directoryPage(title,fields='',params='') {
  return '---\ntitle: '+title+'\nlayout: page-collection-directory\n'+fields+
    '\nparams:\n  slots: [breadcrumb]\n'+params.replace(/^/gm,'  ')+
    '\ncascade:\n  - target: {kind: page}\n    layout: page-article-rss\n    params:\n      slots: [breadcrumb, meta]\n  - target: {kind: section}\n    layout: page-collection-directory\n    params:\n      slots: [breadcrumb]\n---\n';
}

export function fixtureContentDirectory(content) {
  for(const suffix of ['','.zh','.ar']) {
    fs.mkdirSync(path.join(content,'d'),{recursive:true});
    fs.writeFileSync(path.join(content,'d','_index'+suffix+'.md'),directoryPage('Content'));
    const all=path.join(content,'all','_index'+suffix+'.md');
    fs.mkdirSync(path.dirname(all),{recursive:true});
    fs.writeFileSync(all,'---\ntitle: Discover - All\nlayout: page-collection-directory-all\nparams:\n  aggregate: /d\n  slots: [ breadcrumb ]\n---\n');
  }
}
