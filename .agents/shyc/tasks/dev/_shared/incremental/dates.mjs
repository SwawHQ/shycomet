import path from 'node:path';

// The snapshot already visits every page. Index its immediate physical
// children once. A mapped article can affect a list, but Hugo inherits
// dates only through .Parent, separately for each language.
const fields=['date','lastmod','publishDate'];
const contentKey=file=>'content/'+file.replaceAll('\\','/');

export function dateTree(records) {
  const articles=new Map();
  for(const {dates,pages,table,bounds,menu:roots=[]} of records){
    if(!table.staticIncoming||!table.members||!bounds)continue;
    const ranges=new Map();
    for(const {source,start,end} of bounds){
      if(!ranges.has(source))ranges.set(source,[]);
      ranges.get(source).push([Date.parse(start),Date.parse(end)]);
    }
    const menu=roots.map(item=>({...item}));
    const byPath=new Map(menu.map(item=>[item.path,item]));
    const sections=new Map();
    for(const row of dates){
      sections.set(row.path,{key:contentKey(row.file),initial:row,current:row,children:[]});
    }
    function attach(node){
      const item=byPath.get(node.current.path);
      if(item)item.node=node;
      const parent=sections.get(node.current.parent);
      if(parent){node.parent=parent;parent.children.push(node)}
    }
    for(const section of sections.values())attach(section);
    for(const [file,row] of Object.entries(pages)){
      const node={current:row,ranges,menu,incoming:table.incoming[row.path]??[]};
      attach(node);
      if(node.parent)articles.set(contentKey(file),node);
    }
  }
  return articles;
}

// Compare exact UTC instants. Leave offsets, sub-second dates and calendar
// normalization to a fresh Hugo build.
function utc(s){
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\dZ)?$/.test(s))return;
  const value=s.length===10?s+'T00:00:00Z':s;
  const ms=Date.parse(value);
  if(Number.isFinite(ms)&&new Date(ms).toISOString().replace('.000Z','Z')===value)return value;
}

function maximum(branch,child,next){
  const result={};
  for(const name of fields){
    let old='',now='',other=-Infinity;
    for(const item of branch.children){
      const value=utc(item.current[name]);
      if(!value){
        // An older sibling may use a different zone. Keep it out of
        // string comparisons and decline if it could tie or win.
        other=Math.max(other,Date.parse(item.current[name]));
        continue;
      }
      const after=item===child?next[name]:value;
      if(value>old)old=value;
      if(after>now)now=after;
    }
    // Hidden pages may not appear in Site.Pages. Hugo's original maximum
    // bounds them. Never infer a runner-up below that bound.
    if(old!==branch.current[name]||now<branch.initial[name])return;
    if(!(other<Date.parse(old)&&other<Date.parse(now)))return;
    result[name]=now;
  }
  return result;
}

// Root navigation uses Hugo's ByWeight. Date is a tie-breaker. Keep
// the same order or let Hugo rebuild all pages carrying this menu.
function menuChanged(menu,updates){
  const before=item=>Date.parse(item.node?.current.date??item.date);
  const after=item=>updates.has(item.node)?Date.parse(updates.get(item.node).date):before(item);
  for(let i=1;i<menu.length;i++){
    const a=menu[i-1],b=menu[i];
    if(a.weight!==b.weight||(!updates.has(a.node)&&!updates.has(b.node)))continue;
    if(Math.sign(before(a)-before(b))!==Math.sign(after(a)-after(b)))return true;
  }
  return false;
}

export function projectDates(tree,key,inputs,current,{parseFrontMatter}){
  let child=tree?.get(key);
  if(!child)return;
  const read=file=>parseFrontMatter(file.bytes.toString('utf8'));
  const article=read(current),date=utc(article.date),lastmod=utc(article.lastmod);
  if(!date||!lastmod||article.published||Date.parse(date)>Date.now()||/[:%]/.test(article.url))return;
  const {current:prev,menu}=child;
  const before=read(inputs.get(key));
  if(utc(before.date)!==prev.date||utc(before.lastmod)!==prev.lastmod||prev.date!==prev.publishDate)return;
  const from=Date.parse(prev.lastmod),to=Date.parse(lastmod);
  const owners=[child.parent.initial.path,...child.incoming];
  for(const owner of owners){
    if(!owner.startsWith('/'))return;
    for(let src=owner;src!=='/';src=path.posix.dirname(src)){
      for(const [start,end] of child.ranges.get(src)??[]){
        if(!(start<end)||(start<=from&&from<end)!==(start<=to&&to<end))return;
      }
    }
  }

  let next={date,lastmod,publishDate:date};
  const updates=new Map([[child,next]]),sections=new Map(),sitemap=new Map(),parents=[];
  while(child.parent){
    const parent=child.parent;
    if(updates.has(parent))return;
    parents.push(parent.key);
    const fm=read(inputs.get(parent.key));
    if(['date','lastmod','publishdate','published','modified'].some(k=>Object.hasOwn(fm,k)))return;
    if(fm.cascade&&/"(?:date|lastmod|publishdate|published|modified)"\s*:/i.test(JSON.stringify(fm.cascade)))return;
    next=maximum(parent,child,next);
    if(!next)return;
    if(fields.every(name=>next[name]===parent.current[name]))break;
    if(!parent.parent&&parent.initial.path!=='/')return;
    // Lists compute maxima from their members. Only wake Hugo for a
    // section whose own dates are rendered. Keep sitemap keys logical
    // and relative to the language, independent of URLs and source names.
    if(parent.initial.liveDates){
      sections.set(parent.key,next);
    }else if(next.lastmod!==parent.current.lastmod){
      sitemap.set(parent.initial.path,next.lastmod===parent.initial.lastmod?null:next.lastmod);
    }
    updates.set(parent,next);
    child=parent;
  }
  if(menuChanged(menu,updates))return;
  // The caller commits only after Hugo has processed every private write.
  return {sections,sitemap,parents,commit(){for(const [node,value] of updates)node.current=value}};
}
