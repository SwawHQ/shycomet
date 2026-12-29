import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {referenceSiteEnvironment,fixtureSiteMounts,writeDelivery,fixtureDelivery,serviceWorkerPolicy} from '../fixtures/site.mjs';
import {toolExecutable} from '../../../_shared/tools/operations.mjs';
import {runScenarioSuite} from '../../../check/browser/_shared/suite.mjs';
import {missingResources} from '../../../check/browser/pwa/_shared/resources.mjs';
import {active,cacheScope,waitForState} from '../../../check/browser/pwa/_shared/state.mjs';
import {version} from '../../../check/browser/pwa/_shared/update.mjs';

const root=fileURLToPath(new URL('../../../../../../',import.meta.url));
const first='v20261010000001',next='v20261010000002';

function build(work,destination,site,revision,mode='enable') {
  const assets=path.join(work,'assets'),config=path.join(work,'fixture.toml');
  // Use both asset policies under each deployment path. CSS keeps the versioned default.
  const routes=`\n[[routes]]\npath = "/${site}/js/*"\nsw.bucket = "fingerprinted"\n[[routes]]\npath = "/${site}/sw-version.json"\nsw.bucket = "off"\n`;
  writeDelivery(assets,fixtureDelivery(serviceWorkerPolicy(mode))+routes);
  fs.writeFileSync(config,fixtureSiteMounts+'[[module.mounts]]\nsource = '+JSON.stringify(assets.replaceAll('\\','/'))+
    '\ntarget = "assets"\n[params.build]\nversion = "'+revision+'"\n');
  const result=spawnSync(toolExecutable('hugo'),['--minify','--noBuildLock','--config','hugo.toml,'+config,
    '--baseURL','https://scope.invalid/'+site+'/','--destination',destination],{cwd:root,env:referenceSiteEnvironment(work),encoding:'utf8',timeout:60000});
  assert.ifError(result.error);assert.equal(result.status,0,result.stdout+result.stderr);
}

async function reload(page,expected) {
  const response=await page.reload({waitUntil:'load'});
  assert.ok(response?.ok()&&response.fromServiceWorker(),'Expected a controlled navigation to '+page.url());
  assert.equal(await version(page),expected);
}

async function prime(page,scope) {
  await page.goto(scope+'powered-by/');
  assert.equal((await active(page)).scope,scope);
  await reload(page,first);
  const names=cacheScope(scope);
  const [script,style]=await page.evaluate(()=>[
    document.querySelector('script[src]').src,document.querySelector('link[rel="stylesheet"]').href]);
  const resources=[
    {url:page.url(),cache:names.navigation+first},{url:names.versionURL,cache:names.state},
    {url:script,cache:names.fingerprint},{url:style,cache:names.versioned+first}
  ];
  await waitForState(async()=>!(await missingResources(page,resources)).length,10000,'Expected the four scoped caches under '+scope);
  return resources;
}

test('same-origin sites retain independent offline content through updates and disable',{timeout:90000},async t=>{
  const parent=path.join(fs.realpathSync.native(os.tmpdir()),'swaw/shycomet/browser-scope');
  fs.mkdirSync(parent,{recursive:true});
  const work=fs.mkdtempSync(path.join(parent,'pair-')),directory=path.join(work,'public');
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync.native(work)),parent);fs.rmSync(work,{recursive:true,force:true});});
  const current=path.join(directory,'a'),upgrade=path.join(work,'upgrade'),disable=path.join(work,'disable');
  build(work,current,'a',first);
  build(work,path.join(directory,'b'),'b',first);
  build(work,upgrade,'a',next);
  build(work,disable,'a',next,'disable');
  fs.writeFileSync(path.join(directory,'index.html'),'<!doctype html>');
  const result=await runScenarioSuite({primaryBuildDir:directory,outputDir:path.join(work,'report'),timeout:10000,
    scenarios:[{id:'scope-isolation',kind:'single',async run({context,page:a,baseUrl}){
      const b=await context.newPage(),scopeA=baseUrl+'/a/',scopeB=baseUrl+'/b/';
      const resourcesA=await prime(a,scopeA),resourcesB=await prime(b,scopeB);
      assert.deepEqual(await missingResources(a,resourcesA),[],'Installing B must retain the cached content of A at the same version.');
      await context.setOffline(true);
      await reload(a,first);await reload(b,first);
      await context.setOffline(false);

      fs.cpSync(upgrade,current,{recursive:true});
      // Make the next navigation eligible for a content check in A only.
      await context.serviceWorkers().find(worker=>worker.url()===scopeA+'sw.js').evaluate(()=>{
        const now=Date.now.bind(Date);Date.now=()=>now()-24*60*60*1000;
      });
      await a.reload();
      await waitForState(()=>a.evaluate(async()=>!await caches.match(location.href)),10000,'A must retire its old page.');
      assert.deepEqual(await missingResources(b,resourcesB),[],'Updating A must preserve the cached content of B at the previous version.');
      await reload(a,next);

      fs.cpSync(disable,current,{recursive:true});
      const names=cacheScope(scopeA),navigationCache=names.navigation+next;
      assert.deepEqual(await missingResources(a,[{url:a.url(),cache:navigationCache}]),[],'The new page of A must be cached before disable.');
      await a.evaluate(async()=>{
        window.previousController=navigator.serviceWorker.controller;
        await (await navigator.serviceWorker.getRegistration()).update();
      });
      await waitForState(()=>a.evaluate(()=>navigator.serviceWorker.controller!==window.previousController
        &&navigator.serviceWorker.controller?.state==='activated'),10000,'The disable worker must control A.');
      assert.deepEqual(await a.evaluate(async prefix=>(await caches.keys()).filter(key=>key.startsWith(prefix)),names.prefix),
        [],'The disable worker must clear A.');
      assert.deepEqual(await missingResources(b,resourcesB),[],'The disable worker must preserve B.');
      // Recreate A's navigation cache to wait for the page manager's own cleanup.
      await a.evaluate(name=>caches.open(name).then(cache=>cache.put(location.href,new Response('probe'))),navigationCache);
      await a.reload();
      await waitForState(()=>a.evaluate(async()=>!await navigator.serviceWorker.getRegistration()&&!await caches.match(location.href)),
        10000,'The disable manager must unregister A and clear its cache.');
      assert.equal((await active(b)).scope,scopeB);
      assert.deepEqual(await missingResources(b,resourcesB),[],'The disable manager must preserve B.');
      await context.setOffline(true);
      await reload(b,first);
    }}]});
  assert.equal(result.totals.passed,1,result.scenarios[0].message);
});
