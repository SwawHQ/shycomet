import assert from 'node:assert/strict';
import {readRootState} from '../../nav/_shared/root.mjs';
import {afterPaint} from '../../_shared/viewport.mjs';

export async function waitCanvasIdle(page) {
  await afterPaint(page);await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-scrolling'));
}

// Positive inline offsets let both reading directions use the same assertions.
export const readCanvas=async page=>({...await page.evaluate(()=>{
  const view=window.visualViewport,rtl=getComputedStyle(document.documentElement).direction==='rtl';
  const direction=rtl?-1:1,viewport=view?.width||innerWidth,rect=node=>{
    const box=node.getBoundingClientRect();
    const x=box.x-(view?.offsetLeft||0),right=box.right-(view?.offsetLeft||0);
    return {x:rtl?viewport-right:x,y:box.y-(view?.offsetTop||0),width:box.width,right:rtl?viewport-x:right};
  };
  const content=document.querySelector('main.page-content'),nav=document.querySelector('[data-root-navigation]');
  const main=rect(content),start=content.querySelector(':scope > #main'),article=content.querySelector(':scope > article.prose');
  const columns=[...document.querySelectorAll('.page-shell > nav[data-breadcrumb-column]')];
  const probe=window.__shycCanvasStartup;
  if(probe?.shifts)for(const entry of probe.shifts.takeRecords())if(!entry.hadRecentInput)probe.layoutShift+=entry.value;
  const collection=content.classList.contains('slot-main--collection');
  const breadcrumbContent=columns.map(column=>{
    return {href:column.dataset.breadcrumbCollectionHref,
      rows:[...column.querySelectorAll('[data-list-entry]')].map(link=>({path:new URL(link.href).pathname,text:link.textContent.trim()}))};
  });
  return {direction,main,nav:rect(nav),columns:columns.map(rect),mainDocumentX:main.x+direction*(view?.pageLeft??scrollX),
    start:start?rect(start):null,article:article?rect(article):null,
    canvasOffsetX:direction*(view?.pageLeft??scrollX)||0,canvasOffsetY:view?.pageTop??scrollY,readingY:content.scrollTop,
    viewport:view?.width||innerWidth,maxX:document.scrollingElement.scrollWidth-(view?.width||innerWidth),
    directoryMetadata:[...document.querySelectorAll('.document-meta__row--breadcrumb')].map(node=>({ariaLabel:node.getAttribute('aria-label'),html:node.innerHTML})),
    entryPending:document.documentElement.hasAttribute('data-breadcrumb-pending'),
    collection,breadcrumbContent,
    layoutShift:probe?.layoutShift??null,
    parsed:probe?.parsed??null,firstFrameX:probe?.firstFrameX==null?null:direction*probe.firstFrameX,domContentLoaded:probe?.domContentLoaded??null,
    reservedColumnsRetained:!!probe?.columns.length&&probe.columns.length===columns.length
      &&probe.columns.every((column,index)=>column===columns[index]&&column.isConnected),
    breadcrumbAccessible:columns.length>0&&columns.every((column,index)=>!column.hasAttribute('aria-hidden')
      &&column.tabIndex===0&&!column.hasAttribute('role')&&column.getAttribute('aria-label')?.startsWith((index+1)+' · '))};
}),root:await readRootState(page)});

export async function panCanvas(page,left) {
  await page.locator('.page-content').evaluate((column,left)=>{
    const previous=column.style.scrollMarginInlineStart;
    const rtl=getComputedStyle(document.documentElement).direction==='rtl',box=column.getBoundingClientRect();
    column.style.scrollMarginInlineStart=(rtl?document.documentElement.clientWidth-box.right-scrollX:box.left+scrollX)-left+'px';
    column.scrollIntoView({inline:'start',block:'nearest',behavior:'instant'});
    column.style.scrollMarginInlineStart=previous;
  },left);
}

// Measure from the shell's logical start. Its scrollable tail can extend past
// its box, even when the no-script RTL page scrolls on body.
export const readCanvasTail=page=>page.evaluate(()=>{
  const shell=document.querySelector('.page-shell'),style=getComputedStyle(shell);
  const view=window.visualViewport,offset=view?.offsetLeft??0,viewport=view?.width??innerWidth;
  const rtl=style.direction==='rtl',rect=node=>{
    const box=node.getBoundingClientRect();
    return rtl?{start:viewport-box.right+offset,end:viewport-box.left+offset}
      :{start:box.left-offset,end:box.right-offset};
  };
  const columns=[...shell.querySelectorAll(':scope > .page-content,:scope > .document-aside')]
    .filter(node=>node.getClientRects().length);
  const last=columns.at(-1);
  const mainLeft=rect(columns[0]).start,lastRight=rect(last).end+parseFloat(getComputedStyle(last).marginInlineEnd);
  const padding=parseFloat(style.paddingInlineEnd);
  return {mainLeft,lastRight,readingWidth:lastRight-mainLeft,viewport,rtl,padding,
    edge:parseFloat(getComputedStyle(document.body).paddingInlineStart),
    canvasWidth:document.querySelector('.page').getBoundingClientRect().width,
    tail:shell.scrollWidth-(lastRight-rect(shell).start)-padding};
});

export async function assertCanvasEnd(page) {
  const scripting=await page.evaluate(()=>{
    const direction=getComputedStyle(document.documentElement).direction==='rtl'?-1:1;
    let scroller=document.querySelector('.page-content').parentElement;
    while(scroller&&scroller!==document.scrollingElement
      &&!(/auto|scroll/.test(getComputedStyle(scroller).overflowX)&&scroller.scrollWidth>scroller.clientWidth+1))scroller=scroller.parentElement;
    scroller??=document.scrollingElement;
    if(scroller===document.scrollingElement)scrollTo({left:direction*scroller.scrollWidth,top:0,behavior:'instant'});
    else scroller.scrollTo({left:direction*scroller.scrollWidth,top:0,behavior:'instant'});
    return matchMedia('(scripting: enabled)').matches;
  });
  if(scripting)await afterPaint(page);
  const state=await readCanvasTail(page);
  assert.ok(Math.abs(state.tail-Math.max(0,state.canvasWidth-state.readingWidth))<=1,'Tail space must fill only the unused canvas width: '+JSON.stringify(state));
  if(state.readingWidth<=state.canvasWidth+1)assert.ok(Math.abs(state.mainLeft-state.edge)<=1,
    'At the canvas end, the main column must align with the page edge: '+JSON.stringify(state));
  else {
    assert.ok(Math.abs(state.tail)<=1,'Reading columns wider than the canvas must have no tail space.');
    assert.ok(Math.abs(state.lastRight-state.viewport+state.padding)<=1,'At the canvas end, the last column must reach the inline-end page edge.');
  }
  return state;
}

export async function waitForCanvasX(page,x,label='Canvas position') {
  try {await page.waitForFunction(x=>Math.abs((window.visualViewport?.pageLeft??scrollX)*(getComputedStyle(document.documentElement).direction==='rtl'?-1:1)-x)<=1,x);}
  catch(error) {
    const actual=await page.evaluate(()=>({x:window.visualViewport?.pageLeft??scrollX,scrollX,offset:window.visualViewport?.offsetLeft}));
    throw new Error(label+': expected '+x+', actual '+JSON.stringify(actual)+'. '+error.message);
  }
}
