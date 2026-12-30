import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {referenceSiteEnvironment,setSearchSource} from '../fixtures/site.mjs';
import {loadDependency} from '../../../_shared/dependencies.mjs';
import {createStaticSiteServer} from '../../../check/browser/_shared/server.mjs';
import {loadChromium} from '../../../_shared/browser/runtime.mjs';

function checkFragments(output,limit) {
  const bundle=path.join(output,'pagefind');
  const {languages}=JSON.parse(fs.readFileSync(path.join(bundle,'pagefind-entry.json'),'utf8'));
  assert.deepEqual(Object.keys(languages).sort(),['ar','en','zh']);
  const fragments=fs.readdirSync(path.join(bundle,'fragment')).filter(file=>file.endsWith('.pf_fragment'));
  for(const [lang,{page_count}] of Object.entries(languages)) {
    const count=fragments.filter(file=>file.startsWith(lang+'_')).length;
    assert.ok(limit===0?count===page_count:count>0&&count<=limit,
      `${lang}: ${count} fragments for ${page_count} pages with max_fragments=${limit}`);
  }
  return languages;
}

test('reference search: isolated assets, CSP, live results, history, languages and subdirectory',async()=>{
  const parent=path.join(os.tmpdir(),'swaw/shycomet/search-tests');fs.mkdirSync(parent,{recursive:true});
  const work=fs.mkdtempSync(path.join(parent,'run-')),output=path.join(work,'site');
  let server,browser;
  try {
    const assets=path.join(work,'assets');fs.cpSync('assets',assets,{recursive:true});
    const settingsFile=path.join(assets,'deploy/settings.toml'),toml=loadDependency('@iarna/toml');
    const settings=toml.parse(fs.readFileSync(settingsFile,'utf8'));
    const setLimit=limit=>fs.writeFileSync(settingsFile,toml.stringify({...settings,
      pagefind:limit===undefined?undefined:{max_fragments:limit}}));
    const content=path.join(work,'content');fs.cpSync('content',content,{recursive:true});
    const unlisted=path.join(content,'search/_index.md');
    fs.writeFileSync(unlisted,fs.readFileSync(unlisted,'utf8').replace('outputs: [HTML]','outputs: [HTML]\nbuild: {list: never}'));
    const env={...referenceSiteEnvironment(work),HUGO_ASSETDIR:assets,HUGO_CONTENTDIR:content};
    delete env.PAGEFIND_MAX_FRAGMENTS;
    setLimit(0);
    const build=spawnSync(process.execPath,['.agents/shyc/tasks/build/entry.mjs','--destination',output,'--baseURL','http://localhost/sub/'],
      {env:{...env,HUGO_SERVICES_RSS_LIMIT:'1',PAGEFIND_MAX_FRAGMENTS:'1'},encoding:'utf8',windowsHide:true});
    assert.equal(build.status,0,build.stdout+build.stderr);
    const feed=fs.readFileSync(path.join(output,'zh/index.xml'),'utf8');
    assert.equal([...feed.matchAll(/<item>/g)].length,1,'The search results must extend past the single feed entry.');
    checkFragments(output,1);
    assert(!fs.existsSync(path.join(output,'site/search-index.json')));
    for(const relative of fs.readdirSync(output,{recursive:true}).filter(file=>file.endsWith('.html'))){
      assert(!fs.readFileSync(path.join(output,relative),'utf8').includes('data-pagefind-'));
    }
    server=await createStaticSiteServer(output);await server.start();
    const chromium=loadChromium();browser=await chromium.launch({headless:true,executablePath:chromium.executablePath()});
    const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),base=server.getBaseUrl();
    const errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
    await page.goto(base+'/sub/zh/p/glossary/');
    // The two scroll containers reserve different gutters. Compare the reading area.
    const originalWidth=(await page.locator('#main').boundingBox()).width;
    const headingColor=await page.locator('article.prose h2').first().evaluate(el=>getComputedStyle(el).color);
    assert.equal(requests.some(url=>/pagefind|\/search\//.test(url)),false);
    const normal=await context.request.get(base+'/sub/zh/p/glossary/');
    assert(!normal.headers()['content-security-policy'].includes('wasm-unsafe-eval'));
    await page.locator('[data-root-href$="/search/"]').click();
    const input=page.locator('[data-search-input]');await input.waitFor();
    assert.equal(await input.count(),1);
    assert.equal(new URL(page.url()).search,'');
    const borders=await input.evaluate(field=>{
      const rail=field.closest('[data-root-navigation]'),probe=field.cloneNode();
      rail.prepend(probe);
      const values=['none','2px dashed #9c334f'].map(value=>{
        probe.style.setProperty('--list-header-border',value);
        return getComputedStyle(probe).borderBottomWidth;
      });
      probe.remove();
      return values;
    });
    assert.deepEqual(borders,['1px','1px'],'A search field in the first navigation slot keeps its own border.');
    const historyLength=await page.evaluate(()=>history.length);
    assert.equal((await page.locator('#main').boundingBox()).width,originalWidth);
    const main=page.locator('#main');
    assert.equal(await main.getByRole('heading',{level:1,name:'搜索'}).count(),1);
    const status=main.getByRole('status');
    assert.equal((await status.boundingBox()).y,(await main.boundingBox()).y,'Search status occupies the first line.');
    await input.fill('配置');await page.locator('.search-result').first().waitFor();
    assert.equal(new URL(page.url()).search,'');
    assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('q'),'配置');
    assert.equal(await page.evaluate(()=>history.length),historyLength);
    const first=page.locator('.search-result a').first();
    assert.equal(await first.evaluate(e=>getComputedStyle(e).fontWeight),'700');
    assert.equal(await first.locator('.search-result-title').evaluate(e=>getComputedStyle(e).color),headingColor);
    assert.equal(await first.locator('.search-excerpt').evaluate(e=>getComputedStyle(e).marginBlockStart),'0px');
    await first.hover();
    const resultHover=await first.evaluate(e=>({background:getComputedStyle(e,'::before').backgroundColor,ring:getComputedStyle(e,'::before').boxShadow,decoration:getComputedStyle(e).textDecorationLine}));
    const rootItem=page.locator('[data-root-navigation] a.item-control').first();
    await rootItem.hover();
    const rootHover=await rootItem.evaluate(e=>({background:getComputedStyle(e,'::before').backgroundColor,ring:getComputedStyle(e,'::before').boxShadow}));
    assert.equal(resultHover.background,rootHover.background);
    assert.equal(resultHover.ring,rootHover.ring);
    assert.equal(resultHover.decoration,'none');
    assert.equal(await page.locator('.search-result').count(),15);
    const more=page.locator('.search-more');
    await more.hover();
    assert.ok(await more.evaluate(button=>{
      const label=button.querySelector('.item-title');
      return label?.textContent.trim()&&getComputedStyle(button).isolation==='isolate'
        &&Number(getComputedStyle(button,'::before').zIndex)<0;
    }),'The hover background must stay behind the button label.');
    await more.click();
    await page.waitForFunction(()=>document.querySelectorAll('.search-result').length>15);
    assert(!await page.locator('.search-result a[href*="/_res/"]').count());
    assert(!await page.locator('.search-result a[href*="/powered-by/"]').count());
    await input.press('Escape');await page.waitForURL('**/sub/zh/p/glossary/');
    await page.locator('[data-root-href$="/search/"]').click();await input.waitFor();
    assert.equal(await input.inputValue(),'配置');
    assert.deepEqual(await input.evaluate(e=>[document.activeElement===e,e.selectionStart,e.selectionEnd]),[true,0,2]);
    await first.waitFor();
    await input.evaluate(e=>e.blur());await page.waitForURL('**/sub/zh/p/glossary/');
    await page.locator('[data-root-href$="/search/"]').click();await first.waitFor();
    await first.click();await page.waitForURL(url=>!url.pathname.endsWith('/search/'));
    assert.notEqual(new URL(page.url()).pathname,'/sub/zh/');
    await page.goto(base+'/sub/');
    assert.equal(await page.locator('[data-root-href$="/search/"],[data-search-input]').count(),0);
    for(const [lang,query] of [['en','Hugo'],['ar','المقال']]){
      const prefix=lang==='en'?'':lang+'/';
      await page.goto(base+'/sub/'+prefix+'search/');
      assert.equal(await input.count(),1);
      assert.equal(await input.evaluate(field=>!!field.closest('[data-root-navigation]')&&document.activeElement===field),true);
      assert.equal(await input.inputValue(),'');
      await input.fill(query);await first.waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'),lang);
      const links=await page.locator('.search-result a').evaluateAll(nodes=>nodes.map(n=>n.pathname));
      assert(links.every(link=>link.startsWith('/sub/'+prefix)));
    }
    await page.goto(base+'/sub/zh/search/');await input.fill('zzzz_no_matching_page_1298');
    await page.waitForFunction(()=>document.querySelector('.search-status').textContent==='没有找到结果。');
    await input.fill('build');await first.waitFor();
    const excerpts=await page.locator('.search-excerpt').allTextContents();
    assert(excerpts.some(text=>text.includes('<build>')));
    assert(!excerpts.some(text=>text.includes('&lt;build&gt;')));
    await input.fill('配置');await first.waitFor();
    await page.setViewportSize({width:390,height:844});
    assert((await page.locator('.page-content').boundingBox()).width<=390);
    await page.goto(base+'/sub/zh/search/#q=配置&keep=value');
    await first.waitFor();assert.equal(await input.inputValue(),'配置');
    await page.reload();await first.waitFor();assert.equal(await input.inputValue(),'配置');
    const requestCount=requests.length;
    await page.evaluate(()=>{location.hash='q=Hugo&keep=value';});
    await page.waitForFunction(()=>document.querySelector('[data-search-input]').value==='Hugo');
    await first.waitFor();
    await page.goBack();
    await page.waitForFunction(()=>document.querySelector('[data-search-input]').value==='配置');
    await first.waitFor();
    await input.fill('中文 العربية + & # = /');await input.press('Enter');
    assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('q'),'中文 العربية + & # = /');
    await page.reload();assert.equal(await input.inputValue(),'中文 العربية + & # = /');
    await input.fill('');await input.press('Enter');
    assert.equal(new URL(page.url()).hash,'#keep=value');
    assert.equal(await page.locator('.search-result').count(),0);
    assert(!requests.slice(requestCount).some(url=>new URL(url).searchParams.has('q')));
    await page.goto(base+'/sub/zh/search/?q=配置');
    assert.equal(await input.inputValue(),'');
    assert.equal(await page.locator('.search-result').count(),0);
    assert.deepEqual(errors,[]);
    await context.close();
    const missingLanguage=await browser.newPage();
    const languageRequests=[];missingLanguage.on('request',r=>languageRequests.push(r.url()));
    await missingLanguage.route('**/pagefind-entry.json',route=>route.fulfill({json:{languages:{zh:{page_count:23}}}}));
    await missingLanguage.goto(base+'/sub/ar/search/#q=Hugo');
    await missingLanguage.waitForFunction(()=>document.querySelector('.search-status').textContent==='لا توجد نتائج.');
    assert.equal(await missingLanguage.locator('.search-result').count(),0);
    assert(!languageRequests.some(url=>url.endsWith('/pagefind.js')));
    await missingLanguage.close();
    const escapedPage=await browser.newPage();
    await escapedPage.route('**/pagefind/pagefind.js',route=>route.fulfill({contentType:'text/javascript',body:
      'export async function search(){return {results:[{data:async()=>({url:"/sub/zh/p/glossary/",meta:{title:"test"},plain_excerpt:"&lt;img src=x onerror=alert(1)&gt; &amp;lt;literal&amp;gt;"})}]}}'}));
    await escapedPage.goto(base+'/sub/zh/search/#q=test');
    await escapedPage.locator('.search-result').first().waitFor();
    assert.equal(await escapedPage.locator('.search-excerpt').textContent(),'<img src=x onerror=alert(1)> &lt;literal&gt;');
    assert.equal(await escapedPage.locator('.search-excerpt img').count(),0);
    await escapedPage.close();
    const narrow=await browser.newPage({viewport:{width:390,height:844}});
    await narrow.addInitScript(()=>document.addEventListener('readystatechange',()=>{
      document.querySelector('main').prepend(document.querySelector('[data-search-input]'));
    },{once:true}));
    await narrow.goto(base+'/sub/zh/search/#q=配置');
    await narrow.locator('.search-result').first().waitFor();
    assert.ok(await narrow.locator('main [data-search-input]').evaluate(input=>{
      const box=input.getBoundingClientRect();
      return input===document.activeElement&&box.left>=0&&box.right<=innerWidth;
    }),'Search must bring the focused input column into view.');
    await narrow.close();
    for(const mode of ['supported','unsupported','throws']) {
      const keyboardPage=await browser.newPage();
      const keyboardErrors=[];keyboardPage.on('pageerror',e=>keyboardErrors.push(e.message));
      await keyboardPage.addInitScript(mode=>{
        Object.defineProperty(navigator,'virtualKeyboard',{configurable:true,value:mode==='unsupported'?undefined:{show(){
          window.keyboardFocused=document.activeElement?.matches('[data-search-input]');
          if(mode==='throws')throw new Error('Keyboard unavailable');
        }}});
      },mode);
      await keyboardPage.goto(base+'/sub/zh/search/#q=配置');
      await keyboardPage.locator('.search-result').first().waitFor();
      if(mode!=='unsupported')assert.equal(await keyboardPage.evaluate(()=>window.keyboardFocused),true);
      assert.deepEqual(keyboardErrors,[]);
      await keyboardPage.close();
    }
    setSearchSource(content,['p/','search/**/*.html']);
    setLimit(1);
    const selected=spawnSync(process.execPath,['.agents/shyc/tasks/build/entry.mjs','--destination',path.join(work,'selector-site')],
      {env,encoding:'utf8',windowsHide:true});
    assert.equal(selected.status,0,selected.stdout+selected.stderr);
    const selectedLanguages=checkFragments(path.join(work,'selector-site'),1);
    assert(!fs.existsSync(path.join(work,'selector-site/site/search-index.json')));
    setSearchSource(content,'**/*.html');
    const globbed=spawnSync(process.execPath,['.agents/shyc/tasks/build/entry.mjs','--destination',path.join(work,'glob-site')],
      {env:{...env,PAGEFIND_MAX_FRAGMENTS:'0'},encoding:'utf8',windowsHide:true});
    assert.equal(globbed.status,0,globbed.stdout+globbed.stderr);
    const recursiveLanguages=checkFragments(path.join(work,'glob-site'),0);
    assert.ok(recursiveLanguages.en.page_count>selectedLanguages.en.page_count,
      'A recursive search must also include English pages outside p/ and search/.');
    setSearchSource(content,{layout:'fixture-empty'});
    setLimit();
    const empty=spawnSync(process.execPath,['.agents/shyc/tasks/build/entry.mjs','--destination',output,'--baseURL','http://localhost/sub/'],
      {env,encoding:'utf8',windowsHide:true});
    assert.equal(empty.status,0,empty.stdout+empty.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(output,'pagefind/pagefind-entry.json'),'utf8')),{languages:{}});
    assert(!fs.existsSync(path.join(output,'pagefind/pagefind.js')));
    const emptyPage=await browser.newPage();
    await emptyPage.goto(base+'/sub/zh/search/#q=Hugo');
    await emptyPage.waitForFunction(()=>document.querySelector('.search-status').textContent==='没有找到结果。');
    assert.equal(await emptyPage.locator('.search-result').count(),0);await emptyPage.close();
  } finally {
    await browser?.close();await server?.stop();
    assert.equal(path.dirname(fs.realpathSync(work)),fs.realpathSync(parent));fs.rmSync(work,{recursive:true,force:true});
  }
});
