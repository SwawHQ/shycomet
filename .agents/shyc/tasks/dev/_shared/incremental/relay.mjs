import http from 'node:http';
import {posix} from 'node:path';
import {once} from 'node:events';

// Keep one public loopback URL across backend restarts. Never forward a
// response that crossed an edit boundary, even if the old backend was healthy.
export async function listen(current) {
  const server=http.createServer(async(req,res)=>{
    const {revision,active,status}=current();
    function unavailable(){
      res.writeHead(current().status===500?500:503,{'Cache-Control':'no-store'});
      res.end('Preview unavailable');
    }
    if(status!==200||!active)return unavailable();
    if(req.headers.host!==host||!['GET','HEAD'].includes(req.method)||!req.url.startsWith('/')){
      res.writeHead(400);res.end();return;
    }
    try{
      active.check();
      const target=new URL(req.url,active.backend);
      if(target.origin!==active.backend||target.username||target.password){
        res.writeHead(400);res.end();return;
      }
      const valid=()=>{
        const next=current();
        return next.revision===revision&&next.status===200&&next.active===active;
      };
      const pathname=posix.normalize(decodeURIComponent(target.pathname).replaceAll('\\','/')).toLowerCase();
      if(pathname==='/site/search-index.json'||pathname==='/site/search-index.json/'){
        res.writeHead(404,{'Cache-Control':'no-store'});res.end();return;
      }
      if(pathname==='/pagefind'||pathname.startsWith('/pagefind/')){
        await active.searchReady;
        if(res.destroyed)return;
        if(!valid())return unavailable();
        active.check();
      }
      const response=await fetch(target,{method:req.method,redirect:'manual',signal:AbortSignal.timeout(12000)});
      const body=Buffer.from(await response.arrayBuffer());
      if(!valid())return unavailable();
      const headers={'Cache-Control':'no-store'};
      for(const key of ['content-type','content-security-policy','location','x-content-type-options','content-language']){
        if(response.headers.has(key))headers[key]=response.headers.get(key);
      }
      res.writeHead(response.status,headers);res.end(body);
    }catch{unavailable()}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const host='127.0.0.1:'+server.address().port;
  return {
    origin:'http://'+host,
    close(){server.close();server.closeAllConnections()}
  };
}
