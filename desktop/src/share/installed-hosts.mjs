import {lstat,readFile,rm,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {MENU_ID,menuHostName,destinationIdentifier,destinationPath,slotExtensionPath,saveDestinationIdentifier,saveDestinationPath,saveExtensionPath} from './model.mjs';

const LS='/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

async function directory(path){
  const info=await lstat(path).catch(error=>{if(error.code!=='ENOENT')throw error;});
  return !!info?.isDirectory();
}

// The installer writes XML plists. Only touch apps at the known paths with
// both of our identifiers. Never use hostPath from menu-state.json for removal.
async function owned(path,id){
  const contents=join(path,'Contents'),plist=join(contents,'Info.plist');
  if(!await directory(path)||!await directory(contents))return false;
  if(!await lstat(plist).then(info=>info.isFile()).catch(()=>false))return false;
  const xml=await readFile(plist,'utf8');
  return xml.match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/)?.[1]===id&&
    /<key>CFBundleExecutable<\/key>\s*<string>GrokBotMenuHost<\/string>/.test(xml);
}

export async function destinations(root){
  if(!await directory(root)||!await directory(join(root,'Contents'))||!await directory(join(root,'Contents','Helpers')))return [];
  const found=[];
  for(let slot=1;slot<=12;slot++){
    const app=destinationPath(root,slot);
    if(await owned(app,destinationIdentifier(slot)))found.push({app,extensions:[slotExtensionPath(root,slot)]});
  }
  const save=saveDestinationPath(root);
  if(await owned(save,saveDestinationIdentifier))found.push({app:save,extensions:[saveExtensionPath(root)]});
  return found;
}

export async function unregisterHosts(hosts,run){
  for(const {app,extensions} of hosts){
    for(const extension of extensions)await run('/usr/bin/pluginkit',['-r',extension]).catch(()=>{});
    await run(LS,['-u',app]).catch(()=>{});
  }
}

export async function legacyHosts(applicationsRoot){
  if(!await directory(applicationsRoot))return [];
  const root=join(applicationsRoot,menuHostName);
  const hosts=await destinations(root);
  const legacy=root+'.app';
  if(await owned(legacy,MENU_ID)){
    const extensions=Array.from({length:12},(_,i)=>join(legacy,'Contents','PlugIns',`GrokBotShare${i+1}.appex`));
    hosts.push({app:legacy,extensions});
  }
  return hosts;
}

export async function removeLegacyHosts(applicationsRoot,run){
  const root=join(applicationsRoot,menuHostName);
  const hosts=await legacyHosts(applicationsRoot);
  await unregisterHosts(hosts,run);
  for(const {app} of hosts)await rm(app,{recursive:true,force:true});
  // Keep any user files, unrelated apps and symlinks in this public directory.
  if(hosts.some(({app})=>app!==root+'.app')){
    for(const dir of [join(root,'Contents','Helpers'),join(root,'Contents'),root])await rmdir(dir).catch(()=>{});
  }
  return hosts.length;
}
