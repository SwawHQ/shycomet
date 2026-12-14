// CLI environment variables override pagefind.json, while NewIndex starts from
// Pagefind defaults. Resolve the one supported override before either launch.
export function pagefindOptions({root_selector,max_fragments}) {
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^PAGEFIND_/i.test(name)));
  const override=process.env.PAGEFIND_MAX_FRAGMENTS;
  if(override!==undefined) {
    if(!/^\+?\d+$/.test(override)||Number(override)>4294967295)
      throw new Error('PAGEFIND_MAX_FRAGMENTS must be an integer from 0 to 4294967295.');
    max_fragments=Number(override);
  }
  return {env,config:{root_selector,max_fragments}};
}

// Keep the trees disjoint: each AddDir appends every match. The CLI accepts one glob.
export async function indexDirectories({stdin,stdout},inputs,output,config) {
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
    await request({type:'AddDir',index_id,path,glob},'IndexedDir');
  await request({type:'WriteFiles',index_id,output_path:output});
  stdin.end();
}
