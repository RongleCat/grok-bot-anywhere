import {watch as watchDirectory} from 'node:fs';

// Extensions publish batches by atomic rename. Watch the parent directories
// and keep a slow scan for unavailable file notifications and missed events.
export function monitorInbox({directories,drain,onError=()=>{},intervalMs=15_000,watch=watchDirectory}){
  const watchers=new Map();
  let closed=false,scheduled=null,busy=false,dirty=false;
  function request(){
    if(closed||scheduled)return;
    if(busy){dirty=true;return;}
    scheduled=setImmediate(async()=>{
      scheduled=null;
      busy=true;
      try{await drain();}
      catch(error){if(!closed)onError(error);}
      finally{
        busy=false;
        if(dirty){dirty=false;request();}
      }
    });
  }
  function check(){
    if(closed)return;
    for(const directory of directories){
      if(watchers.has(directory))continue;
      try{
        const watcher=watch(directory,{persistent:false},request);
        watchers.set(directory,watcher);
        watcher.once('error',()=>{watchers.delete(directory);watcher.close();});
      }catch{/* A missing directory or watcher limit must not disable imports. */}
    }
    request();
  }
  const timer=setInterval(check,intervalMs);
  timer.unref?.();
  check();
  return {request,close(){
    if(closed)return;
    closed=true;
    clearInterval(timer);
    if(scheduled)clearImmediate(scheduled);
    for(const watcher of watchers.values())watcher.close();
    watchers.clear();
  }};
}
