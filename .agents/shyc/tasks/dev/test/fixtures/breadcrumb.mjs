export const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');

export function fragment({logicalPath='/shared/',href='/shared/',label='Shared',sortVariant='section',defaultSort='date-desc',rows=[]}={}) {
  return '<div class="item-list item-list--breadcrumb-column" role="group" aria-label="'+escape(label)+'" data-collection-href="'+escape(href)+'" data-breadcrumb-column-path="'+escape(logicalPath)+'" data-sort-variant="'+sortVariant+'" data-default-sort="'+defaultSort+'">'+
    '<div class="list-item list-header list-header--breadcrumb" data-list-header><span data-item-field="name">'+
    (sortVariant?'<a class="breadcrumb-column-sort" data-breadcrumb-sort-toggle="true" href="'+escape(href)+'"><span class="breadcrumb-sort-label">Date</span><span data-sort-indicator>↑</span></a>':'')+
    (rows.some(row=>!row.icon)?'<svg class="icon-sprite-root"><symbol id="icon-file" viewBox="0 0 24 24"><path d="M1 1h2"/></symbol></svg>':'')+'</span></div>'+
    rows.map(row=>'<a data-list-item data-kind="'+escape(row.kind||'page')+'"'+
      Object.entries(row).filter(([key])=>key.startsWith('sort_')).map(([key,value])=>' data-'+key.replaceAll('_','-')+'="'+escape(value)+'"').join('')+
      ' class="item-control item-field item-field--name" data-item-field="name" data-list-entry href="'+escape(row.href)+'"'+(row.title?' title="'+escape(row.title)+'"':'')+'>'+
      (row.icon?row.icon:'<span class="item-icon"><svg class="icon icon-file"><use href="#icon-file"></use></svg></span>')+
      '<span class="item-title"><bdi>'+escape(row.text)+'</bdi></span></a>').join('')+'</div>';
}

// Feed the same serialized column to the output checker and the browser loader.
export function columnCases() {
  const sortValues={sort_name:'2',sort_date:'3',sort_count:'0',sort_size:'17',sort_price:''};
  const column={logicalPath:'/discover/windows/',href:'/zh/discover/windows/',rows:[
    {kind:'section',href:'/zh/one/',text:'One',title:'One data-prefetch-slot example',...sortValues}
  ]};
  const html=fragment(column);
  const toggle=html.match(/<a class="breadcrumb-column-sort".*?<\/a>/)[0];
  const svg=html.match(/<svg class="icon-sprite-root".*?<\/svg>/)[0];
  const child=attrs=>html.replace('data-kind="section"','data-kind="section" '+attrs);
  const accept={
    colors:html.replace('<path ','<path fill="rgb(255,0,0)" stroke="rgba(0,0,0,0.5)" vector-effect="non-scaling-stroke" '),
    droppedAttribute:html.replace('<path ','<path shape-rendering="auto" '),
    spriteFirst:html.replace(svg,'').replace(toggle,svg+toggle),
    rowFields:child('data-sort-extra="unused" data-sort-variant="products" data-default-sort="price-asc"'),
    readOnly:fragment({...column,sortVariant:'',defaultSort:''}),
    empty:fragment({...column,sortVariant:'',defaultSort:'',rows:[]}),
  };
  const reject={
    missingBdi:html.replace('<bdi>One</bdi>','One'),
    nestedBdi:html.replace('<bdi>One</bdi>','<span><bdi>One</bdi></span>'),
    duplicateTitle:html.replace('</bdi>','</bdi></span><span class="item-title"><bdi>Two</bdi>'),
    wrongField:fragment({...column,sortVariant:'name',defaultSort:'date-desc'}),
    missingVariant:fragment({...column,sortVariant:'',defaultSort:'name-asc'}),
    unknownVariant:fragment({...column,sortVariant:'constructor',defaultSort:'name-asc'}),
    inheritedField:html.replace('date-desc','constructor-asc'),
    invalidKind:html.replace('data-kind="section"','data-kind="unknown"'),
    toggleOnRow:child('data-breadcrumb-sort-toggle="true"'),
    toggleOnLabel:html.replace('class="breadcrumb-sort-label"','class="breadcrumb-sort-label" data-breadcrumb-sort-toggle'),
    nestedIndicator:html.replace('<span data-sort-indicator>↑</span>','<div><span data-sort-indicator>↑</span></div>'),
    duplicateToggle:html.replace(toggle,toggle+toggle),
    disabledToggle:html.replace('data-breadcrumb-sort-toggle="true"','data-breadcrumb-sort-toggle="false"'),
    readOnlyToggle:html.replace('data-sort-variant="section" data-default-sort="date-desc"',''),
    missingIndicator:html.replace('data-sort-indicator',''),
    slotOnRow:child('data-prefetch-slot'),
    slotOnToggle:html.replace('data-breadcrumb-sort-toggle','data-prefetch-slot="crumb" data-breadcrumb-sort-toggle'),
    nestedField:html.replace('<span data-item-field','<div><span data-item-field').replace('</span></div>','</span></div></div>'),
    misplacedSprite:html.replace('data-item-field="name"','data-item-field="date"'),
    spriteAttribute:html.replace('<svg ','<svg data-active="yes" '),
    nestedSymbol:html.replace(svg,svg.replace('<symbol','<g><symbol').replace('</symbol>','</symbol></g>')),
    unsafeAttribute:html.replace('<path ','<path shape-rendering="auto" onload="alert(1)" '),
    remoteUse:html.replace('href="#icon-file"','href="https://outside.test/shape.svg#icon-file"'),
    alternateHref:html.replace('<path ','<path xlink:href="#other" '),
    missingSymbol:html.replace('href="#icon-file"','href="#icon-missing"'),
    duplicateSymbol:html.replace('</symbol>','</symbol><symbol id="icon-file"></symbol>'),
    externalPaint:html.replace('<path ','<path fill="url(https://outside.test/paint)" '),
  };
  for(const [key,sample] of Object.entries(reject))if(sample===html)throw new Error('Invalid fixture did not change the column: '+key);
  return {accept,reject,sortValues};
}
