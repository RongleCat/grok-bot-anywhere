import {nativeImage,net,BrowserWindow} from 'electron';
import {menuEntries} from '../share/model.mjs';
import {groupMembers} from '../renderer/group-avatar.mjs';
function menuMembers(bot,state){
 const members=groupMembers(bot,state.bots);
 if(members.length<2)return undefined;
 return members.map(member=>({agentId:member.id,shape:member.avatarShape,color:member.avatarColor}));
}
export async function captureMenuIcons(state,avatarPage,changed){
 const entries=menuEntries(state).filter(entry=>!changed||changed.some(item=>item.botId===entry.botId&&item.accountId===entry.accountId));
 if(!entries.length)return [];
 const window=new BrowserWindow({show:false,x:-1600,y:120,width:160,height:160,skipTaskbar:true,focusable:false,paintWhenInitiallyHidden:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 try{
  window.webContents.setBackgroundThrottling(false);
  window.setOpacity(0);
  window.showInactive();
  await window.loadFile(avatarPage);const icons=[];
  for(const entry of entries){
   const members=menuMembers(entry.bot,state);
   if(!members&&entry.bot.avatar?.kind==='picture'&&entry.bot.avatar.picture?.url)continue;
   const config={agentId:entry.botId,shape:entry.bot.avatarShape,color:entry.bot.avatarColor,main:false,members};
   icons.push({accountId:entry.accountId,botId:entry.botId,png:await window.webContents.executeJavaScript(`Promise.race([window.captureMenuAvatar(${JSON.stringify(config)}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('MENU_AVATAR_TIMEOUT')),15000))])`)});
  }
  const resolved=await resolvePictureIcons(state,icons,entries);
  for(const icon of resolved)icon.png=await window.webContents.executeJavaScript(`window.whiteMenuIcon(${JSON.stringify(icon.png)})`);
  return resolved;
 }finally{window.destroy();}
}
function squareIcon(image){
 const {width,height}=image.getSize();
 if(!width||!height)throw new Error('MENU_AVATAR_MISSING');
 const side=Math.min(width,height);
 const square=width===height?image:image.crop({x:Math.floor((width-side)/2),y:Math.floor((height-side)/2),width:side,height:side});
 const resized=square.resize({width:128,height:128});
 return resized.isEmpty()?image.resize({width:128,height:128}):resized;
}
export async function resolvePictureIcons(state,icons,entries=menuEntries(state)){
 const result=[...icons];
 for(const entry of entries){
  const picture=entry.bot.avatar?.kind==='picture'?entry.bot.avatar.picture?.url:null;if(!picture||menuMembers(entry.bot,state))continue;
  let image;
  if(picture.startsWith('data:image/')&&picture.length<=3*1024*1024)image=nativeImage.createFromDataURL(picture);
  else{
   const url=new URL(picture);if(url.protocol!=='https:'||url.username||url.password)throw new Error('MENU_AVATAR_MISSING');
   const response=await net.fetch(url.href,{signal:AbortSignal.timeout(15000)});
   if(!response.ok||Number(response.headers.get('content-length'))>2*1024*1024){
    await response.body?.cancel().catch(()=>{});
    throw new Error('MENU_AVATAR_MISSING');
   }
   const reader=response.body.getReader(),chunks=[];let length=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>2*1024*1024)throw new Error('MENU_AVATAR_MISSING');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
   image=nativeImage.createFromBuffer(Buffer.concat(chunks));
  }
  if(image.isEmpty())throw new Error('MENU_AVATAR_MISSING');
  result.push({accountId:entry.accountId,botId:entry.botId,png:squareIcon(image).toDataURL()});
 }
 return result;
}
