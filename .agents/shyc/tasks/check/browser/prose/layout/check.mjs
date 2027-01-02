import assert from 'node:assert/strict';
import {setTheme} from '../../_shared/theme.mjs';
import {tableSamples,checkTableStyles} from './tables.mjs';
import {checkFlow} from './flow.mjs';
import {checkPrint} from './print.mjs';

// 在真实加载折叠脚本的页面，用固定的短内容复现贴底开合，不依赖文章长度。
async function checkDetails(page) {
  const prose=page.locator('.prose:has(details)');
  if(!await prose.count())return;
  await page.emulateMedia({reducedMotion:'no-preference'});
  const samples=await prose.evaluate(node=>{
    node.innerHTML='<div></div><details open><summary>Details</summary><p>First</p><p>Second</p></details>';
    const main=node.closest('main'),details=node.lastElementChild,summary=details.firstElementChild;
    node.firstElementChild.style.height=main.clientHeight+'px';
    main.scrollTop=main.scrollHeight;
    const top=el=>el.getBoundingClientRect().top;
    const read=()=>[top(summary),top(summary.nextElementSibling),details.getBoundingClientRect().height,
      getComputedStyle(details,'::details-content').contentVisibility];
    const values=[read()];
    // 固定在过渡的四分之一处采样，捕捉摘要行先拉伸再复原的问题。
    for(let i=0;i<2;i++) {
      summary.click();
      const animations=details.getAnimations({subtree:true});
      for(const animation of animations)animation.currentTime=animation.effect.getComputedTiming().endTime/4;
      values.push(read());
      for(const animation of animations)animation.finish();
      values.push(read());
    }
    main.scrollTop=0;
    return values;
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  const [open,closing,closed,opening,reopened]=samples;
  assert.ok(samples.every(([y])=>Math.abs(y-open[0])<1),'Toggling at the scroll limit must keep the summary in place.');
  for(const frame of [closing,opening])assert.ok(frame[2]>closed[2]&&frame[2]<open[2],
    'Details must transition between the two heights: '+JSON.stringify(samples));
  for(const frame of [closing,opening,reopened])assert.ok(Math.abs(frame[1]-open[1])<1,
    'The first line must stay fixed while details change height: '+JSON.stringify(samples));
  assert.ok(closed[2]<open[2]&&reopened[2]===open[2],'Details must collapse and restore their original height.');
  assert.equal(closed[3],'hidden','Closed details must use content visibility so text stays searchable.');
  assert.ok([closing,opening,reopened].every(frame=>frame[3]==='visible'),'Content must remain visible during both transitions.');
}

export async function check({page,baseUrl,options}) {
  await page.emulateMedia({reducedMotion:'reduce'});
  const response = await page.goto(baseUrl+options.page,{waitUntil:'load'});
  assert.ok(response?.ok(),'Prose page must return a successful response.');
  assert.equal(await page.locator('.prose').count(),1,'The page must have one prose container.');
  await checkDetails(page);
  const results = [];
  await page.evaluate(tables => {
      const prose = document.querySelector('.prose');
      prose.innerHTML = '<p><a id="test-link" href="#probe">Readable link text</a></p><ul><li>Ordinary words stay together in a paragraph.</li></ul><p id="test-long"><a href="#probe">https://example.invalid/' + 'longsegment'.repeat(25) + '</a></p>'+tables+'<blockquote><p>Last quote keeps its top spacing.</p></blockquote>';
      prose.style.inlineSize = '230px';
  },tableSamples);
  for (const theme of ['light', 'dark']) {
      await setTheme(page,theme);
      await page.locator('#test-link').hover();
      const style = await page.evaluate(() => {
          const prose = document.querySelector('.prose');
          const link = getComputedStyle(document.querySelector('#test-link'));
          const listItem = getComputedStyle(prose.querySelector('li'));
          const quote = getComputedStyle(prose.querySelector('blockquote'));
          const longLink = document.querySelector('#test-long');
          return { opacity: link.opacity, wordBreak: listItem.wordBreak, display: listItem.display,
              quoteTop: parseFloat(quote.marginBlockStart), quoteBottom: parseFloat(quote.marginBlockEnd),
              longLinkFits: longLink.scrollWidth <= longLink.clientWidth + 1 };
      });
      results.push({theme,...style,tables:await checkTableStyles(page)});
      assert.equal(style.opacity, '1','Hover must keep full link opacity.');
      assert.equal(style.wordBreak, 'normal','List items must retain natural word wrapping.');
      assert.equal(style.display, 'list-item','List items must keep their native display.');
      assert(style.quoteTop > 0,'The final quote must retain its top spacing.');
      assert.equal(style.quoteBottom, 0,'The final quote must have no trailing spacing.');
      assert(style.longLinkFits,'Long URLs must fit the prose column.');
  }
  return {page:options.page,width:230,themes:results,flow:await checkFlow(page),print:await checkPrint(page)};
}
