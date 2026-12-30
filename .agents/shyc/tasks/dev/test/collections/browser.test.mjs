import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {browserProcessTimeout,installBrowserFixture} from '../fixtures/browser-tools.mjs';
import {referenceSiteEnvironment,fixtureSiteMounts,fixtureContentDirectory,directoryPage,setRefs} from '../fixtures/site.mjs';
import {toolExecutable} from '../../../_shared/tools/operations.mjs';
import {layoutCommand} from '../../../check/browser/collection/layout/options.mjs';
import {styleCommand} from '../../../check/browser/collection/style/options.mjs';
import {parseArguments,helpFor} from '../../../_shared/arguments.mjs';
import {loadChromium,loadWebkit} from '../../../_shared/browser/runtime.mjs';
import {createStaticSiteServer} from '../../../check/browser/_shared/server.mjs';
import {readColumns,columnSort} from '../../../check/browser/breadcrumb/_shared/page.mjs';
import {waitForBrowse,afterPaint} from '../../../check/browser/_shared/viewport.mjs';
import {check as checkFirstPaint} from '../../../check/browser/canvas/first-paint/check.mjs';
import {check as checkCollectionLayout} from '../../../check/browser/collection/layout/check.mjs';
import {assertCanvasEnd} from '../../../check/browser/canvas/_shared/state.mjs';

const root=fileURLToPath(new URL('../../../../../../',import.meta.url)),parent=path.join(fs.realpathSync(os.tmpdir()),'swaw/shycomet/browser-collection');
const sortCases=[['name','name'],['directory','name'],['directory','date'],['directory','count'],['all','name'],['all','date'],['all','size'],['products','name'],['products','date'],['products','price']].flatMap(([view,field])=>['asc','desc'].map(order=>({view,field,order,route:'/d/sort-'+view+'-'+field+'-'+order+'/'})));
const article='/d/collection-fixture/one/#from=all';let work,skill,output;
function write(file,text){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);}
function cli(command,args=[],directory=output){
  const result=spawnSync(process.execPath,[path.join(skill,'tasks','check/browser/collection/'+command,'entry.mjs'),directory,...args],{cwd:work,encoding:'utf8',timeout:30000});
  assert.ifError(result.error);return result;
}
function fixture(name){const directory=path.join(work,name);fs.cpSync(output,directory,{recursive:true});return directory;}
function css(directory,route,text){write(path.join(directory,'probe.css'),text);fs.appendFileSync(path.join(directory,route,'index.html'),'<link rel="stylesheet" href="/probe.css">');}
function report(result){assert.equal(result.status,0,result.stdout+result.stderr);return JSON.parse(fs.readFileSync(path.join(result.stdout.match(/Artifacts: (.+)/)[1].trim(),'result.json'),'utf8'));}
before(()=>{
  fs.mkdirSync(parent,{recursive:true});
  work=fs.mkdtempSync(path.join(parent,'shycomet-browser-collection-'));skill=path.join(work,'skill');output=path.join(work,'public');
  installBrowserFixture(skill);
  const content=path.join(work,'content'),config=path.join(work,'fixture.toml');
  fixtureContentDirectory(content);
  write(path.join(content,'d/collection-fixture/_index.md'),'---\ntitle: Independent Collection\nparams: {list_icons: true}\n---\n'+'Collection introduction. '.repeat(12));
  for(const [index,name] of ['one','two','three','four'].entries())write(path.join(content,'d/collection-fixture',name+'.md'),
    `---\ntitle: ${name==='three'?'Long name 测试 '+('collection title '.repeat(12)):name}\nurl: /d/collection-fixture/${name}/\ndate: "2026-01-0${index+1}T00:00:00+08:00"\n`+
    (name==='four'?'params: {icon: false}\n':name==='three'?'params: {icon: blank}\n':'')+'---\n\n## Chapter\n\n'+'Independent collection text.\n\n'.repeat(20));
  for(const suffix of ['.zh','.ar'])for(const name of ['translated-one','translated-two'])write(path.join(content,'d',name+suffix+'.md'),
    `---\ntitle: ${name}\nurl: d/${name}/\ndate: 2026-01-01\n---\n\n独立翻译内容。`);
  // 一篇超过 999 KB 的源文档，空白不会撑大渲染后的页面。
  fs.appendFileSync(path.join(content,'d/translated-two.zh.md'),'\n\n'+' '.repeat(1000*1024)+'\n\n结束。');
  for(const suffix of ['','.zh','.ar']) {
    write(path.join(content,'discover','_index'+suffix+'.md'),directoryPage('Sources'));
    write(path.join(content,'discover/tooling','_index'+suffix+'.md'),directoryPage('Tooling'));
    write(path.join(content,'discover/tooling/devtools','_index'+suffix+'.md'),directoryPage('Devtools'));
  }
  setRefs(path.join(content,'discover/tooling/_index.md'),["/d/collection-fixture/one","/d/collection-fixture/three"]);
  setRefs(path.join(content,'discover/tooling/devtools/_index.md'),["/d/collection-fixture/two","/d/collection-fixture/four"]);
  for(const {view,field,order,route} of sortCases) {
    const layout={name:'page-collection-directory-name-only',directory:'page-collection-directory',all:'page-collection-directory-all',products:'page-collection-products'}[view];
    write(path.join(content,route,'_index.md'),'---\ntitle: Sorting\nlayout: '+layout+'\nparams:\n  default_sort: '+field+'-'+order+'\n'+(view==='all'?'  aggregate: '+route+'\n':'')+'---\n');
    for(const [i,title] of ['02 Alpha','01 Beta','03 Missing'].entries()) {
      write(path.join(content,route,'item'+i+'.md'),'---\ntitle: '+title+'\nurl: '+route+'item'+i+'/\ndate: 2026-01-0'+(i+1)+'\nparams:\n  slots: [breadcrumb, meta]\n'+(i<2?'  offer: {amount: '+[2,10][i]+', currency: USD}\n':'')+'---\n'+'Text. '.repeat([10,200,30][i]));
    }
    if(view==='directory') {
      for(const [i,title] of ['02 Folder','01 Folder'].entries()) {
        write(path.join(content,route,'child'+i,'_index.md'),'---\ntitle: '+title+'\nparams:\n  default_sort: name-asc\n---\n');
        for(let j=0;j<[2,10][i];j++)write(path.join(content,route,'child'+i,'item'+j+'.md'),'---\ntitle: '+String(20-j)+' Chapter\nurl: '+route+'child'+i+'/item'+j+'/\ndate: 2026-01-01\n---\nChild.');
      }
    }
  }
  write(config,`[[module.mounts]]\nsource = ${JSON.stringify(content.replaceAll('\\','/'))}\ntarget = "content"\n[[module.mounts]]\nsource = "content"\ntarget = "content"\n`+fixtureSiteMounts);
  const build=spawnSync(toolExecutable('hugo'),['--minify','--noBuildLock','--config','hugo.toml,'+config,'--destination',output],{cwd:root,env:referenceSiteEnvironment(work),encoding:'utf8',timeout:60000});
  assert.ifError(build.error);assert.equal(build.status,0,build.stdout+build.stderr);
});
after(()=>{if(work){assert.equal(path.dirname(work),parent);fs.rmSync(work,{recursive:true,force:true});}});

test('collection options declare pages, comparisons, settings and widths',()=>{
  for(const factory of [layoutCommand,styleCommand])assert.throws(()=>parseArguments(factory('check','Check'),[]),/--page is required/);
  const layout=layoutCommand('check/browser/collection/layout'),style=styleCommand('check/browser/collection/style');
  assert.throws(()=>parseArguments(style,['--page',article]),/--collection is required/);
  assert.throws(()=>parseArguments(layout,['--page','/all/','--article','https://example.invalid/article/']));
  assert.throws(()=>parseArguments(layout,['--page','/all/','--widths','390,390']));
  assert.match(helpFor(layout,'en'),/--article <path>/);assert.match(helpFor(layout,'en'),/default: 390,1440/);
  assert.match(helpFor(style,'en'),/--choices <path>/);assert.match(helpFor(style,'en'),/default: \/appearance\//);
});

test('layout sizes names independently while retaining fixed metadata widths',{timeout:30000},()=>{
  const layout=(route,...extra)=>report(cli('layout',['--page',route,...extra,'--widths','320,390,1440','--out',path.join(work,'reports')]));
  const aggregate=layout('/all/','--article',article);
  assert.equal(aggregate.browser,'chromium');assert.ok(aggregate.browserVersion);
  for(const {main,breadcrumb} of aggregate.details.cases) {
    assert.ok(main.rows.length>=4);
    assert.equal(breadcrumb.breadcrumbList,true);assert.equal(breadcrumb.nameOnly,true);
  }
  const rem=15; // The fixture uses the Module's default root font size.
  for(const [route,field] of [['/all/','size'],['/d/collection-fixture/','count'],['/discover/tooling/','count'],
    ['/discover/tooling/devtools/','count'],['/products-all/','price']]) {
    const result=field==='size'?aggregate:layout(route);
    for(const {width,main} of result.details.cases) {
      assert.deepEqual(main.fields,['name','date',field]);
      const [name,date,last]=main.heading.fields;
      assert.ok(name.width>0&&name.width<=24*rem+.1);
      assert.ok(main.listWidth<=Math.min(width,main.mainLimit)+1,'The main list must fit its available reading width.');
      assert.ok(date.width>=5*rem);
      if(field==='price')assert.equal(last.width,3.8*rem);
      else assert.ok(last.width>=3*rem&&last.width<3.8*rem);
      assert.ok(Math.abs(last.x-date.x-date.width-main.declared.gap)<=.1,'Metadata must keep its field gap.');
    }
  }
  const [narrow,medium,wide]=aggregate.details.cases.map(({main})=>main.nameWidth);
  assert.ok(narrow<medium&&medium<wide,'Long titles must use the space left by fixed metadata.');
  assert.equal(wide,24*rem);
  assert.equal(fs.existsSync(path.join(work,'node_modules')),false);
});

test('mixed rows omit disabled icons and preserve the width of blank icons in both columns',()=>{
  const args=['--page','/d/collection-fixture/','--article',article.split('#')[0]];
  const state=report(cli('layout',[...args,'--widths','390,1440','--out',path.join(work,'reports')]));
  for(const {main,breadcrumb} of state.details.cases)for(const {rows} of [main,breadcrumb]) {
    assert.equal(rows[0].iconX,null);
    const blank=rows.find(row=>row.path.endsWith('/three/')),file=rows.find(row=>row.path.endsWith('/one/'));
    assert.ok(blank.titleX>rows[0].titleX);
    assert.equal(blank.titleX,file.titleX);
  }
  const padded=fixture('icon-padding');
  css(padded,'d/collection-fixture/one','.item-list--breadcrumb-column .item-control:has(.item-icon){padding-inline-start:12px!important}');
  const result=cli('layout',[...args,'--widths','390'],padded);
  assert.equal(result.status,1);assert.match(result.stderr,/Row icons must begin/);
});

test('navigation lists fit native scrollbar space while main fields keep their widths',{timeout:browserProcessTimeout(15000)},async()=>{
  const directory=fixture('native-gutters');
  css(directory,'d/collection-fixture/one','.page-rail,.breadcrumb-column{block-size:60px}');
  const server=await createStaticSiteServer(directory);let browser;
  try {
    await server.start();const type=loadChromium();
    browser=await type.launch({headless:true,executablePath:type.executablePath(),ignoreDefaultArgs:['--hide-scrollbars']});
    const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
    const result=await checkCollectionLayout({page,baseUrl:server.getBaseUrl(),options:{page:'/all/',article,widths:'390,1440'}});
    for(const {main,breadcrumb} of result.cases) {
      assert.ok(Math.abs(main.heading.width-main.contentWidth)<=1,'The main row must fit beside its scrollbar.');
      assert.ok(breadcrumb.breadcrumbScrollbar>0,'The fixture must reserve a native scrollbar.');
      assert.ok(Math.abs(breadcrumb.nameWidth+breadcrumb.breadcrumbScrollbar-breadcrumb.declaredWidth)<=1,
        'Breadcrumb names must fit the remaining scroll-column space.');
    }
  } finally {try{if(browser)await browser.close();}finally{await server.stop();}}
});

test('directory, aggregate and product headers fit their metadata columns in all languages',{timeout:browserProcessTimeout(30000)},async()=>{
  const server=await createStaticSiteServer(output);let browser;
  try {
    await server.start();const type=loadChromium();browser=await type.launch({headless:true,executablePath:type.executablePath()});
    const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block'}),page=await context.newPage();
    for(const prefix of ['','/zh','/ar'])for(const route of ['/d/','/all/','/products-all/']) {
      for(const field of route==='/products-all/'?['date','price']:['date',route==='/all/'?'size':'count']) {
        await checkCollectionLayout({page,baseUrl:server.getBaseUrl(),options:{page:prefix+route+'#sorts='+field+'-desc',widths:'390,1440'}});
      }
    }
    for(const field of ['date','price'])await checkCollectionLayout({page,baseUrl:server.getBaseUrl(),options:{page:'/ar/products-all/#sorts='+field+'-desc',widths:'390,1440'}});
  } finally {try{if(browser)await browser.close();}finally{await server.stop();}}
});

for(const [name,loadBrowser] of [['chromium',loadChromium],['webkit',loadWebkit]])test(name+' keeps collection widths stable at startup and clips long headings without shrinking text',{timeout:name==='chromium'?browserProcessTimeout(15000):15000},async()=>{
  const server=await createStaticSiteServer(output);let browser;
  try {
    await server.start();const type=loadBrowser();browser=await type.launch({headless:true,executablePath:type.executablePath()});
    const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block'}),page=await context.newPage();
    for(const route of ['/d/collection-fixture/','/zh/all/','/products-all/']) {
      await checkFirstPaint({page,baseUrl:server.getBaseUrl(),options:{page:route,widths:'390,1440'}});
      for(const font of ['system-ui','monospace']) {
        const state=await page.locator('.slot-main [data-list-header]').evaluate((header,font)=>{
          header.style.fontFamily=font;
          const fields=[...header.children].slice(1,3);
          const read=()=>fields.map(cell=>({width:cell.getBoundingClientRect().width,fontSize:getComputedStyle(cell).fontSize}));
          const before=read();
          for(const cell of fields)cell.querySelector('[data-sort-control]').firstChild.textContent='Long heading '.repeat(20);
          return {before,after:read(),clipped:fields.every(cell=>cell.scrollWidth>cell.clientWidth&&getComputedStyle(cell).overflowX==='hidden')};
        },font);
        assert.deepEqual(state.after,state.before,'Long labels must retain the declared field widths and font sizes.');
        assert.equal(state.clipped,true,'Labels that exceed the fixed field width must be clipped.');
      }
    }
  } finally {try{if(browser)await browser.close();}finally{await server.stop();}}
});

test('style checks actual links and choice buttons in both themes and widths',{timeout:45000},()=>{
  const state=report(cli('style',['--page',article,'--collection','/all/','--widths','390,1440','--trace','--out',path.join(work,'reports')]));
  assert.equal(state.browser,'chromium');assert.equal(state.details.cases.length,4);
  for(const result of state.details.cases){assert.equal(result.choiceFocus.tag,'BUTTON');assert.equal(result.breadcrumbFocus.tag,'A');assert.equal(result.mainFocus.visible,true);}
  const translated=cli('style',['--page','/zh/d/translated-one/#from=all','--collection','/zh/all/','--choices','/zh/appearance/']);
  assert.equal(translated.status,0,translated.stdout+translated.stderr);
});

test('layout accepts hidden, transparent and custom theme borders',{timeout:20000},()=>{
  for(const [name,value,width] of [['none','none',0],['transparent','1px solid transparent',1],['custom','2px dashed #9c334f',2]]) {
    const directory=fixture('border-'+name),rule=':root{--list-header-border:'+value+'}';
    for(const route of ['all','d/collection-fixture/one'])css(directory,route,rule);
    const state=report(cli('layout',['--page','/all/','--article',article,'--widths','390,1440','--out',path.join(work,'reports')],directory));
    for(const result of state.details.cases)for(const list of [result.main,result.breadcrumb]) {
      assert.equal(list.separatorWidth,width);
    }
  }
});

test('layout rejects narrowed names, changed headers, moved rows, padding and overlapping rows',{timeout:20000},()=>{
  const width=fixture('name-width');css(width,'all','.item-list--all > .list-item > .item-field--name{flex:none!important;inline-size:100px!important}');
  const narrowed=cli('layout',['--page','/all/','--widths','390'],width);assert.equal(narrowed.status,1);assert.match(narrowed.stderr,/Name column must flex/);
  const header=fixture('header');css(header,'d/collection-fixture/one','.item-list--breadcrumb-column .list-header{padding-block-start:5px!important}');
  const shifted=cli('layout',['--page','/all/','--article',article,'--widths','390'],header);assert.equal(shifted.status,1);assert.match(shifted.stderr,/Main and breadcrumb lists must align/);
  const offset=fixture('offset');css(offset,'d/collection-fixture/one','.item-list--breadcrumb-column .item-control{transform:translateX(12px)!important}');
  const moved=cli('layout',['--page','/all/','--article',article,'--widths','390'],offset);assert.equal(moved.status,1);assert.match(moved.stderr,/column start/);
  const padding=fixture('padding');css(padding,'d/collection-fixture/one','.item-list--breadcrumb-column .item-control{padding-inline-start:12px!important}');
  const padded=cli('layout',['--page','/all/','--article',article,'--widths','390'],padding);assert.equal(padded.status,1);assert.match(padded.stderr,/Text-only titles must align/);
  const overlap=fixture('overlap');css(overlap,'all','.item-list--all > [data-list-item]{transform:translateY(-10px)}');
  const overlapping=cli('layout',['--page','/all/','--widths','390'],overlap);assert.equal(overlapping.status,1);assert.match(overlapping.stderr,/below the header/);
});

test('layout rejects field drift, wrapped rows and flexible metadata',{timeout:20000},()=>{
  for(const [name,rule,message] of [
    ['long-heading','.slot-main [data-list-header] [data-item-field="date"] a::after{content:"Long metadata heading"}',/Metadata headers and sort indicators must fit/],
    ['field-width','[data-list-item] > [data-item-field="date"]{width:1px!important}',/field must match its header width/],
    ['grid','.item-list--all > .list-item{display:grid!important}',/single flex row/],
    ['wrap','.item-list--all > .list-item{flex-wrap:wrap!important}',/single flex row/],
    ['flex-date','.item-list--all > .list-item > .item-field--date{flex:1 1 auto!important}',/Metadata fields must keep/]
  ]) {
    const broken=fixture(name);css(broken,'all',rule);
    const result=cli('layout',['--page','/all/','--widths','390'],broken);assert.equal(result.status,1);assert.match(result.stderr,message);
  }
});

test('style rejects different breadcrumb selection, main hover and button focus styles',{timeout:20000},()=>{
  const selected=fixture('selection');css(selected,'d/collection-fixture/one','.item-list--breadcrumb-column .item-control.is-current::before{background:red!important}');
  const mismatch=cli('style',['--page',article,'--collection','/all/'],selected);assert.equal(mismatch.status,1);assert.match(mismatch.stderr,/Breadcrumb rows must reuse root selection/);
  const hover=fixture('hover');css(hover,'all','.slot-main .item-control:hover::before{box-shadow:none!important}');
  const different=cli('style',['--page',article,'--collection','/all/'],hover);assert.equal(different.status,1);assert.match(different.stderr,/Main collection rows must reuse root hover/);
  const focus=fixture('focus');css(focus,'appearance','.item-list button:focus-visible{outline:none!important}');
  const invisible=cli('style',['--page',article,'--collection','/all/'],focus);assert.equal(invisible.status,1);assert.match(invisible.stderr,/visible 2px dashed focus ring/);
  const covered=fixture('covered');css(covered,'all','.slot-main .item-control::before{z-index:0!important}');
  const hidden=cli('style',['--page',article,'--collection','/all/'],covered);assert.equal(hidden.status,1);assert.match(hidden.stderr,/visibly differ from hover/);
});

test('style rejects changed color scheme and element backgrounds',{timeout:15000},()=>{
  const scheme=fixture('scheme');css(scheme,'appearance','html{color-scheme:light!important}');
  const wrong=cli('style',['--page',article,'--collection','/all/'],scheme);assert.equal(wrong.status,1);assert.match(wrong.stderr,/color-scheme must follow/);
  const background=fixture('background');css(background,'appearance','button.item-control.is-current{background:red!important}');
  const painted=cli('style',['--page',article,'--collection','/all/'],background);assert.equal(painted.status,1);assert.match(painted.stderr,/reuse root selection/);
});

test('checks reject unsuitable pages and mismatched source collections',{timeout:15000},()=>{
  const missing=cli('layout',['--page','/about/']);assert.equal(missing.status,1);assert.match(missing.stderr,/requested collection list/);
  const source=cli('layout',['--page','/discover/tooling/','--article',article,'--widths','390']);assert.equal(source.status,1);assert.match(source.stderr,/requested collection list/);
  const choices=cli('style',['--page',article,'--collection','/all/','--choices','/about/']);assert.equal(choices.status,1);assert.match(choices.stderr,/appearance page with light and dark/);
});


async function checkAdaptiveNames(page) {
  const state=await page.locator('main').evaluate(list=>{
    const label=list.querySelector('[data-list-header] [data-item-field="name"]');
    const width=()=>label.getBoundingClientRect().width;
    const long=width();
    for(const title of list.querySelectorAll('.item-title bdi'))title.textContent='X';
    const short=width();
    list.querySelector('.collection-body').remove();
    const bare=width();
    const sort=label.querySelector('[data-sort-control]');
    sort.click();
    return {long,short,bare,sorted:width(),active:sort.dataset.sortActive,listWidth:list.getBoundingClientRect().width};
  });
  assert.ok(state.short<state.long,'The widest name must determine the list width.');
  assert.ok(state.listWidth<300,'Short lists must not expand to the 20rem allowance.');
  assert.equal(state.short,state.bare,'The introduction must wrap without widening the list.');
  assert.equal(state.active,'true');
  assert.ok(Math.abs(state.sorted-state.bare)<=.1,'The active sort label must not move the metadata columns.');
}

test('multi-field rows adapt to titles, viewport widths and other columns',async()=>{
  const server=await createStaticSiteServer(output);await server.start();
  try {
    for(const type of [loadChromium(),loadWebkit()]) {
      const browser=await type.launch({executablePath:type.executablePath()});
      try {
        const page=await browser.newPage({serviceWorkers:'block'});
        // 极窄屏只让外层画幅横滚。默认字号 15px，画幅两侧各留 8px。
        const narrow=await checkCollectionLayout({page,baseUrl:server.getBaseUrl(),options:{page:'/d/collection-fixture/',widths:'320,316,315,240'}});
        for(const {width,main} of narrow.cases) {
          assert.equal(main.listWidth,Math.max(300,width-16));
          assert.equal(main.scrollWidth,main.contentWidth);
        }
        await assertCanvasEnd(page);
        await checkAdaptiveNames(page);
        const large=await checkCollectionLayout({page,baseUrl:server.getBaseUrl(),options:{page:'/zh/all/',widths:'320,1440'}});
        for(const {main} of large.cases) {
          assert.ok(main.heading.fields[2].width>=3.8*15);
          assert.ok(main.items.every(({fields})=>fields[2].contentWidth<=fields[2].width+1),'Four-digit sizes must fit with their KB unit.');
        }
        await page.goto(server.getBaseUrl()+'/all/');await waitForBrowse(page);
        const fits=await page.locator('main').evaluate(list=>{
          list.style.fontFamily='"Courier New", monospace';
          list.querySelector('[data-kind] .item-field--count bdi span').textContent='123';
          const metadata=list.querySelectorAll('[data-kind] :is(.item-field--date,.item-field--count)');
          return [...metadata].every(cell=>cell.scrollWidth<=cell.clientWidth);
        });
        assert.ok(fits,'Wide digits must fit both the date and a three-digit file size with its unit.');
        for(const route of ['/d/','/all/','/ar/products-all/']) {
          await page.goto(server.getBaseUrl()+route);await waitForBrowse(page);
          for(const [width,expected] of [[320,15],[375,15],[376,15],[380,19],[390,24],[1440,24]]) {
            await page.setViewportSize({width,height:900});
            const gaps=await page.locator('main > .list-item').evaluateAll(rows=>rows.map(row=>{
              const label=row.querySelector('.item-title, [data-sort-control]').getBoundingClientRect();
              const date=row.querySelector('[data-item-field="date"]').getBoundingClientRect();
              return document.documentElement.dir==='rtl'?label.left-date.right:date.left-label.right;
            }));
            assert.ok(gaps.length>1&&gaps.every(gap=>Math.abs(gap-expected)<=.1),route+' at '+width+'px, name gaps '+gaps);
          }
          const {original,wide,narrow}=await page.evaluate(()=>{
            const rows=['[data-list-header]','[data-list-item][data-kind]'].map(s=>document.querySelector('main > '+s));
            const read=()=>rows.map(row=>({
              height:row.getBoundingClientRect().height,
              width:row.getBoundingClientRect().width,
              widths:[...row.children].map(cell=>cell.getBoundingClientRect().width)
            }));
            const original=read(),host=document.createElement('div');
            host.className='page-column';host.style.inlineSize='30rem';
            document.querySelector('.page-shell').append(host);host.append(...rows);
            const measure=()=>({rows:read(),available:host.clientWidth});
            const wide=measure();
            host.style.inlineSize='var(--navigation-column-inline)';
            return {original,wide,narrow:measure()};
          });
          for(const {rows,available} of [wide,narrow]) {
            assert.deepEqual(rows[0].widths,rows[1].widths);
            for(const [index,row] of rows.entries()) {
              assert.equal(row.height,original[index].height);
              assert.equal(row.width,available);
              assert.ok(row.widths[0]>0);
              assert.deepEqual(row.widths.slice(1),original[index].widths.slice(1));
            }
          }
          assert.ok(narrow.rows[0].widths[0]<wide.rows[0].widths[0],'Only the name must shrink with its new host.');
        }
      } finally {await browser.close();}
    }
  } finally {await server.stop();}
});

test('navigation and chapter controls keep their styles and chapter tracking across columns',async()=>{
  const server=await createStaticSiteServer(output);await server.start();let browser;
  try {
    const chromium=loadChromium();browser=await chromium.launch({executablePath:chromium.executablePath()});
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.goto(server.getBaseUrl()+article);await waitForBrowse(page);
    await page.locator('#document-aside-toggle').click();
    const {entry,chapter,before,after}=await page.evaluate(()=>{
      const nav=document.querySelector('[data-root-navigation].item-list'),aside=document.querySelector('#document-aside');
      const row=nav.querySelector('[data-root-href]:not(.is-current)'),link=aside.querySelector('a.document-toc');
      const selected=document.querySelector('[data-breadcrumb-column] .item-control.is-current');
      const appearance=()=>[getComputedStyle(row.querySelector('.item-icon > *')).opacity,
        getComputedStyle(selected,'::before').borderInlineStartColor];
      const before=appearance();
      nav.append(link);aside.prepend(row,selected);
      const [entry,chapter]=[row,link].map(control=>{
        const title=control.querySelector('.item-title');title.textContent='Long title '.repeat(60);
        return {height:title.clientHeight,overflow:title.scrollWidth>title.clientWidth,ellipsis:getComputedStyle(title).textOverflow};
      });
      return {entry,chapter,before,after:appearance()};
    });
    assert.deepEqual(after,before,'Navigation icons and the selected marker travel with the controls.');
    assert.ok(entry.height>0&&entry.overflow&&entry.ellipsis==='ellipsis');
    assert.ok(chapter.height>entry.height&&!chapter.overflow);

    // Move the chapter before deferred scripts run, ahead of the article-start link in DOM order.
    await page.addInitScript(()=>document.addEventListener('readystatechange',()=>{
      document.querySelector('[data-root-navigation]').append(document.querySelector('a.document-toc__h2'));
    },{once:true}));
    await page.setViewportSize({width:1440,height:180});
    await page.reload();await waitForBrowse(page);
    const moved=page.locator('[data-root-navigation] a.document-toc__h2');
    await moved.click();await afterPaint(page);
    assert.equal(await moved.getAttribute('aria-current'),'location');
    assert.equal(await page.locator('a.document-toc.is-current').count(),1);
  } finally {await browser?.close();await server.stop();}
});

test('sorting keeps fixed controls in place and leaves their links and focus intact',async()=>{
  const server=await createStaticSiteServer(output);await server.start();let browser;
  try {
    const chromium=loadChromium();browser=await chromium.launch({executablePath:chromium.executablePath()});
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.goto(server.getBaseUrl()+'/d/sort-name-name-asc/');await waitForBrowse(page);
    const list=page.locator('.slot-main[data-sortable]');
    await list.evaluate(node=>{
      const rows=node.querySelectorAll(':scope > [data-list-item]');
      const link=document.querySelector('[data-root-navigation] [data-list-item]').cloneNode(true);
      link.setAttribute('href','/fixed/');
      const button=document.createElement('button');button.textContent='Action';
      rows[0].after(link);node.append(button);button.focus();
      const other=document.createElement('div');
      other.dataset.sortable='true';other.dataset.sortVariant=node.dataset.sortVariant;
      rows.forEach(row=>other.append(row.cloneNode(true)));
      other.hidden=true;node.after(other);
    });
    const snapshot=()=>list.evaluate(node=>[...node.children].filter(child=>!child.matches('script,.collection-body')).map(child=>
      child.dataset.sortName || child.getAttribute('href') ||
      (child===document.activeElement?'focused':'header')));
    const before=await snapshot();
    assert.deepEqual(before,['header','1','/fixed/','2','3','focused']);
    const toggle=()=>list.locator('[data-sort-field=name]').evaluate(link=>link.click());
    await toggle();
    assert.deepEqual(await snapshot(),['header','3','/fixed/','2','1','focused']);
    assert.deepEqual(await page.locator('[data-sortable][hidden] > [data-kind]').evaluateAll(rows=>rows.map(row=>row.dataset.sortName)),
      ['1','2','3'],'The main sort must not reorder another list.');
    await toggle();assert.deepEqual(await snapshot(),before);
    const first=list.locator('[data-kind]').first();
    await first.focus();
    await toggle();
    assert.ok(await list.locator('[data-kind]').last().evaluate(row=>row===document.activeElement),
      'A focused data link must retain focus when sorting moves it to the last row.');

    await page.addInitScript(()=>document.addEventListener('readystatechange',()=>{
      const fixed=document.querySelector('[data-root-navigation] [data-list-item]')?.cloneNode(true);
      if(fixed)document.querySelector('main [data-kind]').after(fixed);
    },{once:true}));
    await checkCollectionLayout({page,baseUrl:server.getBaseUrl(),options:{page:'/all/',widths:'390'}});
    assert.equal(await page.locator('main > [data-list-item]:not([data-kind])').count(),1);
  } finally {await browser?.close();await server.stop();}
});

test('configured defaults agree before and after JS; child columns never inherit parent sorting',{timeout:90000},async()=>{
  const server=await createStaticSiteServer(output);await server.start();let browser;
  try {
    const chromium=loadChromium();browser=await chromium.launch({headless:true,executablePath:chromium.executablePath()});
    const staticContext=await browser.newContext({javaScriptEnabled:false,serviceWorkers:'block'});
    const dynamicContext=await browser.newContext({serviceWorkers:'block'});
    const plain=await staticContext.newPage(),page=await dynamicContext.newPage();
    const snapshot=p=>p.locator('.slot-main[data-sortable]').evaluate(list=>({
      token:list.dataset.defaultSort,
      active:list.querySelector('[data-sort-active=true]').dataset.sortField,
      rows:[...list.querySelectorAll('[data-list-item]')].map(row=>({name:(row.matches('[data-list-entry]')?row:row.querySelector('[data-list-entry]')).textContent.trim(),kind:row.dataset.kind,value:row.dataset['sort'+list.dataset.defaultSort.split('-')[0].replace(/^./,c=>c.toUpperCase())]}))
    }));
    for(const {view,field,order,route} of sortCases) {
      const url=server.getBaseUrl()+route;
      await plain.goto(url);await page.goto(url);await waitForBrowse(page);await afterPaint(page);
      const ssr=await snapshot(plain),live=await snapshot(page);
      assert.deepEqual(live,ssr,route+' must not reorder on hydration');assert.equal(live.token,field+'-'+order);assert.equal(live.active,field);
      const groups=view==='directory'?[live.rows.filter(r=>r.kind==='page'),live.rows.filter(r=>r.kind!=='page')]:[live.rows];
      for(const rows of groups){const present=rows.filter(r=>r.value!=='');for(let i=1;i<present.length;i++)assert.ok(order==='asc'?Number(present[i-1].value)<=Number(present[i].value):Number(present[i-1].value)>=Number(present[i].value),route);}
      if(field==='price')assert.equal(live.rows.at(-1).name,'03 Missing');
      await page.locator('.slot-main [data-sort-active=true]').click();
      await page.locator('.slot-main [data-sort-active=true]').click();
      assert.equal(new URL(page.url()).hash,'','Restoring the default omits its URL state');
      await page.locator('.slot-main [data-list-item][data-kind=page][data-list-entry], .slot-main [data-list-item][data-kind=page] > [data-list-entry]').first().click();
      await waitForBrowse(page);await afterPaint(page);
      const column=(await readColumns(page)).find(c=>c.href===route);
      assert.ok(column,route);assert.equal(columnSort(column),field+'-'+order);
      assert.deepEqual(column.rows.map(r=>r.text),ssr.rows.map(r=>r.name),route+' breadcrumb uses the same default order');
    }
    const route='/d/sort-directory-date-desc/';await page.goto(server.getBaseUrl()+route);
    await page.locator('.slot-main [data-sort-field=date]').click();
    const parentUrl=page.url(),child=page.locator('.slot-main [data-list-entry][href*="/child0/"]');
    const childHref=await child.getAttribute('href');
    assert.equal(new URLSearchParams(new URL(childHref,server.getBaseUrl()).hash.slice(1)).get('sorts'),'_,date-asc');
    await child.click();await page.waitForFunction(()=>document.querySelector('.slot-main [data-sort-active=true]')?.dataset.sortField==='name');
    assert.equal((await snapshot(page)).token,'name-asc');
    await page.locator('.slot-main [data-sort-field=name]').click();const childUrl=page.url();
    await page.reload();assert.equal(await page.locator('.slot-main [data-sort-active=true] [data-sort-indicator]').textContent(),'↑');
    const fresh=await dynamicContext.newPage();await fresh.goto(childUrl);assert.equal(await fresh.locator('.slot-main [data-sort-active=true] [data-sort-indicator]').textContent(),'↑');
    await page.goBack();assert.equal(page.url(),parentUrl);await page.goForward();assert.equal(page.url(),childUrl);
  } finally {await browser?.close();await server.stop();}
});
