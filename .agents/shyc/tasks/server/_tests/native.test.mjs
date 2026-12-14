import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {readHugoConfig} from '../../_shared/hugo.mjs';

function searchManifest(group={source:'**/*.html'}) {
  const groups=JSON.stringify([{root:'/',selector:'article',...group}]);
  return '{{ $groups := transform.Unmarshal `'+groups+'` }}'+
    '{{ $data := dict "base" "http://example.org/" "groups" $groups "previewSession" (os.Getenv "HUGO_SHYC_SEARCH_SESSION") }}'+
    '{{ $url := (resources.FromString "site/search-index.json" (jsonify $data)).RelPermalink }}';
}

test('native dev indexes once, serves edits, skips indexing and retains output',{skip:!process.env.SHYC_TEST_DEV,timeout:90000},async()=>{
  const parent=path.join(os.tmpdir(),'swaw/shycomet/dev-tests');fs.mkdirSync(parent,{recursive:true});
  const root=fs.mkdtempSync(path.join(parent,'site-'));
  const write=(name,text)=>{const file=path.join(root,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
  write('hugo.toml','baseURL = "http://example.org/"\n');
  const home='<!doctype html><html lang="en"><title>Home</title><body><article>{{ range site.RegularPages }}{{ .Title }} {{ .Content }}{{ end }}</article></body></html>';
  write('layouts/home.html',home+searchManifest());
  write('layouts/single.html','<!doctype html><html lang="en"><title>{{ .Title }}</title><body><article>{{ .Content }}</article></body></html>');
  write('content/draft.md','---\ntitle: Draft\ndraft: true\n---\nFirst searchable content.\n');
  const module=new URL('../run.mjs',import.meta.url).href;
  try {
    write('preview.toml','baseURL = "https://preview.test/docs/"\npublishDir = "preview-output"\n');
    // A stopped first pass may have left a script without the index entry.
    write('preview-output/pagefind/pagefind.js','interrupted');
    write('preview-output/pagefind/keep.txt','site file');
    write('config/preview/hugo.toml','baseURL = "https://example.org/preview/"\n');
    write('config/staging/hugo.toml','baseURL = "https://example.org/staging/"\n');
    const configuration=await readHugoConfig(root,'',['--environment','development','--config','preview.toml']);
    assert.equal(configuration.baseurl,'https://preview.test/docs/');
    const scenarios=[
      {pagefind:true,flags:['--quiet'],suffix:'/',retain:true},
      {pagefind:true,flags:['--quiet'],suffix:'/',restart:true},
      {flags:['--config','preview.toml'],suffix:'/docs/',publishDir:'preview-output',pagefind:true},
      {environment:{HUGO_ENVIRONMENT:'preview'},suffix:'/preview/'},
      {environment:{HUGO_ENV:'preview'},suffix:'/preview/'},
      {environment:{HUGO_ENVIRONMENT:'preview',HUGO_ENV:'staging'},suffix:'/preview/'},
      {environment:{HUGO_ENVIRONMENT:'preview'},flags:['--environment','staging'],suffix:'/staging/'},
      {environment:{HUGO_ENVIRONMENT:'preview'},flags:['-e','staging'],suffix:'/staging/'},
      {pagefind:true,suffix:'/',noSearch:'previous'},
      {pagefind:true,suffix:'/',noSearch:'unmarked'},
    ];
    for(const {pagefind=false,flags=[],suffix,environment={},publishDir='public',retain,restart,noSearch} of scenarios) {
      const stale=JSON.stringify({base:'http://example.org/',previewSession:noSearch==='previous'?'previous':undefined,
        groups:[{source:'rss',selector:'article',urls:['/removed/']}]});
      if(noSearch) {
        write('layouts/home.html',home);
        write('public/site/search-index.json',stale);
        write('public/pagefind/keep.txt','site file');
      }
      if(restart) {
        write('layouts/home.html',home+searchManifest({source:{layout:'page-article-rss'},urls:['/draft/']}));
      }
      const reservation=net.createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
      const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
      const code=`import {main} from ${JSON.stringify(module)}; process.on('message',()=>process.emit('SIGINT')); process.argv=[process.execPath,'dev','--port','${port}',...${JSON.stringify(flags)}]; try {await main({pagefind:${pagefind}});} finally {process.disconnect();}`;
      const env={...process.env,PAGEFIND_MAX_FRAGMENTS:'0'};delete env.HUGO_ENVIRONMENT;delete env.HUGO_ENV;
      const child=spawn(process.execPath,['--input-type=module','-e',code],{cwd:root,env:{...env,...environment},stdio:['ignore','pipe','pipe','ipc']});
      let output='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>output+=chunk);
      const exit=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
      const wait=async predicate=>{for(let i=0;i<200;i++){if(await predicate())return;assert.equal(child.exitCode,null,output);await delay(100);}assert.fail(output);};
      const destination=path.join(root,publishDir);
      try {
        const address=`http://localhost:${port}${suffix}`;
        await wait(()=>output.includes(`[shyc] ${address}`));
        if(noSearch) {
          assert.doesNotMatch(output,/Search index ready|Pagefind/i);
          assert.equal(output.includes('without a preview ID'),noSearch==='unmarked');
          assert.equal(fs.readFileSync(path.join(destination,'site/search-index.json'),'utf8'),stale);
          assert.equal(fs.readFileSync(path.join(destination,'pagefind/keep.txt'),'utf8'),'site file');
        }
        else {
          const marker=output.indexOf(pagefind?'Search index ready':'Pagefind skipped');
          assert.ok(marker>=0&&marker<output.indexOf(`[shyc] ${address}`),output);
        }
        if(!pagefind)assert.ok(output.includes(`Web Server is available at ${address}`),output);
        assert.ok(fs.existsSync(path.join(destination,'index.html')),output);
        const url=`http://127.0.0.1:${port}${suffix.slice(0,-1)}`;
        const response=await fetch(url+'/draft/');assert.equal(response.status,200);
        assert.match(response.headers.get('cache-control'),/no-store/);
        const index=await fetch(url+'/pagefind/pagefind-entry.json');assert.equal(index.status,pagefind&&!noSearch?200:404);
        if(pagefind&&!noSearch) {
          const before=await index.text();
          if(publishDir==='preview-output') {
            assert.notEqual(fs.readFileSync(path.join(destination,'pagefind/pagefind.js'),'utf8'),'interrupted');
            assert.equal(fs.readFileSync(path.join(destination,'pagefind/keep.txt'),'utf8'),'site file');
          }
          if(retain||restart) {
            const count=restart?1:2;
            assert.equal(JSON.parse(before).languages.en.page_count,count);
            // Reusing the preview directory can retain fragments outside the current entry.
            if(retain)assert.equal(fs.readdirSync(path.join(destination,'pagefind/fragment')).filter(file=>file.endsWith('.pf_fragment')).length,count);
          }
          write('content/draft.md','---\ntitle: Draft\ndraft: true\n---\nUpdated searchable content.\n');
          await wait(async()=>/Updated searchable/.test(await (await fetch(url+'/draft/')).text()));
          assert.equal(await (await fetch(url+'/pagefind/pagefind-entry.json')).text(),before);
          assert.equal(output.split('Search index ready').length,2);
        }
      } finally {if(child.connected)child.send('SIGINT');await exit;}
      assert.ok(fs.existsSync(path.join(destination,'index.html')),'output must remain after exit');
      assert.ok(destination.startsWith(root+path.sep));
      if(retain)continue;
      fs.rmSync(destination,{recursive:true,force:true});
    }
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});


test('missing development workspace reports the site commands',{skip:!process.env.SHYC_TEST_DEV},async t=>{
  const parent=path.join(os.tmpdir(),'swaw/shycomet/dev-tests');fs.mkdirSync(parent,{recursive:true});
  const site=fs.mkdtempSync(path.join(parent,'workspace-'));
  t.after(()=>fs.rmSync(site,{recursive:true,force:true}));
  fs.writeFileSync(path.join(site,'hugo.toml'),'title = "Example"');
  const previous=process.env.HUGO_MODULE_WORKSPACE;
  process.env.HUGO_MODULE_WORKSPACE='hugo.work';
  try {
    await assert.rejects(readHugoConfig(site),/hugo\.work" does not exist[\s\S]*development\.\nPreview this site: shyc server\nBuild this site: +shyc build/);
  } finally {
    if(previous===undefined)delete process.env.HUGO_MODULE_WORKSPACE;
    else process.env.HUGO_MODULE_WORKSPACE=previous;
  }
});

test('development previews select the SW mode without writing site settings',{skip:!process.env.SHYC_TEST_DEV,timeout:120000},async t=>{
  const parent=path.join(os.tmpdir(),'swaw/shycomet/dev-tests');fs.mkdirSync(parent,{recursive:true});
  const site=fs.mkdtempSync(path.join(parent,'sw-'));
  t.after(()=>fs.rmSync(site,{recursive:true,force:true}));
  function write(name,text) {
    const target=path.join(site,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,text);
  }
  const partial='layouts/_partials/system-delivery/pwa/config.html';
  write(partial,fs.readFileSync(new URL('../../../../../module/'+partial,import.meta.url)));
  write('go.mod','module example.org/test\n\ngo 1.18\n');
  write('hugo.work','go 1.18\n\nuse .\n');
  write('hugo.toml','baseURL="http://example.org/"\n');
  write('layouts/home.html','<html lang="en"><body><article>{{ $delivery := (resources.Get "deploy/settings.toml").Content | transform.Unmarshal (dict "format" "toml") }}{{ (partial "system-delivery/pwa/config.html" (dict "delivery" $delivery)).sw_mode }}</article></body></html>'+searchManifest());
  for (const [command,configured,expected] of [['dev','enable','disable'],['dev/lan','off','disable'],['dev/sw','enable','enable'],['dev/sw','off','off'],['server','enable','enable']]) {
    const settings='[sw]\nmode="'+configured+'"\ncontent_check_interval=21\n';
    write('assets/deploy/settings.toml',settings);
    const reserve=net.createServer();await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));
    const port=reserve.address().port;await new Promise(resolve=>reserve.close(resolve));
    const entry=new URL('../../'+command+'/entry.mjs',import.meta.url).href;
    const code="process.on('message',()=>process.emit('SIGINT'));process.argv=['node','preview','--port','"+port+"','--bind','127.0.0.1'];try {await import("+JSON.stringify(entry)+");} finally {process.disconnect();}";
    const child=spawn(process.execPath,['--input-type=module','-e',code],{cwd:site,stdio:['ignore','pipe','pipe','ipc']});
    let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>output+=chunk);
    const exit=new Promise(resolve=>child.once('exit',resolve));
    try {
      for(let i=0;i<200 && !output.includes('Search index ready');i++){assert.equal(child.exitCode,null,output);await delay(100);}
      assert.ok(output.includes('Search index ready'),output);
      const html=await (await fetch('http://127.0.0.1:'+port+'/')).text();
      assert.ok(html.includes('<article>'+expected+'</article>'),command+': '+html);
      assert.equal(fs.readFileSync(path.join(site,'assets/deploy/settings.toml'),'utf8'),settings);
    } finally {if(child.connected)child.send('stop');await exit;}
  }
});
