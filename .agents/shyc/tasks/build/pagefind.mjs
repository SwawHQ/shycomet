// NewIndex starts from Pagefind defaults, even when the CLI read PAGEFIND_*.
// Forward the index options supported by Pagefind 1.6's PagefindServiceConfig.
function serviceConfig({root_selector,max_fragments},env) {
  const config={root_selector,max_fragments};
  for(const key of ['root_selector','force_language','include_characters','logfile']) {
    const value=env['PAGEFIND_'+key.toUpperCase()];
    if(value!==undefined)config[key]=value;
  }
  if(env.PAGEFIND_EXCLUDE_SELECTORS!==undefined)
    config.exclude_selectors=env.PAGEFIND_EXCLUDE_SELECTORS.split(',');
  for(const key of ['keep_index_url','write_playground','verbose']) {
    const name='PAGEFIND_'+key.toUpperCase(),value=env[name];
    if(value===undefined)continue;
    if(value!=='true'&&value!=='false')throw new Error(name+' must be true or false.');
    config[key]=value==='true';
  }
  const override=env.PAGEFIND_MAX_FRAGMENTS;
  if(override!==undefined) {
    if(!/^\+?\d+$/.test(override)||Number(override)>4294967295)
      throw new Error('PAGEFIND_MAX_FRAGMENTS must be an integer from 0 to 4294967295.');
    config.max_fragments=Number(override);
  }
  return config;
}

// Keep the trees disjoint: each AddDir appends every match. The CLI accepts one glob.
export async function indexDirectories({stdin,stdout},inputs,output,settings) {
  const config=serviceConfig(settings,process.env),overrideGlob=process.env.PAGEFIND_GLOB;
  stdin.on('error',error=>stdout.destroy(error));
  const replies=stdout[Symbol.asyncIterator]();
  let id=0;
  // One request in flight. Each reply is comma-terminated base64 JSON and
  // can span multiple pipe reads.
  async function request(payload,expected=payload.type) {
    const message_id=id++;
    stdin.write(Buffer.from(JSON.stringify({message_id,payload})).toString('base64')+',');
    let frame='';
    while(!frame.endsWith(',')) {
      const {done,value}=await replies.next();
      if(done)throw new Error('Pagefind stopped during '+payload.type+'.');
      frame+=value.toString('ascii');
    }
    const reply=JSON.parse(Buffer.from(frame.slice(0,-1),'base64').toString('utf8'));
    if(reply.payload.type==='Error')throw new Error('Pagefind: '+reply.payload.message);
    if(reply.message_id!==message_id||reply.payload.type!==expected)
      throw new Error('Unexpected Pagefind reply to '+payload.type+'.');
    return reply.payload;
  }
  const {index_id}=await request({type:'NewIndex',config});
  for(const {path,glob} of inputs)
    await request({type:'AddDir',index_id,path,glob:overrideGlob??glob},'IndexedDir');
  await request({type:'WriteFiles',index_id,output_path:output});
  stdin.end();
}
