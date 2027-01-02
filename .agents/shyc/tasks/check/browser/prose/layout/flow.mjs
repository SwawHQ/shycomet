import assert from 'node:assert/strict';

const image='<img width="16" height="16" alt="Sample">';
const blocks={
  paragraph:'<p>Ordinary text.</p>',
  inline:'<p>Inline '+image.replace('<img','<img class="md-inline-image"')+' text.</p>',
  image:'<p>'+image+'</p>',
  linked:'<p><a class="md-image-link">'+image+'</a></p>',
  responsive:'<p><a class="md-image-link"><picture class="md-responsive-image">'+image+'</picture></a></p>',
  quote:'<blockquote><p>Quoted text.</p></blockquote>',
  table:'<table><tbody><tr><td>Table text.</td></tr></tbody></table>',
  code:'<div class="highlight"><pre><code>const value = 1;</code></pre></div>',
  pre:'<pre><code>Plain code.</code></pre>'
};
const framed=['image','linked','responsive','quote','table','code','pre'];
const pairs=[
  ...['h2','h3'].flatMap(heading=>Object.keys(blocks).map(name=>[heading,name])),
  ...['paragraph',...framed].flatMap(left=>framed.map(right=>[left,right]))
];
const {paragraph,pre,table}=blocks;
const spacer='<div class="md-spacer" aria-hidden="true"></div>';
const inlineCode='<p>Text <code>gyp</code></p>';
const caption='<p class="md-caption">Caption</p>';
const mixed=paragraph+blocks.linked+caption+'<h3>Heading</h3>'+pre+'<hr>'+table;
const html=pairs.map(([left,right])=>(blocks[left]??`<${left}>Heading</${left}>`)+blocks[right]).join('')
  +blocks.image+caption
  +paragraph+'<hr>'+paragraph
  +'<blockquote>'+pre+table+'<h3>Heading</h3>'+paragraph+'</blockquote>'
  +'<details open><summary>Details</summary><h3>Heading</h3>'+paragraph+'<h3>Heading</h3>'+pre+'</details>'
  +paragraph+spacer+paragraph+pre+spacer+paragraph
  +'<h3>Definition</h3><dl><dt>Term</dt><dd>'+pre+spacer+paragraph+'</dd></dl>'
  +'<h3>Heading</h3><h4>Subheading</h4>'
  +'<ul data-levels><li>One<ul><li>Nested<ul><li><input type="checkbox" disabled> Task</li></ul></li></ul></li><li>Two</li></ul>'
  +'<ol><li>'+paragraph+paragraph+'</li><li>'+paragraph+'</li></ol>'
  +[8,98,998].map(start=>'<ol start="'+start+'"><li>First<ul><li>Nested</li></ul></li><li>Second</li><li>Third</li></ol>').join('')
  +'<ol>'+'<li>Item</li>'.repeat(100)+'</ol>'
  +framed.map(name=>'<ul data-tail="'+name+'"><li>'+paragraph+blocks[name]+'</li><li>'+paragraph+blocks[name]+'</li></ul>'+paragraph).join('')
  +'<dl><dt>Term</dt><dd>'+mixed+'</dd><dt>Next</dt><dd>Text</dd></dl>'
  +'<section>'+mixed+'</section>'+paragraph
  +'<div data-first-images><ul><li>First</li><li>'+blocks.image+'</li></ul>'
  +'<dl><dt>Term</dt><dd>'+blocks.image+'</dd><dt>Inline</dt><dd>'+blocks.inline+'</dd></dl></div>'
  +'<a>'+image+'</a><a>Link</a>'
  +'<p>Text<sup><a class="footnote-ref" href="#fn:1">1</a></sup></p>'
  +inlineCode+'<table><tbody><tr><td>'+inlineCode+'</td></tr></tbody></table>';

function measureFlow(original,{kind,size,html,pairs}) {
  const root=document.documentElement,rootSize=root.style.fontSize;
  const prose=document.createElement(kind==='article'?'article':'div');
  prose.className=kind==='plain'?'prose':'prose '+kind;
  prose.style.inlineSize=original.style.inlineSize;
  prose.innerHTML=html;
  original.replaceWith(prose);
  try {
    root.style.fontSize=size+'px';
    // 用浏览器解析主题的 rem 和 calc()，避免以默认字号的像素值作比较。
    const probe=document.createElement('span');
    prose.append(probe);
    const length=name=>{
      probe.style.paddingTop='var(--'+name+')';
      return parseFloat(getComputedStyle(probe).paddingTop);
    };
    const spacing={step:length('space-step'),edge:length('prose-edge-compensation'),
      paragraph:length('paragraph-gap'),section:length('section-gap'),compact:length('prose-compact-gap')};
    const gap=(a,b=a.nextElementSibling)=>b.getBoundingClientRect().top-a.getBoundingClientRect().bottom;
    // 先测正文直接子块，再单独核对嵌套容器。
    const gaps=[],adjacent=[];
    pairs.forEach(([left,right],index)=>{
      const actual=gap(prose.children[2*index]);
      if(left==='h2'||left==='h3')gaps.push({sample:left+'-'+right,actual});
      else adjacent.push({pair:left+'-'+right,gap:actual});
    });
    const hr=prose.querySelector('hr'),caption=prose.querySelector('p.md-caption');
    const [spacer,codeSpacer,definitionSpacer]=prose.querySelectorAll('.md-spacer');
    const acrossSpacer=el=>gap(el.previousElementSibling,el.nextElementSibling);
    const intro={};
    if(kind==='collection-body'||kind==='preferences-body') {
      const list=document.createElement('div');
      list.className='item-list';
      list.style.setProperty('--item-row-gap','3px');
      list.innerHTML='<div>Last item</div><div class="prose '+kind+'"></div>';
      const body=list.lastElementChild;
      prose.after(list);
      try {
        const title=kind==='collection-body'?'<h1 class="column-heading">Column</h1>':'';
        body.innerHTML=title+'<p>First paragraph</p>';
        intro.list=gap(list.firstElementChild,body.firstElementChild);
        if(title)intro.title=gap(body.firstElementChild);
        else {
          body.innerHTML='<h2>Heading</h2>';
          intro.heading=gap(list.firstElementChild,body.firstElementChild);
        }
      } finally {list.remove();}
    }
    const mixedGaps=['dl:last-of-type > dd:first-of-type','section'].map(selector=>{
      const container=prose.querySelector(selector);
      const item=tag=>container.querySelector(tag);
      return {container:container.localName,first:gap(container.previousElementSibling,container.firstElementChild),
        caption:gap(item('p.md-caption').previousElementSibling),heading:gap(item('h3')),
        beforeRule:gap(item('pre')),afterRule:gap(item('hr')),last:gap(container.lastElementChild,container.nextElementSibling)};
    });
    const codeLines=[':scope > pre',':scope > .highlight > pre'].map(selector=>{
      const pre=prose.querySelector(selector);
      return {selector,height:pre.clientHeight,line:parseFloat(getComputedStyle(pre.querySelector('code')).lineHeight)};
    });
    const inlineLines=[':scope > p:has(> code)','td > p','p:has(> sup)'].map(selector=>{
      const p=prose.querySelector(selector);
      return {selector,height:p.getBoundingClientRect().height,line:parseFloat(getComputedStyle(p).lineHeight)};
    });
    const listTails=[...prose.querySelectorAll('ul[data-tail]')].map(list=>{
      const first=list.firstElementChild,last=list.lastElementChild;
      return {block:list.dataset.tail,between:gap(first.lastElementChild,last),after:gap(last.lastElementChild,list.nextElementSibling)};
    });
    const rtl=getComputedStyle(prose).direction==='rtl';
    const start=node=>node.getBoundingClientRect()[rtl?'right':'left'];
    const levels=prose.querySelector('ul[data-levels]');
    const offsets=[...levels.querySelectorAll('li, input')].map(node=>(start(node)-start(levels))*(rtl?-1:1));
    const term=prose.querySelector('dl:last-of-type > dt:last-of-type');
    const quote=getComputedStyle(prose.querySelector('blockquote'));
    // 最后一项可能刚好进位，比较文字起点和实际字体下的序号宽度。
    const indents=[...prose.querySelectorAll(':scope > ol')].map(ol=>{
      const last=ol.lastElementChild,number=ol.start+ol.children.length-1;
      probe.textContent=number+'.';
      const range=document.createRange();
      range.selectNodeContents(last.querySelector('p')??last);
      const nested=ol.querySelector('ul > li');
      return {number,marker:probe.getBoundingClientRect().width,offset:Math.abs(start(range)-start(ol)),
        nested:nested&&(start(nested)-start(ol))*(rtl?-1:1)};
    });
    const details=prose.querySelector('details');
    const firstImages=prose.querySelector('[data-first-images]');
    const h4=prose.querySelector('h4');
    const common={
      beforeRule:gap(hr.previousElementSibling),afterRule:gap(hr),
      quote:gap(prose.querySelector('blockquote > pre')),quoteText:gap(prose.querySelector('blockquote > h3')),
      quoteStart:parseFloat(quote.paddingInlineStart),quoteEnd:parseFloat(quote.paddingInlineEnd),
      summaryIndent:start(details.firstElementChild)-start(details),
      detailsIndent:(start(details.querySelector('h3'))-start(details))*(rtl?-1:1),
      detailsText:gap(prose.querySelector('details > h3')),
      detailsCode:gap(prose.querySelector('details > h3:last-of-type')),
      detailsTail:gap(details.lastElementChild,details.nextElementSibling),
      spacer:acrossSpacer(spacer),codeSpacer:acrossSpacer(codeSpacer),
      definitionIndent:(start(term.nextElementSibling)-start(term))*(rtl?-1:1),
      definitionGap:gap(term),definitionSpacer:acrossSpacer(definitionSpacer),
      listFirstImage:gap(firstImages.querySelector('li'),firstImages.querySelector('li img')),
      definitionFirstImage:gap(firstImages.querySelector('dt'),firstImages.querySelector('dd img')),
      definitionInline:gap(firstImages.querySelector('dt:last-of-type'),firstImages.querySelector('dd:last-of-type p')),
      headings:gap(h4.previousElementSibling),
      tightItems:gap(prose.querySelector('ul > li')),
      looseItems:gap(prose.querySelector('ol > li')),
      sublist:parseFloat(getComputedStyle(prose.querySelector('li > ul')).marginBlockStart),
      linkedImage:parseFloat(getComputedStyle(prose.querySelector(':scope > a > img')).marginBlockEnd)
    };
    details.open=false;
    common.closedTail=gap(details.firstElementChild,details.nextElementSibling);
    return {kind,size,spacing,gaps,adjacent,codeLines,inlineLines,common,intro,mixedGaps,listTails,offsets,indents,
      h4Weight:getComputedStyle(h4).fontWeight,captionGap:gap(caption.previousElementSibling),
      images:[...prose.querySelectorAll(':is(h2,h3) + p img:not(.md-inline-image)')].map(image=>({
        margin:getComputedStyle(image).marginBlock,
        offset:image.getBoundingClientRect().top-image.closest('p').getBoundingClientRect().top
      })),fonts:Object.fromEntries(['blockquote p','td','pre code','p.md-caption'].map(selector=>
        [selector,parseFloat(getComputedStyle(prose.querySelector(selector)).fontSize)]))};
  } finally {
    prose.replaceWith(original);
    root.style.fontSize=rootSize;
  }
}

export async function checkFlow(page) {
  const results=[];
  for(const kind of ['article','collection-body','preferences-body','plain']) {
    for(const size of [15,20]) {
      const state=await page.locator('.prose').evaluate(measureFlow,{kind,size,html,pairs});
      const {spacing,common,intro}=state;
      const {edge,paragraph,section,compact}=spacing;
      assert.equal(state.h4Weight,'400','H4 must use regular weight in '+kind+' prose.');
      for(const {selector,height,line} of state.codeLines)assert.ok(Math.abs(height-line)<1,
        'Single-line code blocks must fit one line without extra baseline space: '+JSON.stringify({kind,size,selector,height,line}));
      for(const {selector,height,line} of state.inlineLines)assert.ok(Math.abs(height-line)<.1,
        'Inline code and footnote references must not increase line height: '+JSON.stringify({kind,size,selector,height,line}));
      for(const image of state.images)assert.deepEqual(image,state.images[0],
        'Responsive and ordinary images must share their paragraph spacing.');
      const captionGap=edge*(1-state.fonts['p.md-caption']/size);
      assert.ok(Math.abs(state.captionGap-captionGap)<1,
        'Caption spacing must compensate for its smaller line box: '+JSON.stringify({kind,size,actual:state.captionGap,expected:captionGap}));
      for(const gap of state.gaps) {
        const [heading,name]=gap.sample.split('-');
        const text=name==='paragraph'||name==='inline';
        const expected=(heading==='h2'?section:spacing.step)+(text?0:edge);
        const extra=gap.actual-state.gaps.find(item=>item.sample===heading+'-paragraph').actual;
        assert.ok(Math.abs(gap.actual-expected)<1&&(text?Math.abs(extra)<1:extra>=size*.25&&extra<=size*.5),
          'Heading spacing must compensate for text line boxes next to blocks: '+JSON.stringify({...gap,expected,extra,kind,size}));
      }
      for(const pair of state.adjacent) {
        const expected=paragraph+(pair.pair.startsWith('paragraph-')?edge:2*edge);
        assert.ok(Math.abs(pair.gap-expected)<1,
          'Paragraph and block spacing must match equivalent pairs: '+JSON.stringify({...pair,expected,kind,size}));
      }
      const expected={beforeRule:section+edge,afterRule:section+edge,quote:compact+2*edge,
        quoteStart:.4*size,quoteEnd:.4*size,quoteText:spacing.step,
        summaryIndent:0,detailsIndent:.8*size,
        detailsText:spacing.step,detailsCode:spacing.step+edge,detailsTail:paragraph+edge,closedTail:paragraph,
        spacer:2*paragraph,codeSpacer:2*paragraph+edge,
        definitionIndent:.8*size,definitionGap:0,definitionSpacer:2*paragraph+edge,
        listFirstImage:paragraph,definitionFirstImage:paragraph+edge,definitionInline:0,
        headings:section,tightItems:compact,looseItems:paragraph,
        sublist:compact,linkedImage:paragraph+edge};
      for(const [sample,actual] of Object.entries(common))assert.ok(Math.abs(actual-expected[sample])<1,
        'Prose spacing must preserve block and line-box gaps: '+JSON.stringify({sample,actual,expected:expected[sample],kind,size}));
      assert.ok([0,.8,1.6,1.6,0].every((rem,i)=>Math.abs(state.offsets[i]-rem*size)<.1),
        'List markers and task boxes must start at the text edge and step by 0.8rem: '+JSON.stringify({kind,size,offsets:state.offsets}));
      const [short,...long]=state.indents;
      for(const item of long) {
        assert.ok(item.offset>short.offset&&item.offset>=item.marker+.25*size,
          'Long lists must fit the final number and a gap without widening short lists: '+JSON.stringify({kind,size,short,item}));
        if(item.nested!==null)assert.ok(Math.abs(item.nested-.8*size)<.1,
          'A wider number must not push a nested list further in: '+JSON.stringify({kind,size,item}));
      }
      for(const tail of state.listTails)assert.ok([tail.between,tail.after].every(gap=>Math.abs(gap-paragraph-edge)<1),
        'Framed list endings must retain one edge compensation before the next item or paragraph: '+JSON.stringify({kind,size,...tail}));
      for(const nested of state.mixedGaps) {
        const gaps={first:0,caption:captionGap,heading:spacing.step+edge,
          beforeRule:section+2*edge,afterRule:section+2*edge,last:paragraph+edge};
        for(const [sample,value] of Object.entries(gaps))assert.ok(Math.abs(nested[sample]-value)<1,
          'Nested prose spacing: '+JSON.stringify({kind,size,container:nested.container,sample,actual:nested[sample],expected:value}));
      }
      for(const [sample,actual] of Object.entries(intro))assert.ok(Math.abs(actual-(sample==='title'?compact:section))<1,
        'List explanations must leave one section gap and a compact title gap: '+JSON.stringify({sample,actual,kind,size}));
      results.push(state);
    }
    const [small,large]=results.filter(result=>result.kind===kind);
    for(const selector of Object.keys(small.fonts))assert.ok(Math.abs(large.fonts[selector]/small.fonts[selector]-20/15)<.01,
      'Prose fonts must scale with the base size: '+selector+' ('+kind+')');
    for(const name of Object.keys(small.spacing))assert.ok(Math.abs(large.spacing[name]-small.spacing[name]*20/15)<1,
      'Prose spacing must scale with the base size: '+name+' ('+kind+')');
  }
  return results;
}
