import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {cacheScope,waitForState,waiting} from '../_shared/state.mjs';
import {visit,update,version,observe,quiet} from '../_shared/update.mjs';
import {pageResources,missingResources} from '../_shared/resources.mjs';

async function contentBuilds(options) {
  const old=await fs.realpath(options.dir),next=await fs.realpath(options.next);
  assert.notEqual(old,next,'Content checks need two different build directories.');
  const scripts=[],versions=[];
  for(const directory of [old,next]) {
    assert.ok((await fs.stat(path.join(directory,'index.html'))).isFile(),'Both builds must contain index.html.');
    scripts.push(await fs.readFile(path.join(directory,'sw.js')));
    const value=JSON.parse(await fs.readFile(path.join(directory,'sw-version.json'),'utf8'));
    assert.ok(typeof value==='string'&&value.trim(),'Both builds must identify their content version.');
    versions.push(value);
  }
  assert.ok(scripts[0].equals(scripts[1]),'Content updates must retain identical sw.js bytes.');
  assert.notEqual(versions[0],versions[1],'Content updates need different sw-version.json versions.');
  return {old,next,versions};
}

async function cacheState(page,names,urls,resources=[]) {
  const state=await page.evaluate(async({names,urls})=>{
    const keys=await caches.keys(),navigation=keys.filter(key=>key.startsWith(names.navigation));
    const fingerprints=keys.includes(names.fingerprint)
      ?(await (await caches.open(names.fingerprint)).keys()).map(request=>request.url):[];
    const pages=await Promise.all(navigation.map(async key=>({key,
      cached:await Promise.all(urls.map(async url=>Boolean((await caches.match(url,{cacheName:key}))?.ok)))
    })));
    return {keys,fingerprints,pages};
  },{names,urls});
  return {...state,missing:await missingResources(page,resources)};
}

export async function check({page,context=page.context(),server,baseUrl,options}) {
  const pair=await contentBuilds(options),target=new URL(options.page,baseUrl).href,from=new URL(options.from,baseUrl).href;
  assert.notEqual(from,target,'Content checks need two different page paths.');
  const timeout=options.timeout??15000,events=observe(page),extra=[];
  let readerEvents,requests=0,programDirectory,releaseVersion,versionURL;
  const versionGate=new Promise(resolve=>{releaseVersion=resolve;});
  const holdVersion=async route=>{await versionGate;await route.continue();};
  const temporaryParent=path.join(os.tmpdir(),'swaw/shycomet/content-check');
  const onRequest=request=>{if(request.serviceWorker()&&request.url()===versionURL)requests++;};
  try {
    await server.setRoot(pair.old);
    const registration=await visit(page,target,timeout),names=cacheScope(registration.scope);
    versionURL=names.versionURL;
    const before=await version(page);assert.equal(before,pair.versions[0],'The panel must show the initial content version.');
    await visit(page,from,timeout);
    const reader=await context.newPage();extra.push(reader);readerEvents=observe(reader);await visit(reader,target,timeout);
    await reader.evaluate(()=>{
      window.__shycContentController=navigator.serviceWorker.controller;
      window.__shycContentDraft='preserved';
      const input=document.createElement('textarea');input.id='shyc-content-draft';input.value='An unsaved draft';document.body.append(input);
    });
    const resources=await pageResources(page,names,pair.versions[0]);
    const cachesBefore=await waitForState(async()=>{
      const value=await cacheState(page,names,[target,from],resources);
      return value.pages.some(item=>item.key===names.navigation+before&&item.cached.every(Boolean))
        &&value.keys.includes(names.versioned+before)&&!value.missing.length?value:null;
    },timeout,'The old content and resources must enter their configured caches.');
    const burst=await Promise.all([context.newPage(),context.newPage()]);extra.push(...burst);
    const workers=context.serviceWorkers();assert.equal(workers.length,1,'Content checks need one active SW program.');
    await fs.mkdir(temporaryParent,{recursive:true});
    programDirectory=await fs.mkdtemp(path.join(temporaryParent,'program-'));
    await fs.cp(pair.next,programDirectory,{recursive:true});
    await fs.appendFile(path.join(programDirectory,'sw.js'),'\n// Waiting program probe\n');
    await server.setRoot(programDirectory);await update(page,timeout);
    await workers[0].evaluate(()=>{
      // Clock rollback makes one check eligible without guessing the configured interval.
      const now=Date.now.bind(Date);Date.now=()=>now()-24*60*60*1000;
    });
    await context.route(versionURL,holdVersion);
    events.loads=0;readerEvents.loads=0;context.on('request',onRequest);
    await Promise.all([visit(page,from,timeout),visit(burst[0],target,timeout),visit(burst[1],target+'?shyc-content-miss=1',timeout)]);
    assert.equal(await version(burst[0]),before,'Pending content checks must retain the cached page.');
    assert.equal(await version(burst[1]),pair.versions[1],'An uncached page must load from the network while the version request is pending.');
    await waitForState(()=>requests>0,Math.min(timeout,5000),'Navigation must start a content check without the former 15-second delay.');
    assert.equal(requests,1,'Navigations must finish while one shared version request remains pending.');
    releaseVersion();
    const cachesAfter=await waitForState(async()=>{
      const value=await cacheState(page,names,[target,from]),current=pair.versions[1];
      const keys=value.keys.filter(key=>key.startsWith(names.navigation)||key.startsWith(names.versioned));
      return keys.length===2&&keys.includes(names.navigation+current)&&keys.includes(names.versioned+current)?value:null;
    },timeout,'The content check must switch both cache groups and delete old versions.');
    assert.equal(requests,1,'Concurrent navigations must issue only one content-version request.');
    if(cachesBefore.fingerprints.length)assert.ok(cachesAfter.keys.includes(names.fingerprint),'Content changes must preserve the fingerprint cache.');
    for(const url of cachesBefore.fingerprints)assert.ok(cachesAfter.fingerprints.includes(url),'Content changes must retain cached fingerprinted resources.');
    assert.equal(await reader.evaluate(()=>navigator.serviceWorker.controller===window.__shycContentController),true,
      'Content changes must retain the active controller.');
    await waiting(reader,timeout);
    assert.equal(context.serviceWorkers()[0],workers[0],'Content changes must retain the SW program.');
    assert.equal(await reader.evaluate(()=>window.__shycContentDraft),'preserved','Content changes must preserve another tab.');
    assert.equal(await reader.locator('#shyc-content-draft').inputValue(),'An unsaved draft','Content changes must preserve unsaved input.');
    assert.equal(await version(reader),before,'Content changes must not replace the reader document.');
    await visit(page,target,timeout);const after=await version(page);
    assert.equal(after,pair.versions[1],'The next navigation must display the new content.');
    assert.equal(events.loads,2,'Content changes must not add a page reload.');
    assert.equal(readerEvents.loads,0,'Content changes must not reload another tab.');
    assert.equal(requests,1,'Navigations within the check interval must not request the version again.');
    quiet(events);quiet(readerEvents);

    return {page:options.page,from:options.from,before,after,requests,cachesBefore:cachesBefore.keys,cachesAfter:cachesAfter.keys,
      fingerprintedResources:cachesBefore.fingerprints.length,readerPreserved:true,controllerPreserved:true,waitingProgramContentUpdated:true};
  }finally{
    releaseVersion();if(versionURL)await context.unroute(versionURL,holdVersion);
    context.off('request',onRequest);events.stop();readerEvents?.stop();
    await Promise.all(extra.map(tab=>tab.close()));
    if(programDirectory){
      assert.equal(path.dirname(programDirectory),temporaryParent);
      assert.ok(path.basename(programDirectory).startsWith('program-'));
      await fs.rm(programDirectory,{recursive:true,force:true});
    }
  }
}
