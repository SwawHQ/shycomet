import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareHugo,hugoEnvironment} from '../../base/hugo/run.mjs';
import {toolExecutable} from '../../_shared/tools/operations.mjs';
import {usageError} from '../../_shared/usage.mjs';
import * as parsers from '../../_shared/parsers.mjs';
import {startPreview} from '../_shared/incremental/runtime.mjs';

if(process.argv.length!==2)throw usageError('Expected shyc dev/fast');
await prepareHugo();
const source=fs.realpathSync.native(process.cwd());
const workspace=path.join(source,'temp_workspace');
fs.mkdirSync(workspace,{recursive:true});
if(fs.realpathSync.native(workspace)!==workspace)throw new Error('Expected a local temp_workspace directory.');

const tools={
  entry:fileURLToPath(new URL('../entry.mjs',import.meta.url)),
  hugo:toolExecutable('hugo'),
  goBin:path.dirname(toolExecutable('go')),
  environment:hugoEnvironment()
};
const stopped=Promise.withResolvers();
const stop=()=>stopped.resolve();
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
let app,ready=false;
try{
  app=await startPreview({source,workspace,parsers,tools,
    onReady(origin){
      ready=true;
      console.log('[shyc] '+origin+'/');
    },
    onResult(row){
      if(row.superseded)return;
      if(row.error){
        console.error('[shyc] '+row.error);
        if(!ready){process.exitCode=1;stop()}
        return;
      }
      if(row.action==='same')return;
      if(row.mode==='stock')console.warn('[shyc] Full rebuilds enabled. '+(row.reason||row.fallback||''));
      const message=row.start?'Preview ready':'Updated '+row.action;
      console.log('[shyc] '+message+' in '+row.ms+' ms. Refresh the page.');
    }
  });
  await stopped.promise;
}finally{
  process.off('SIGINT',stop);
  process.off('SIGTERM',stop);
  await app?.close();
}
