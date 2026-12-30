import assert from 'node:assert/strict';
import {afterPaint,waitForBrowse} from '../../_shared/viewport.mjs';

async function visit(page,url) {
  await page.goto('about:blank');
  const response=await page.goto(url,{waitUntil:'load'});
  assert.ok(response?.ok(),'Page must return a successful response.');await waitForBrowse(page);await afterPaint(page);
}

async function readList(list) {
  assert.equal(await list.count(),1,'Page must contain the requested collection list.');
  return list.evaluate(node=>{
    const heading=node.querySelector(':scope > [data-list-header]');
    const header=heading?.querySelector('[data-item-field="name"]'),label=header?.querySelector('a');
    const controls=[...node.querySelectorAll(':scope > [data-list-item]')];
    // 固定控件占据列表位置，只有栏目数据行需要按表头对齐字段。
    const items=controls.filter(item=>item.hasAttribute('data-kind'));
    if(!header||!label?.textContent.trim()||!items.length)return null;
    const box=node.getBoundingClientRect(),separator=getComputedStyle(heading),rtl=separator.direction==='rtl';
    const rows=items.map(item=>{
      const link=item.matches('[data-list-entry]')?item:item.querySelector(':scope > [data-list-entry]');
      const title=link?.querySelector('.item-title')?.getBoundingClientRect();
      if(!title)return null;
      const row=link.getBoundingClientRect();
      const mark=link.querySelector('.item-icon')?.getBoundingClientRect();
      const start=rect=>rtl?row.right-rect.right:rect.left-row.left;
      return {path:link.pathname,x:row.left-box.left,width:row.width,height:row.height,
        paddingStart:Number.parseFloat(getComputedStyle(link).paddingInlineStart),titleX:start(title),
        iconX:mark?start(mark):null,titleGap:mark?start(title)-start(mark)-mark.width:null};
    });
    if(rows.includes(null))return null;
    const probe=document.createElement('span');probe.style.cssText='position:absolute;visibility:hidden;block-size:0';
    node.append(probe);
    const measure=name=>{probe.style.inlineSize='var(--'+name+')';return probe.getBoundingClientRect().width;};
    const declaredWidth=measure('navigation-column-inline'),mainLimit=measure('collection-column-inline');
    // 在元数据字段中测量，保持 ch 的字体与字号一致。
    heading.querySelector('[data-item-field="date"]')?.append(probe);
    const count=measure('item-count-inline');
    const declared={date:measure('item-date-inline'),count,size:count,price:measure('item-price-inline'),gap:measure('item-field-gap')};
    probe.remove();
    const rootLink=document.querySelector('[data-root-navigation] .item-control'),root=rootLink.getBoundingClientRect();
    const breadcrumbColumn=node.closest('.breadcrumb-column'),rail=rootLink.closest('.page-rail');
    const children=[...node.children].filter(child=>!child.matches('script,.collection-body')),fields=[...heading.children].map(cell=>cell.dataset.itemField);
    const readFields=row=>{
      const style=getComputedStyle(row),rect=row.getBoundingClientRect();
      const cells=row.matches('[data-list-entry]')?[row]:[...row.children];
      return {display:style.display,flexDirection:style.flexDirection,flexWrap:style.flexWrap,width:rect.width,
        fields:cells.map(cell=>{
          const field=cell.getBoundingClientRect(),css=getComputedStyle(cell);
          return {field:cell.dataset.itemField,x:field.left-box.left,start:rtl?rect.right-field.right:field.left-rect.left,
            width:field.width,contentWidth:cell.scrollWidth,grow:Number(css.flexGrow),shrink:Number(css.flexShrink)};
        })};
    };
    return {top:box.top,nameWidth:header.getBoundingClientRect().width,headerX:header.getBoundingClientRect().left-box.left,declaredWidth,
      declared,mainLimit,listWidth:box.width,contentWidth:node.clientWidth,scrollWidth:node.scrollWidth,
      fields,heading:readFields(heading),items:items.map(readFields),headerTrack:heading.getBoundingClientRect().height,
      rowY:controls[0].getBoundingClientRect().top-box.top,rowHeight:rows[0].height,rowWidth:rows[0].width,
      rows,headerInset:Number.parseFloat(getComputedStyle(header).paddingInlineStart),
      separatorY:heading.getBoundingClientRect().bottom-box.top,separatorWidth:Number.parseFloat(separator.borderBottomWidth),
      rootWidth:root.width,rootHeight:root.height,rootScrollbar:rail.offsetWidth-rail.clientWidth,
      breadcrumbScrollbar:breadcrumbColumn?breadcrumbColumn.offsetWidth-breadcrumbColumn.clientWidth:0,
      completeRows:children[0]===heading&&children.slice(1).every(child=>child.hasAttribute('data-list-item')),
      breadcrumbList:node.matches('.item-list.item-list--breadcrumb-column'),
      nameOnly:fields.length===1&&fields[0]==='name'&&items.every(item=>item.matches('a[data-list-entry][data-item-field=name]')),
      documentWidth:document.scrollingElement.clientWidth,documentScrollWidth:document.scrollingElement.scrollWidth};
  });
}

function checkList(state) {
  assert.ok(state,'Choose a nonempty collection with a name header and row titles.');
  assert.ok(state.completeRows&&state.items.length>0&&state.fields[0]==='name'&&state.fields.every(Boolean),
    'Collection headers and complete rows must be direct list children.');
  const single=state.fields.length===1;
  if(single) {
    assert.ok(state.declaredWidth>0&&Math.abs(state.nameWidth+state.breadcrumbScrollbar-state.declaredWidth)<=1,
      'Name column must match --navigation-column-inline after scrollbar space.');
  } else {
    assert.ok(state.fields.length===3&&state.fields[1]==='date'&&['count','size','price'].includes(state.fields[2]),
      'Multi-field collections must show name, date and count, size or price.');
    assert.ok(state.mainLimit>0&&state.listWidth<=state.mainLimit+1,'Collection width must not exceed --collection-column-inline.');
  }
  for(const row of [state.heading,...state.items]) {
    assert.deepEqual(row.fields.map(cell=>cell.field),state.fields,'Each row must contain every declared field in order.');
    if(single) {
      assert.equal(row.display,row===state.heading?'block':'flex','Single-field lists use a block header and direct flex controls.');
    } else {
      assert.ok(row.display==='flex'&&row.flexDirection==='row'&&row.flexWrap==='nowrap','Collection fields must form a single flex row.');
      const [name,...metadata]=row.fields;
      assert.ok(name.grow>0&&name.shrink>0,'Name column must flex to fill the available space.');
      assert.ok(metadata.every(cell=>cell.grow===0&&cell.shrink===0),'Metadata fields must keep their fixed widths.');
    }
    assert.ok(row.fields.every((cell,index)=>cell.width>0&&Math.abs(cell.x-state.heading.fields[index].x)<=.1&&Math.abs(cell.width-state.heading.fields[index].width)<=.1),
      'Every row field must match its header width and column start.');
  }
  if(!single) {
    const [name,date,value]=state.heading.fields,{gap}=state.declared;
    assert.ok([date,value].every(cell=>Math.abs(cell.width-state.declared[cell.field])<=.1),
      'Metadata fields must keep their declared widths.');
    assert.ok(Math.abs(name.start)<=.1&&Math.abs(date.start-name.width-gap)<=.1&&Math.abs(value.start-date.start-date.width-gap)<=.1
      &&Math.abs(value.start+value.width-state.heading.width)<=.1&&Math.abs(state.heading.width-state.contentWidth)<=1
      &&state.items.every(row=>Math.abs(row.width-state.heading.width)<=.1)&&state.scrollWidth<=state.contentWidth+1,
      'Collection fields must fit the available width with the declared gaps.');
  }
  assert.ok(state.heading.fields.every(cell=>cell.field==='name'||cell.contentWidth<=cell.width+1),
    'Metadata headers and sort indicators must fit their fixed field width: '+JSON.stringify(state.heading.fields));
  assert.ok(Math.abs(state.rootWidth+state.rootScrollbar-state.declaredWidth)<=1,'Root navigation must match --navigation-column-inline after scrollbar space.');
  assert.ok(Math.abs(state.rootHeight-state.rowHeight)<=.1,'Collection and root navigation rows must have the same height.');
  assert.ok(state.rows.every(row=>Math.abs(row.width-state.nameWidth)<=1&&Math.abs(row.height-state.rowHeight)<=.1&&Math.abs(row.x-state.headerX)<=.1),
    'Name rows must share width, height and column start.');
  assert.ok(state.rowY>=state.separatorY-.1,'Rows must start below the header.');
  for(const row of state.rows) {
    if(row.iconX===null)assert.ok(Math.abs(row.titleX-state.headerInset)<=.1,'Text-only titles must align with the name header: '+row.path);
    else assert.ok(row.paddingStart<=.1&&Math.abs(row.iconX)<=.1&&row.titleGap>0,
      'Row icons must begin at the name-column edge with a visible title gap: '+row.path);
  }
}

export async function check({page,baseUrl,options}) {
  const cases=[];
  for(const width of options.widths.split(',').map(Number)) {
    await page.setViewportSize({width,height:900});await visit(page,baseUrl+options.page);
    const main=await readList(page.locator('.slot-main.item-list'));checkList(main);
    let breadcrumb;
    if(options.article) {
      await visit(page,baseUrl+options.article);
      const href=new URL(options.page,baseUrl).pathname;
      breadcrumb=await readList(page.locator('[data-breadcrumb-collection-href='+JSON.stringify(href)+'].item-list'));checkList(breadcrumb);
      assert.ok(breadcrumb.breadcrumbList&&breadcrumb.nameOnly,'Breadcrumb collections must contain name fields only.');
      for(const metric of ['top','headerTrack','rowY','rowHeight','separatorY']) {
        assert.ok(Math.abs(main[metric]-breadcrumb[metric])<=.1,'Main and breadcrumb lists must align: '+metric+'.');
      }
      // 主列表和面包屑可以按不同顺序排列，按链接匹配同一条目。
      const byPath=new Map(breadcrumb.rows.map(row=>[row.path,row]));
      const aligned=(a,b)=>a===null||b===null?a===b:Math.abs(a-b)<=.1;
      for(const row of main.rows) {
        const other=byPath.get(row.path);
        assert.ok(other&&aligned(row.iconX,other.iconX)&&aligned(row.titleGap,other.titleGap)&&aligned(row.titleX,other.titleX),
          'Main and breadcrumb lists must align: '+row.path);
      }
    }
    cases.push({width,main,...(breadcrumb?{breadcrumb}:{})});
  }
  return {page:options.page,article:options.article,cases};
}
