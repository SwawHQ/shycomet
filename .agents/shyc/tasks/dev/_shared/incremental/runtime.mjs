import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {openBackend} from './backend.mjs';
import {supervise} from './supervisor.mjs';

// Development bundles include absolute source paths. Keep the path stable
// within one session, but always create a new directory exclusively.
export function sessionAllocator(workspace) {
  const parent=fs.realpathSync.native(workspace);
  const root=path.join(parent,'preview-'+randomUUID());
  return ()=>allocate(parent,root);
}

function allocate(parent,root) {
  if(fs.realpathSync.native(parent)!==parent)throw new Error('Preview parent changed: '+parent);
  fs.mkdirSync(root);
  const owner=fs.lstatSync(root,{bigint:true});
  let disposed=false;
  return {
    directory:path.join(root,'site'),
    async dispose(){
      if(disposed)return;
      const current=fs.lstatSync(root,{bigint:true});
      if(!current.isDirectory()||current.dev!==owner.dev||current.ino!==owner.ino||
         path.dirname(root)!==parent||fs.realpathSync.native(root)!==root){
        throw new Error('Preview workspace changed. Preserved '+root);
      }
      disposed=true;
      await fs.promises.rm(root,{recursive:true,force:false,maxRetries:3,retryDelay:100});
    }
  };
}

// Workspace, tools and parsers are supplied by the development command.
export async function startPreview({source,workspace,parsers,tools,onReady,onResult,onCleanupError,auditInterval}){
  const src=fs.realpathSync.native(source);
  const root=fs.realpathSync.native(workspace);
  const relative=path.relative(src,root);
  if(!relative||(!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)&&relative.split(path.sep)[0]!=='temp_workspace')){
    throw new Error('Use a separate preview workspace');
  }
  const nextGeneration=sessionAllocator(root);
  const launch=async plan=>{
    const generation=nextGeneration();
    const discard=async()=>{
      try{await generation.dispose()}
      catch(error){if(onCleanupError)onCleanupError(error);else console.warn(error.message)}
    };
    let instance;
    try{
      instance=await openBackend({...tools,...plan,directory:generation.directory});
    }catch(error){await discard();throw error}
    return {...instance,async close(){
      await instance.close();
      await discard();
    }};
  };
  return supervise({source:src,parsers,launch,onReady,onResult,auditInterval});
}
