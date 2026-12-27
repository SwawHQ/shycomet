import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {EventEmitter,once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {serving} from '../../server/run.mjs';
import {copySite} from './workspace.mjs';

async function reservePort(){
  const socket=net.createServer();
  socket.listen(0,'127.0.0.1');
  await once(socket,'listening');
  const {port}=socket.address();
  await new Promise(resolve=>socket.close(resolve));
  return port;
}

async function waitFor(check,description,timeout=210000){
  const deadline=Date.now()+timeout;
  while(!await check()){
    if(Date.now()>deadline)throw new Error('Timed out: '+description);
    await delay(55);
  }
}

// A successful HTTP response can still be the previous page. Require a
// completed Hugo change batch for the source just written. A later batch
// must finish too. Only consume whole lines from the server's log stream.
export function updateComplete(log,key){
  const target='Source changed /'+key.slice('content/'.length);
  let building=false,matched=false,complete=false;
  for(const line of log.slice(0,log.lastIndexOf('\n')+1).split(/\r?\n/)){
    if(line.startsWith('Change detected, rebuilding site')){building=true;matched=false}
    else if(building&&line===target)matched=true;
    else if(building&&/^Total in \d+ ms$/.test(line)){
      complete||=matched;
      building=false;
    }
  }
  return complete&&!building;
}

export function updateMetrics(log){
  const sum=pattern=>{
    const matches=[...log.matchAll(pattern)];
    return matches.length?matches.reduce((n,m)=>n+Number(m[1]),0):'-';
  };
  return {hugo:sum(/Total in (\d+) ms/g),checks:sum(/change set changes \d+ checked (\d+)/g),
    rendered:sum(/step render pages (\d+)/g)};
}

function startServer(directory,options){
  const {port,origin,entry,environment}=options;
  const args=[path.join(import.meta.dirname,'dev-child.mjs'),entry,'--port',String(port),'--bind','127.0.0.1',
    '--baseURL',origin+'/','--appendPort=false','--disableLiveReload','--logLevel','info'];
  const child=spawn(process.execPath,args,{cwd:directory,env:environment,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
  let log='',failure,ended=false;
  const progress=new EventEmitter();
  const closed=new Promise(resolve=>child.once('close',()=>{ended=true;progress.emit('change');resolve()}));
  child.on('error',error=>{failure=error;progress.emit('change')});
  for(const stream of [child.stdout,child.stderr]){
    stream.setEncoding('utf8');
    stream.on('data',s=>{
      log=(log+s).slice(-262144);
      if(/^(?:ERROR |FATAL |Error:)/m.test(log))failure=new Error(log.split(/\r?\n/).filter(line=>/^(?:ERROR |FATAL |Error:)/.test(line)).slice(0,2).join('\n'));
      progress.emit('change');
    });
  }
  function check(){
    if(failure)throw failure;
    if(ended)throw new Error(log.slice(-480)||'Development server stopped');
  }
  // Only the Hugo log can confirm an edit. Subscribe between checks so a
  // fast rebuild need not wait for the startup poll, even on split lines.
  async function waitForUpdate(key){
    const timeout=AbortSignal.timeout(210000);
    const signal=options.signal?AbortSignal.any([timeout,options.signal]):timeout;
    for(;;){
      check();
      if(updateComplete(log,key))return;
      try{await once(progress,'change',{signal})}
      catch(error){
        options.signal?.throwIfAborted();
        if(timeout.aborted)throw new Error('Timed out: '+key);
        throw error;
      }
    }
  }
  async function close(){
    if(ended)return;
    if(child.connected)child.send('stop',()=>{});
    for(let i=0;i<100&&!ended;i++)await delay(50);
    if(!ended){
      child.kill('SIGTERM');
      await closed;
    }
  }
  return {get log(){return log},clear(){log=''},check,waitForUpdate,close};
}

export async function openPreview({directory,files,origin,entry,environment,signal}){
  signal?.throwIfAborted();
  // A caller's output paths cannot redirect Hugo or Pagefind outside the fixture.
  environment=Object.fromEntries(Object.entries(environment).filter(([name])=>
    !/^HUGO.(?:PUBLISHDIR|RESOURCEDIR|WORKINGDIR|CONFIGDIR)$/i.test(name)));
  copySite(files,directory);
  const port=await reservePort();
  origin??='http://127.0.0.1:'+port;
  const out=path.join(directory,'public');
  const start=performance.now();
  const service=startServer(directory,{port,origin,entry,environment:{...environment,HUGO_PUBLISHDIR:out},signal});
  // The CLI announces its address after it has published the search bundle.
  // Only release this private server early once Hugo has built it and responds.
  const indexed=()=>service.log.includes('[shyc] Search index ready.')||service.log.includes('[shyc] '+origin+'/');
  try{
    // A cold full render can exceed the incremental update deadline on large sites.
    await waitFor(()=>{
      signal?.throwIfAborted();
      service.check();
      return indexed()||(/Built in \d+ ms/.test(service.log)&&serving(port,'127.0.0.1'));
    },'shyc dev',600000);
  }catch(error){await service.close();throw error}
  const searchReady=waitFor(()=>{signal?.throwIfAborted();service.check();return indexed()},'search index');
  searchReady.catch(()=>{});

  async function update(key,content){
    await searchReady;
    signal?.throwIfAborted();
    const file=path.resolve(directory,key);
    if(!files.has(key)||!file.startsWith(path.join(directory,'content')+path.sep)||fs.realpathSync.native(file)!==file){
      throw new Error('Expected a fixture content file: '+key);
    }
    service.check();
    service.clear();
    fs.writeFileSync(file,content);
    await service.waitForUpdate(key);
    return updateMetrics(service.log);
  }
  return {start,origin,out,update,searchReady,close:service.close};
}
