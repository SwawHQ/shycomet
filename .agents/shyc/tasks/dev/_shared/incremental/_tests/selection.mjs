import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {copySite,scan} from '../inputs.mjs';
import {startPreview} from '../runtime.mjs';
import {readBreadcrumbData} from '../../../../_shared/html/breadcrumb.mjs';

function checkRow(html,href,count,latest){
  const rows=html.matchAll(/<div\b([^>]*\bdata-list-item\b[^>]*)>\s*<a\b([^>]*)>/g);
  const row=Array.from(rows).find(([,,link])=>link.includes('href="'+href+'"'));
  assert(row,href+' missing list row');
  const attributes=row[1];
  assert(attributes.includes('data-sort-count="'+count+'"'),href+' count');
  assert(attributes.includes('data-sort-date="'+latest+'0401000000"'),href+' date '+latest);
}

// Exercise the real Hugo server. Use a private copy, including for source edits.
export async function checkSelections({seed,workspace,tools,parsers,report=()=>{},customLlms=true,fixedMap=false}){
  const source=path.join(workspace,'input');
  copySite(scan(seed),source);
  const file=k=>path.join(source,k);
  function write(k,s){
    fs.mkdirSync(path.dirname(file(k)),{recursive:true});
    fs.writeFileSync(file(k),s);
  }
  // Keep the Module's rendered list visible, including developer edits.
  const renderer='module/layouts/_partials/feature-browse/collection/render.html';
  fs.appendFileSync(file(renderer),'<span hidden id="module-list-test"></span>');
  const config=fs.readFileSync(file('hugo.toml'),'utf8');
  write('hugo.toml',config.replace(/(\[services\.rss\][^\[]*?\blimit\s*=\s*)\d+/,'$1 1'));
  const group='---\ntitle: Plants\nlayout: page-collection-directory\n---\n';
  // A date change can reorder equal-weight root entries on every page.
  write('content/garden/_index.md',group.replace('Plants','Garden\nweight: 31\nparams: {share_image: /garden-cover.png, list_icon_file: product}'));
  write('content/rival/_index.md',group.replace('Plants','Rival\nweight: 31\ndate: 2024-12-01'));
  write('content/garden/plants/_index.md',group.replace('Plants','Plants\nparams: {slots: [breadcrumb, meta]}'));
  write('content/market/_index.md',group.replace('Plants','Market\nparams: {list_icon_file: {image: preview-badge.svg}}'));
  // A cached URL without a published image would render a broken list icon.
  write('content/market/preview-badge.svg','<svg xmlns="http://www.w3.org/2000/svg"><title>preview-badge</title></svg>');
  write('content/market/_map.toml','refs = ["/garden/plants/oak","/garden/plants/ash"]\n');
  if(customLlms)write('layouts/_partials/system-metadata/agent-access/llms.txt',
    '{{ with .GetPage "/garden/plants/oak" }}Custom price {{ .Params.offer.amount }}{{ end }}');
  // A changed price can remove the winning item from just one feed.
  write('layouts/_partials/feature-browse/collection/articles.html',`{{- $articles := (partial "./members.html" .).recursive -}}
    {{- if eq .Path "/market" -}}
      {{- with .Site.GetPage "/garden/plants/oak" -}}
        {{- if gt .Params.offer.amount 2 -}}{{- return (where $articles "Path" "ne" .Path) -}}{{- end -}}
      {{- end -}}
    {{- end -}}
    {{- return $articles -}}`);
  if(!customLlms&&!fixedMap){
    // A custom directory may derive reverse links from the current price.
    // Keep its membership model, but omit the fixed-reference guarantee.
    const dir='layouts/_partials/feature-browse/directory/';
    write(dir+'base-index.html',fs.readFileSync(file('module/'+dir+'index.html'),'utf8'));
    write(dir+'index.html',`{{- $model := partial "./base-index.html" . -}}
      {{- $incoming := $model.incoming -}}
      {{- with .GetPage "/garden/plants/oak" -}}
        {{- if le .Params.offer.amount 2 -}}{{- $incoming = dict -}}{{- end -}}
      {{- end -}}
      {{- return (dict "sections" $model.sections "direct" $model.direct "recursive" $model.recursive "incoming" $incoming) -}}`);
  }
  // A site may customize a nested predicate without replacing sitemap.xml.
  if(!customLlms){
    const predicate='layouts/_partials/system-metadata/sitemap/eligible.html';
    write(predicate,'{{- return (or (ne .Path "/garden/plants/oak") (gt .Params.offer.amount 2)) -}}');
  }
  const article=(tree,year,text,amount=2)=>[
    '---','layout: page-article-rss','title: '+tree,'url: p/'+tree+'/',
    'date: '+year+'-04-01','lastmod: '+year+'-04-01',
    'params:','  offer:','    amount: '+amount,'    currency: "$"','---','',text,''
  ].join('\n');
  const key='content/garden/plants/oak.md';
  const oak=article('oak',2023,'OakInitial');
  write(key,oak);write('content/garden/plants/ash.md',article('ash',2022,'AshBody'));
  if(customLlms){
    // Discovery needs membership and icons. Only the live column needs display rows.
    const row='module/layouts/_partials/feature-browse/collection/rows/page.html';
    write(row,'{{- if and (eq .page.Path "/garden/plants/oak") (.page.Site.Store.Get "shycomet.preview.discovery") -}}'+
      '{{- errorf "Preview formatted an article during discovery" -}}{{- end -}}\n'+fs.readFileSync(file(row),'utf8'));
    // Three views of an article outside this branch: an explicit mapping,
    // an aggregate and a site override replacing one member with another.
    for(const name of ['lists','lists/mapped','lists/custom']){
      write('content/'+name+'/_index.md',group.replace('Plants',name));
    }
    write('content/lists/mapped/_map.toml','refs = ["/garden/plants/oak"]\n');
    write('content/lists/custom/elm.md',article('elm',2018,'Elm'));
    write('content/lists/archive/_index.md',[
      '---','title: Archive','layout: page-collection-directory-all','params:','  aggregate: /garden','---',''
    ].join('\n'));
    const dir='layouts/_partials/feature-browse/collection/';
    write(dir+'full.html',fs.readFileSync(file('module/'+dir+'members.html'),'utf8'));
    write(dir+'members.html',[
      '{{- $m := partial "./full.html" . -}}',
      '{{- if eq .Path "/lists/custom" -}}',
      '  {{- $m = merge $m (dict "recursive" (slice (.Site.GetPage "/garden/plants/oak"))) -}}',
      '{{- end -}}',
      '{{- return $m -}}'
    ].join('\n'));
    // Plants prints its dates in the aside. Its Page must still be updated
    // even though Garden only needs a sitemap date.
    const base=fs.readFileSync(file('module/layouts/baseof.html'),'utf8');
    write('layouts/baseof.html',base.replace('</body>',
      '{{ with .Parent }}<span data-parent-date="{{ .Lastmod.Format "2006-01-02" }}"></span>{{ end }}</body>'));
    write('content/early/_index.md',[
      '---','title: Early','layout: page-collection-directory-all','params:','  aggregate: /garden',
      '  time_range: {start: "2019-01-01", end: "2020-01-01"}','---',''
    ].join('\n'));
  }
  const session=path.join(workspace,'session');
  fs.mkdirSync(session);
  let last;
  const app=await startPreview({source,workspace:session,tools,parsers,auditInterval:0,
    onResult(row){if(row.action!=='same')last=row}});
  async function get(url){
    const r=await fetch(app.origin+url,{signal:AbortSignal.timeout(10000)});
    assert.equal(r.status,200,url);return r.text();
  }
  async function check(action,content,word,year,price){
    const before=app.active,rev=app.revision;
    if(content)write(key,content);
    const end=Date.now()+75000;
    while(!app.idle||app.revision<rev+(content?1:0)){
      if(Date.now()>end)throw Error('Timed out waiting for '+action);
      await delay(35);
    }
    assert.equal(app.status,200,last?.error);
    assert.equal(app.mode,'fast',last?.fallback);
    assert.equal(last.action,action);
    assert.equal(app.active===before,action==='price'||action==='body'||action==='date');
    for(const feed of ['/garden/','/garden/plants/','/market/']){
      const xml=await get(feed+'index.xml');
      assert.equal((xml.match(/<item>/g)||[]).length,1,feed);
      const expected=feed==='/market/'&&price>2?'AshBody':word;
      assert(xml.includes(expected),feed+' missing '+expected);
    }
    const pagePath='garden/plants/index.html';
    const nav=readBreadcrumbData(await get('/garden/plants/'),{directory:app.active.out,pagePath});
    assert.equal(nav.error,'');
    assert(nav.columns['/garden/'],'The parent column referenced by the page must be published.');
    const garden=await get('/garden/');
    assert(garden.includes('id="module-list-test"'),'Module renderer was shadowed');
    assert(garden.includes(year+'-04-01'),'parent date '+year);
    const llms=await get('/llms.txt');
    if(customLlms){
      const lists=await get('/lists/');
      const oakYear=Number((content??oak).match(/\ndate: (\d{4})-/)[1]);
      checkRow(garden,'/garden/plants/',2,year);
      checkRow(lists,'/lists/mapped/',1,oakYear);
      checkRow(lists,'/lists/custom/',1,oakYear);
      checkRow(lists,'/lists/archive/',2,year);
      const plants=await get('/garden/plants/');
      assert.match(plants,/<meta property="og:image" content="[^"]+\/garden-cover\.png"/);
      assert.match(plants,/\bicon-product\b/);
      assert.match(plants,/aria-current="page" data-root-href="\/garden\/"/);
      const market=await get('/market/');
      const badge=market.match(/<img [^>]*src="([^"]*preview-badge[^"]*\.svg)"/);
      assert(badge,'market list image missing');
      assert.match(await get(badge[1]),/preview-badge/);
      for(const article of ['ash','oak']){
        const html=await get('/p/'+article+'/');
        const current=html.indexOf('data-root-href="/garden/"'),rival=html.indexOf('data-root-href="/rival/"');
        assert(current>=0&&rival>=0);
        assert.equal(current<rival,year===2025,article+' stale root order');
        assert.match(html,/<meta property="og:image" content="[^"]+\/garden-cover\.png"/);
        assert(html.includes('data-parent-date="'+year+'-04-01"'),article+' stale parent date');
      }
      assert.equal((await get('/early/')).includes('/p/oak/'),Boolean(content?.includes('lastmod: 2019-')));
      assert.equal(llms.trim(),'Custom price '+price);
    }else{
      assert.equal(llms.split('/p/oak/').length-1,price>2?2:0,'price-based LLMS cross-listing');
      const xml=await get('/en/sitemap.xml');
      assert.equal(xml.includes('/p/oak/'),price>2,'price-based sitemap membership');
    }
    report({action,word,year,price});
  }
  try{
    await check('reset',null,'OakInitial',2023,2);
    if(customLlms){
      const snapshot=path.join(app.active.dir,'assets/shycomet-preview.json');
      const {columns,sources,members}=JSON.parse(fs.readFileSync(snapshot,'utf8')).en;
      assert.deepEqual(members['/garden'].groups,['/garden/plants']);
      assert.equal(members['/garden'].hasAggregateDescendant,false);
      assert.equal(members['/lists'].hasAggregateDescendant,true);
      assert.deepEqual(members['/market'].refs,['/garden/plants/oak','/garden/plants/ash']);
      assert(columns['/garden/plants/'].iconNames.product);
      assert(columns['/garden/'].iconNames.folder);
      for(const href of ['/garden/plants/','/market/','/lists/mapped/','/lists/archive/']){
        assert(sources['/p/oak/'].includes(columns[href].source.logicalPath),href);
      }
      assert(!sources['/p/oak/'].includes(columns['/early/'].source.logicalPath));
    }
    await check('body',article('oak',2023,'OakChanged'),'OakChanged',2023,2);
    await check('price',article('oak',2023,'OakChanged',7),'OakChanged',2023,7);
    await check('price',article('oak',2023,'OakChanged'),'OakChanged',2023,2);
    if(!customLlms)return;
    await check('rebuild',article('oak',2021,'OakChanged'),'AshBody',2022,2);
    await check('date',article('oak',2020,'OakChanged'),'AshBody',2022,2);
    await check('rebuild',article('oak',2019,'OakChanged'),'AshBody',2022,2);
    await check('rebuild',article('oak',2021,'OakChanged'),'AshBody',2022,2);
    await check('body',article('oak',2021,'OakExcluded'),'AshBody',2022,2);
    await check('date',article('oak',2024,'OakExcluded'),'OakExcluded',2024,2);
    assert.equal(last.sections,1);assert.equal(last.posted,1);
    await check('date',article('oak',2021,'OakExcluded'),'AshBody',2022,2);
    assert.equal(last.sections,1);assert.equal(last.posted,1);
    await check('date',article('oak',2024,'OakExcluded'),'OakExcluded',2024,2);
    await check('body',article('oak',2024,'OakFinal'),'OakFinal',2024,2);
    await check('rebuild',article('oak',2025,'OakFinal'),'OakFinal',2025,2);
    await check('rebuild',article('oak',2024,'OakFinal'),'OakFinal',2024,2);
  }finally{await app.close()}
}

// Different languages share logical paths. A second article may replace
// the maximum for one branch while another branch still owns the root.
export async function checkSectionDates({seed,workspace,tools,parsers}){
  const source=path.join(workspace,'input'),session=path.join(workspace,'session');
  const files=scan(seed);
  for(const k of files.keys()){
    if(k.startsWith('content/')&&!/^content\/_index(?:\.[^.]+)?\.md$/.test(k))files.delete(k);
  }
  copySite(files,source);
  fs.mkdirSync(session);
  function write(key,text){
    const f=path.join(source,'content',key);
    fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);
  }
  for(const ext of ['md','zh.md']){
    for(const dir of ['grove','grove/north','grove/south','shelf/sets',
      'shelf/sets/middle','shelf/sets/right']){
      write(dir+'/_index.'+ext,'---\ntitle: '+dir+'\nlayout: page-collection-directory\n---\n');
    }
    write('shelf/sets/left/_index.'+ext,'---\ntitle: shelf/sets/left\nlayout: page-collection-directory\nparams: {slots: [breadcrumb, meta]}\n---\n');
    write('shelf/_index.'+ext,'---\ntitle: Shelf\nweight: 91\nlayout: page-collection-directory\n---\n');
  }
  write('shelf/sets/middle/_map.toml','refs = ["/grove/south/ash"]\n');
  // Both branches receive Oak. Their common ancestor counts it only once.
  for(const branch of ['left','right']){
    write('shelf/sets/'+branch+'/_map.toml','refs = ["/grove/north/oak"]\n');
  }
  write('picked/_index.md','---\ntitle: Picked\nweight: 88\nlayout: page-collection-directory\n---\n');
  write('picked/_map.toml','refs = ["/grove/south/ash"]\n');
  // A wall renders its child section's Date in the card itself.
  write('board/_index.md','---\ntitle: Board\nweight: 73\nlayout: page-collection-wall\n---\n');
  write('board/wood/_index.md','---\ntitle: Wood\nlayout: page-collection-directory\n---\n');
  const card='board/wood/cedar.md';
  function save(file,year,body,amount=2){
    const name=path.basename(file).split('.')[0];
    const params=name==='oak'?'params: {robots: noindex}\n':
      name==='cedar'?'params:\n  offer:\n    amount: '+amount+'\n    currency: USD\n':'';
    write(file,'---\nlayout: page-article-rss\ntitle: '+name+'\nurl: posts/'+name+'/\n'+
      'date: '+(file===card?year:2021)+'-04-01\nlastmod: '+year+'-04-01\n'+params+'---\n\n'+(body??name)+'\n');
  }
  const north='grove/north/oak.md',south='grove/south/ash.md',zh='grove/north/oak.zh.md';
  for(const f of [north,south,zh,'grove/south/ash.zh.md','grove/south/birch.md',card])save(f,2021);
  write('grove/south/example.md','---\ntitle: Example\nlayout: page-article-norss\nurl: posts/example/\n'+
    'date: 2019-01-01\nlastmod: 2019-01-01\n---\n\nExample {{ .Parent.Lastmod }}\n');
  let last;
  const app=await startPreview({source,workspace:session,tools,parsers,auditInterval:0,
    onResult(row){if(row.action!=='same')last=row}});
  async function ready(rev){
    const end=Date.now()+60000;
    while(!app.idle||app.revision<=rev){
      if(Date.now()>end)throw Error('waiting for section dates');
      await delay(30);
    }
    assert.equal(app.status,200,last?.error);
    assert.equal(app.mode,'fast',last?.fallback);
  }
  try{
    await ready(-1);
    const backend=app.active;
    const read=file=>fs.readFileSync(path.join(backend.out,file),'utf8');
    assert.match(read('posts/example/index.html'),/\{\{ \.Parent\.Lastmod \}\}/);
    const xml=()=>['en/sitemap.xml','zh/sitemap.xml','sitemap.xml'].map(read);
    const baseline=xml();
    const structure=files=>files.map(doc=>doc.replace(/<lastmod>[^<]+<\/lastmod>/g,''));
    const lists=()=>['llms.txt','zh/llms.txt'].map(name=>[
      read(name),fs.statSync(path.join(backend.out,name),{bigint:true}).mtimeNs
    ]);
    const original=lists();
    assert.equal(original[0][0].split('/posts/ash/').length-1,3);
    function check(northYear,southYear,zhYear){
      const [en,cn,index]=xml();
      assert.deepEqual(structure([en,cn,index]),structure(baseline),'URL order and alternate links');
      function expectDate(text,slug,year){
        assert(text.includes(slug+'</loc>'),slug);
        const value=text.split(slug+'</loc>')[1].match(/^\s*<lastmod>([^T]+)/)?.[1];
        assert.equal(value,year+'-04-01',slug);
      }
      for(const [lang,doc,prefix,n,s] of [['en',en,'/',northYear,southYear],['zh',cn,'/zh/',zhYear,2021]]){
        const sets=prefix+'shelf/sets/',pagePath=sets.slice(1)+'left/index.html';
        checkRow(read(prefix.slice(1)+'shelf/index.html'),sets,2,Math.max(n,s));
        const html=read(sets.slice(1)+'index.html');
        for(const branch of ['left','middle','right'])checkRow(html,sets+branch+'/',1,branch==='middle'?s:n);
        // The main list stores dates. Navigation fragments store their sort ranks.
        const nav=readBreadcrumbData(read(pagePath),{directory:backend.out,pagePath});
        assert.equal(nav.error,'');
        const rows=nav.columns['/shelf/sets/']?.rows;
        assert(rows,sets+' missing navigation column');
        const ranks=['left','middle','right'].map(name=>rows.find(row=>row.href===sets+name+'/')?.sort_date);
        // Equal dates sort by name, otherwise the two Oak rows move together.
        const expected=n===s?['1','2','3']:n>s?['2','1','3']:['1','3','2'];
        assert.deepEqual(ranks,expected,sets);
        assert(!doc.includes('/posts/oak/'));
        expectDate(doc,app.origin+prefix+'grove/north/',n);
        expectDate(doc,app.origin+prefix+'grove/south/',s);
        expectDate(doc,app.origin+prefix+'posts/ash/',s);
        expectDate(doc,app.origin+prefix+'grove/',Math.max(n,s));
        expectDate(doc,app.origin+prefix,Math.max(n,s));
        expectDate(index,'/'+lang+'/sitemap.xml',Math.max(n,s));
      }
    }
    async function update(file,year,body){
      const rev=app.revision;save(file,year,body);
      await ready(rev);
      assert(app.active===backend);
      assert.equal(last.action,'date');
      assert.equal(last.sections,file===card?1:0);
      assert(last.posted>0);
    }
    check(2021,2021,2021);
    // Birch still owns the maximum. With no section override, only Ash's
    // own URL changes. Its translations, position and the index stay intact.
    for(const year of [2020,2021]){
      const rev=app.revision;save(south,year);await ready(rev);
      assert.equal(app.active,backend);
      assert.equal(last.action,'date');
      assert.equal(last.posted,0);
      const [en,cn,index]=baseline;
      const expected=en.replace(/(\/posts\/ash\/<\/loc>\s*<lastmod>)2021-/,(_,prefix)=>prefix+year+'-');
      if(year===2020)assert.notEqual(expected,en);
      assert.deepEqual(xml(),[expected,cn,index]);
    }
    await update(north,2024);check(2024,2021,2021);
    const rev=app.revision;
    save(north,2024,'Edited');await ready(rev);
    assert.equal(last.action,'body');check(2024,2021,2021);
    // The previous runner-up must also wake the common ancestor.
    await update(south,2025);check(2024,2025,2021);
    await update(south,2023);check(2024,2023,2021);
    await update(zh,2025);check(2024,2023,2025);
    await update(north,2021,'Edited');check(2021,2023,2025);
    await update(zh,2021);check(2021,2023,2021);
    await update(south,2021);assert.deepEqual(xml(),baseline);
    for(const amount of [7,2]){
      const rev=app.revision;save(card,2021,undefined,amount);await ready(rev);
      assert.equal(last.action,'price');
    }
    assert.deepEqual(lists(),original,'a date, price or body edit rewrote llms.txt');
    const wall=read('board/index.html');
    await update(card,2022);
    const stamp=Date.parse('2022-04-01T00:00:00Z')/1000;
    assert(read('board/index.html').includes('data-wall-date="'+stamp+'"'));
    await update(card,2021);
    assert.equal(read('board/index.html'),wall);
    assert.deepEqual(xml(),baseline);

    // Fields consumed by llms.txt start a new generation. Verify that both
    // the physical section and the mapped section use the fresh posting.
    const mainScript=fs.readdirSync(path.join(backend.out,'js')).find(name=>/^main\.[a-f0-9]+\.js$/.test(name));
    assert(mainScript);
    async function replace(key,text){
      const rev=app.revision,prev=app.active;
      write(key,text);await ready(rev);
      assert.equal(last.action,'rebuild');
      assert.notEqual(app.active,prev);
      // A page opened before rebuilding should still load unchanged scripts.
      const script=await fetch(app.origin+'/js/'+mainScript);
      assert.equal(script.status,200,mainScript);
      await script.arrayBuffer();
      const list=name=>fs.readFileSync(path.join(app.active.out,name),'utf8');
      assert.equal(list('zh/llms.txt'),original[1][0]);
      return list('llms.txt');
    }
    const ash=fs.readFileSync(path.join(source,'content',south),'utf8');
    const willow=ash.replace('title: ash','title: Willow\ndescription: Willow description');
    const changed=await replace(south,willow);
    assert.equal(changed.split('[Willow]').length-1,3);
    assert.equal(changed.split('Willow description').length-1,3);
    const hidden=await replace(south,willow.replace('title: Willow','title: Willow\nparams: {robots: noindex}'));
    assert(!hidden.includes('/posts/ash/'));
    assert.equal(await replace(south,ash),original[0][0]);
    const mapped=await replace('picked/_map.toml','refs = ["/grove/south/example"]\n');
    assert.equal(mapped.split('/posts/ash/').length-1,2);
    assert.equal(mapped.split('/posts/example/').length-1,2);
  }finally{await app.close()}
}
