import assert from 'node:assert/strict';
import {openArticle} from '../_shared/page.mjs';

export async function check({page,baseUrl,options}) {
  await openArticle(page,baseUrl+options.page);
  const path=page.locator('.document-print-path'),source=page.locator('.document-print-source');
  assert.ok(await path.isHidden()&&await source.isHidden(),'Print path and source must stay hidden on screen.');
  const dates=page.locator('#document-aside time'),dateCount=await dates.count();
  await page.emulateMedia({media:'print'});
  try {
    assert.ok(await path.isVisible()&&await source.isVisible(),'Print must show the article path and source.');
    assert.equal(await path.locator('bdi').first().textContent(),await page.locator('[data-root-navigation]').getAttribute('aria-label'));
    const canonical=await page.locator('link[rel="canonical"]').getAttribute('href');
    assert.equal(await source.getAttribute('href'),canonical,'Printed source must link to the canonical URL.');
    assert.equal(await source.textContent(),canonical,'Printed source must spell out the canonical URL.');
    assert.equal(await dates.filter({visible:true}).count(),dateCount,'Print must retain article dates.');
    for(const selector of ['.page-rail','.breadcrumb-column','#document-aside-toggle','#document-aside-close',
      '.document-toc','.document-toc-heading','.document-meta__row--breadcrumb','.document-meta__row--resources'])
      assert.equal(await page.locator(selector).filter({visible:true}).count(),0,'Print must hide screen-only controls: '+selector);
    const state=await page.evaluate(()=>{
      const main=document.querySelector('.page-content'),aside=document.querySelector('#document-aside');
      const box=selector=>document.querySelector(selector).getBoundingClientRect(),paper=box('.page');
      const fullWidth=['.page-content','.document-heading','article.prose','#document-aside'].every(selector=>{
        const bounds=box(selector);
        return Math.abs(bounds.left-paper.left)<=1&&Math.abs(bounds.right-paper.right)<=1;
      });
      const content=main.getBoundingClientRect(),meta=aside.getBoundingClientRect();
      return {fullWidth,below:meta.top>=content.bottom,
        pathAbove:box('.document-print-path').bottom<=content.top,sourceBelow:box('.document-print-source').top>=meta.bottom,
        overflow:getComputedStyle(aside).overflowY,clipped:aside.scrollHeight>aside.clientHeight+1||main.scrollHeight>main.clientHeight+1};
    });
    assert.ok(state.below&&state.overflow==='visible'&&!state.clipped,'Print must put the aside below the full article without clipping.');
    assert.ok(state.fullWidth,'Print must use the full page width for the article and dates.');
    assert.ok(state.pathAbove&&state.sourceBelow,'Print must place the path before the title and the source after the dates.');
    return {page:options.page,...state};
  } finally {await page.emulateMedia({media:'screen'});}
}
