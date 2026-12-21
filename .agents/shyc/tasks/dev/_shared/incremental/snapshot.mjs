import fs from 'node:fs';
import path from 'node:path';
import {probe} from '../../../_shared/tools/process.mjs';

// This is only the discovery pass. The live backend still uses shyc dev.
export async function renderSnapshot({directory,hugo,goBin,origin,environment=process.env,signal}) {
  signal?.throwIfAborted();
  const url=new URL(origin);
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.origin!==origin) {
    throw new Error('Expected a loopback preview origin');
  }
  const output=fs.mkdtempSync(path.join(directory,'.preview-snapshot-'));
  const env={...environment,HUGO_IGNOREVENDORPATHS:'github.com/SwawHQ/shycomet/module',
    HUGO_MODULE_WORKSPACE:path.join(directory,'hugo.work'),HUGO_SHYC_DISABLE_SW:'1'};
  const oldPath=env.PATH??env.Path??'';
  delete env.Path;
  env.PATH=goBin+path.delimiter+oldPath;
  const args=['--environment','development','--buildDrafts','--config','hugo.toml,preview-snapshot.toml',
    '--destination',output,'--noBuildLock','--renderSegments','preview','--baseURL',origin+'/'];
  // Wait for the child to close before the owner removes its private copy.
  const result=await probe(hugo,args,{cwd:directory,env,signal,timeout:150000});
  signal?.throwIfAborted();
  if(!result.ok)throw new Error((result.text||'Snapshot failed').slice(-1500));
  const records=[];
  for(const name of fs.readdirSync(output,{recursive:true})) {
    if(path.basename(name)==='snap.json')records.push(JSON.parse(fs.readFileSync(path.join(output,name),'utf8')));
  }
  return records;
}
