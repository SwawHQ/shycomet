import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

// This is only the discovery pass. The live backend still uses shyc dev.
export function renderSnapshot({directory,hugo,goBin,origin,environment=process.env}) {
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
  const result=spawnSync(hugo,args,{cwd:directory,env,encoding:'utf8',windowsHide:true,timeout:150000});
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error((result.stderr||result.stdout||'Snapshot failed').slice(-1500));
  const records=[];
  for(const name of fs.readdirSync(output,{recursive:true})) {
    if(path.basename(name)==='snap.json')records.push(JSON.parse(fs.readFileSync(path.join(output,name),'utf8')));
  }
  return records;
}
