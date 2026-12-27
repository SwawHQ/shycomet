import {pathToFileURL} from 'node:url';

// Run the existing shyc dev entry point under IPC, including its search and
// server lifecycle. A stopped benchmark must not leave a writer behind.
const [entry,...args]=process.argv.slice(2);
process.argv=[process.execPath,'dev',...args];
let stopped=false;
function stop(){
  if(stopped)return;
  stopped=true;
  if(!process.listenerCount('SIGINT'))process.exit(130);
  process.emit('SIGINT');
}
process.on('message',m=>{if(m==='stop')stop()});
process.once('disconnect',stop);
try{await import(pathToFileURL(entry))}
finally{
  process.off('disconnect',stop);
  if(process.connected)process.disconnect();
}
