import {lstat,readFile,rm} from 'node:fs/promises';
import {dirname,isAbsolute,join,relative} from 'node:path';
import {BATCH_ID} from '../shell/deeplink.mjs';
import {listedBots} from '../renderer/group-avatar.mjs';

const opened=new Set();

// The Windows helper creates one flat folder per batch. Only clean a verified
// helper folder, and keep it reserved while the service copies its contents.
export async function openShareBatch(userData,batch){
  if(typeof batch!=='string'||!BATCH_ID.test(batch))return null;
  const root=join(userData,'share-pending'),dir=join(root,batch.toLowerCase());
  if(opened.has(dir))return null;
  opened.add(dir);
  const path=join(dir,'manifest.json');
  let started=false,folder,manifest;
  try{
    if(!(await lstat(root)).isDirectory())return null;
    folder=await lstat(dir);
    if(!folder.isDirectory()||!(await lstat(path)).isFile())return null;
    manifest=JSON.parse(await readFile(path,'utf8'));
    if(manifest?.version!==1||manifest.batchId!==batch.toLowerCase()||!Array.isArray(manifest.files))return null;
    const files=manifest.files.map(item=>item?.path);
    for(const file of files){
      if(typeof file!=='string'||!isAbsolute(file)||relative(dir,dirname(file))!==''||!(await lstat(file)).isFile())return null;
    }
    started=true;
    let claimed=false;
    async function discard(){
      try{
        const current=await lstat(dir);
        if(!(await lstat(root)).isDirectory()||!current.isDirectory()||current.dev!==folder.dev||current.ino!==folder.ino)return;
        await rm(dir,{recursive:true,force:true,maxRetries:3});
      }catch(error){
        if(error.code!=='ENOENT')console.warn('SHARE_CLEANUP_FAILED',error.code);
      }finally{opened.delete(dir);}
    }
    return {
      files,text:manifest.text??'',
      async cancel(){
        if(claimed)return;
        claimed=true;
        await discard();
      },
      async receive(copy){
        if(claimed)return null;
        claimed=true;
        let receipt;
        try{receipt=await copy();return receipt;}
        finally{
          // A timeout gives no evidence the service has finished reading.
          if(receipt?.id)await discard();
          else opened.delete(dir);
        }
      }
    };
  }catch(error){
    if(error.code==='ENOENT'||error instanceof SyntaxError)return null;
    throw error;
  }finally{if(!started)opened.delete(dir);}
}

// Windows shows one share entry that opens a picker, so it lists every Bot with
// receiving enabled — the per-source switches are a macOS concept there (each
// source maps to a different extension), so Windows ignores them.
// The macOS menu stops at 12 because each row is a signed appex; no such ceiling.
export function pickerBots(state,{allSources=false}={}){
  if(!state.account?.id||state.accountBusy)return [];
  const visible=new Set(listedBots(state.bots).map(bot=>bot.id));
  return state.recipients
    .filter(recipient=>recipient.enabled&&(allSources||recipient.sources?.wechat))
    .map((recipient,index)=>({recipient,index,bot:state.bots.find(bot=>bot.id===recipient.botId)}))
    .filter(row=>row.bot&&visible.has(row.bot.id))
    .sort((a,b)=>a.recipient.order-b.recipient.order||a.index-b.index)
    .map(({recipient,bot})=>({botId:bot.id,accountId:bot.accountId??state.account?.id??'',accountName:bot.accountName??'',name:bot.name||'Bot',mode:recipient.mode,prefix:recipient.prefix}));
}

// One row is always selected so 确定 and 双击 both have a target.
export function pickerKey({key,index,count}){
  if(count<=0)return {action:'none',index:0};
  const clamp=value=>Math.min(Math.max(0,value),count-1);
  if(key==='ArrowDown')return {action:'move',index:(clamp(index)+1)%count};
  if(key==='ArrowUp')return {action:'move',index:(clamp(index)-1+count)%count};
  if(key==='Enter')return {action:'send',index:clamp(index)};
  if(key==='Escape')return {action:'cancel',index:clamp(index)};
  return {action:'none',index:clamp(index)};
}

// Single click only selects: the payload is sent on 确定 or on a double click.
export function pickerClick({index,doubleClick=false}){
  if(!Number.isInteger(index)||index<0)return {action:'none',index:0};
  return doubleClick?{action:'send',index}:{action:'select',index};
}
