import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {EventEmitter,once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {serving} from '../../../server/run.mjs';
import {copySite} from './inputs.mjs';
import {preparePreview} from './prepare.mjs';

export async function reservePort(){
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
  return {hugo:[...log.matchAll(/Total in (\d+) ms/g)].map(m=>+m[1]),
    checks:[...log.matchAll(/change set changes (\d+) checked (\d+)/g)].map(m=>[+m[1],+m[2]])};
}

function startServer(directory,options){
  const {port,origin,entry,environment,onOutput}=options;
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
      onOutput?.(s);
      progress.emit('change');
    });
  }
  function check(){
    if(failure)throw failure;
    if(ended)throw new Error(log.slice(-480)||'Development server stopped');
  }
  // Only the Hugo log can confirm an edit. Subscribe between checks so a
  // fast rebuild need not wait for the startup poll, even on split lines.
  async function waitForUpdate(complete,key){
    const timeout=AbortSignal.timeout(210000);
    const signal=options.signal?AbortSignal.any([timeout,options.signal]):timeout;
    for(;;){
      check();
      if(complete())return;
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

export async function openBackend({directory,files,origin,fast,stableLlmsFields=false,hugo,goBin,entry,environment=process.env,port,onOutput,signal}){
  signal?.throwIfAborted();
  // Both discovery and the fallback server run inside the copy. Do not let
  // inherited output paths bypass inspectSite (including Windows case variants).
  environment=Object.fromEntries(Object.entries(environment).filter(([name])=>
    !/^HUGO.(?:PUBLISHDIR|RESOURCEDIR|WORKINGDIR|CONFIGDIR)$/i.test(name)));
  const started=performance.now();
  const snap=fast?await preparePreview({directory,inputs:files,origin,hugo,goBin,environment,signal}):null;
  if(snap)snap.summary.ms=Math.round(performance.now()-started);
  else copySite(files,directory);
  port??=await reservePort();
  signal?.throwIfAborted();
  const backend='http://127.0.0.1:'+port,out=path.join(directory,'public');
  const env={...environment,HUGO_PUBLISHDIR:out,HUGO_SHYC_STABLE_LLMS_FIELDS:snap&&stableLlmsFields?'1':'',
    HUGO_SHYC_INCREMENTAL:snap?'columns':''};
  const time=performance.now(),service=startServer(directory,{port,origin,entry,environment:env,onOutput,signal});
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
  const start={web:Math.round(performance.now()-time),
    hugo:[Number(service.log.match(/Built in (\d+) ms/)?.[1])],snapshot:snap?.summary};
  const searchReady=waitFor(()=>{service.check();return indexed()},'search index').then(()=>{
    const file=path.join(out,'pagefind/pagefind-entry.json');
    const languages=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')).languages:{};
    start.elapsed=Math.round(performance.now()-time);
    start.index=Object.fromEntries(Object.entries(languages).map(([lang,info])=>[lang,info.page_count]));
  });
  // Closing a generation can stop the child before anyone awaits its index.
  searchReady.catch(()=>{});

  // Only changes since discovery need space here. The file lives outside
  // Hugo's watched roots. Each edit installs it before waking the server,
  // and a failed update retires this entire private generation.
  const dates=Object.create(null);
  function publishDates(lang,changes){
    const current=dates[lang]??=Object.create(null);
    for(const [key,stamp] of changes){
      if(stamp===null)delete current[key];
      else current[key]=stamp;
    }
    const file=path.join(directory,'shycomet-preview-dates.json');
    const pending=file+'.tmp';
    fs.writeFileSync(pending,JSON.stringify(dates),{flag:'wx'});
    fs.renameSync(pending,file);
  }

  async function update(key,content,href,sections=new Map(),sitemap){
    const target=path.resolve(directory,key);
    if(!snap||!Object.hasOwn(snap.pages,key)||snap.pages[key].href!==href||
       !target.startsWith(path.join(directory,'content')+path.sep)||fs.realpathSync.native(target)!==target){
      throw new Error('Update outside the active snapshot');
    }
    const url=new URL(href,backend);
    if(url.origin!==backend)throw new Error('Non-local article URL');
    // Keep the initial HTML stable while Pagefind is reading it.
    await searchReady;
    const time=performance.now();
    service.check();service.clear();
    // Only touch registered section files in this private generation.
    // Validate the entire batch before waking Hugo with the first write.
    const batch=new Map([[key,content]]);
    for(const [name,body] of sections){
      const file=path.resolve(directory,name);
      if(!file.startsWith(path.join(directory,'content')+path.sep)||fs.realpathSync.native(file)!==file||
         !/\/_index(?:\.[^/]+)?\.md$/.test(name)||!body)throw new Error('Unexpected preview section');
      batch.set(name,body);
    }
    if(sitemap?.size)publishDates(snap.pages[key].lang,sitemap);
    for(const [name,body] of batch)fs.writeFileSync(path.join(directory,name),body);
    const complete=()=>[...batch.keys()].every(name=>updateComplete(service.log,name));
    await service.waitForUpdate(complete,key);
    const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(12000)});
    if(response.status!==200)throw new Error('Missing updated article '+href);
    await response.arrayBuffer();
    const elapsed=Math.round(performance.now()-time);
    service.check();
    if(!complete())throw new Error('Unfinished preview rebuild');
    return {elapsed,...updateMetrics(service.log)};
  }
  return {start,searchReady,update,out,dir:directory,snap,close:service.close,check:service.check,backend};
}
