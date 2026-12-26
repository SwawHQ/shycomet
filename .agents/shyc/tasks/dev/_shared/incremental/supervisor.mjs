import fs from 'node:fs';
import {Worker} from 'node:worker_threads';
import {scan,readOne,indexFolders,singleArticle,sameInputs,digest,observe} from './inputs.mjs';
import {inspectSite,classify} from './policy.mjs';
import {projectDates} from './dates.mjs';
import {pinnedText} from './stage.mjs';
import {listen} from './relay.mjs';

const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const describe=error=>String(error?.message??error).slice(0,400);

export async function supervise({
  source,parsers,launch,watch=fs.watch,
  debounce=150,auditInterval=60000,onBegin=()=>{},onReady=()=>{},onResult=()=>{}
}) {
  const pending=new Set();
  const lifetime=new AbortController();
  let cancelWait;
  let revision=0,settled=-1,status=503,active,inputs,index;
  let timer,job,worker,shutdown,lastEvent=0,failedDigest,closed=false,unwatch=()=>{};
  const relay=await listen(()=>({revision,status,active}));
  const mode=()=>!active?'none':active.snap?'fast':'stock';

  function signal(key='') {
    if(closed)return;
    status=503;lastEvent=performance.now();revision++;pending.add(key);schedule();
  }

  async function retire() {
    const previous=active;
    active=undefined;
    if(previous)await previous.close();
  }

  async function restart(files,row) {
    const plan=inspectSite(files,parsers);
    row.reason=plan.reason;
    await retire();
    // classify only permits body, price and date edits in this generation.
    // Section params.refs changes require rebuilding both column membership and
    // incoming article links in every language inheriting the list.
    const start=fast=>launch({files,origin:relay.origin,fast,stableLlmsFields:fast,signal:lifetime.signal});
    try{active=await start(plan.mode==='fast')}
    catch(error){
      if(plan.mode!=='fast'||closed)throw error;
      row.fallback=describe(error);
      active=await start(false);
    }
    if(active.snap)active.snap.localDates=plan.localDates;
    row.start=active.start;
  }

  function watchSource() {
    const nextWatcher=observe(source,signal,watch);
    unwatch();unwatch=nextWatcher;
  }

  async function reload(row) {
    watchSource();
    const files=scan(source);
    row.reads+=files.size;
    const changed=!inputs||!sameInputs(inputs,files,mode()==='stock');
    let healthy=Boolean(active);
    if(healthy)try{active.check()}catch{healthy=false}
    row.action=!healthy?'reset':changed?'rebuild':'same';
    const restartNeeded=changed||!healthy;
    if(restartNeeded){
      try{await restart(files,row)}
      catch(error){failedDigest=digest(files,true);throw error}
    }
    active.check();
    // Some systems report directory changes just after creating a site.
    // Reattach watchers before verifying all inputs, including any replaced
    // directories. Only an identical scan can settle the queued events.
    if(!closed&&row.token!==revision)watchSource();
    const latest=scan(source);
    row.reads+=latest.size;
    if(!sameInputs(files,latest,mode()==='stock'))signal();
    else if(row.token!==revision){
      pending.clear();
      row.token=revision;
    }
    // Serve the verified snapshot, but queue edits until Pagefind is done
    // reading this generation. Shutdown must be able to interrupt this wait.
    if(!restartNeeded)return;
    if(!closed&&active.searchReady){
      if(row.token===revision){
        status=200;
        onReady(relay.origin);
      }
      const stop=Promise.withResolvers();
      cancelWait=stop.resolve;
      try{await Promise.race([active.searchReady,stop.promise])}
      catch(error){failedDigest=digest(files,true);throw error}
      finally{cancelWait=undefined}
    }
    inputs=files;
    index=active.snap?indexFolders(files):undefined;
  }

  async function apply(keys,row) {
    const readFile=key=>{row.reads++;return readOne(source,key)};
    const article=singleArticle({src:source,keys,inputs,index,pages:active?.snap?.pages,readFile});
    if(!article)return reload(row);
    // Recover a backend lost between saves from the latest source. Errors
    // from the edit itself still surface without retrying invalid content.
    try{active.check()}catch{return reload(row)}
    const {key,valid}=article,current=readFile(key);
    const action=classify(inputs.get(key),current,parsers);
    if(action==='rebuild')return reload(row);
    // Work against the last published inputs. A date edit may also replace
    // private section files. Check the source chain through the first unchanged
    // parent, both before and after Hugo runs, even if a watcher missed it.
    let change,writes;
    const unchanged=()=>change.parents.every(k=>readFile(k)?.digest===inputs.get(k).digest);
    if(action==='date'){
      if(!active.snap.localDates)return reload(row);
      try{change=projectDates(active.snap.pages[key].dateNode,key,inputs,current,parsers)}
      catch{/* Leave ambiguous front matter to a fresh Hugo build. */}
      if(!change||!unchanged())return reload(row);
      writes=new Map();
      for(const [path,dates] of change.sections)writes.set(path,pinnedText(inputs.get(path),dates));
      row.sections=writes.size;
      row.posted=change.sitemap.size;
    }
    row.action=action;row.relatedPaths=keys.length-1;
    if(action!=='same'){
      const {href}=active.snap.pages[key];
      const stats=await active.update(key,decoder.decode(current.bytes),href,writes,change?.sitemap);
      change?.commit();
      Object.assign(row,stats);
    }
    inputs.set(key,current);
    if(readFile(key)?.digest!==current.digest)signal(key);
    if(!valid()||(change&&!unchanged()))signal();
  }

  async function run() {
    const token=revision,start=performance.now(),row={token,reads:0},keys=[...pending];
    pending.clear();
    onBegin(row);
    try{
      await apply(keys,row);
      failedDigest=undefined;
      row.status=200;
    }catch(error){
      row.status=500;row.error=describe(error);
      try{await retire()}catch(closeError){row.error+=' '+describe(closeError)}
    }
    row.mode=mode();row.ms=Math.round(performance.now()-start);
    row.superseded=revision!==row.token;
    settled=row.token;
    if(!closed&&!row.superseded)status=row.status;
    if(!closed)onResult(row);
  }

  function schedule() {
    clearTimeout(timer);
    // An edit may already have settled while another update was running.
    const remaining=Math.max(0,lastEvent+debounce-performance.now());
    timer=setTimeout(async()=>{
      if(closed||job||settled===revision)return;
      job=run();
      try{await job}finally{
        job=undefined;
        if(!closed&&settled!==revision)schedule();
      }
    },remaining);
  }

  // Run the fallback scan off the main thread. A scan taken during a newer
  // edit cannot authorize serving an old response.
  async function audit() {
    if(closed||worker||job||status===503)return;
    // After a failed build a missed repair must also wake the preview.
    // Avoid restarting an unchanged failing site on every audit.
    const token=revision,dates=mode()!=='fast';
    try{
      if(status===200)active.check();
      worker=new Worker(new URL('./inputs.mjs',import.meta.url),{workerData:{previewScan:source,dates}});
      // terminate() can stop the worker before it sends a message.
      const result=await new Promise((resolve,reject)=>{
        worker.once('message',resolve);
        worker.once('error',reject);
        worker.once('exit',()=>resolve(undefined));
      });
      if(!closed&&token===revision&&result!==(status===500?failedDigest:digest(inputs,dates)))signal();
    }catch{if(status===200&&token===revision)signal()}
    finally{worker=undefined}
  }
  async function stop(){
    closed=true;status=503;lifetime.abort();cancelWait?.();clearTimeout(timer);clearInterval(periodic);unwatch();relay.close();
    if(worker)await worker.terminate();
    if(job)await job;
    await retire();
  }
  const periodic=auditInterval?setInterval(()=>void audit(),auditInterval):undefined;
  schedule();
  return {
    origin:relay.origin,audit,rescan:()=>signal(),
    get revision(){return revision},get status(){return status},get mode(){return mode()},
    get active(){return active},get idle(){return !job&&settled===revision&&status!==503},
    close(){return shutdown??=stop()}
  };
}
