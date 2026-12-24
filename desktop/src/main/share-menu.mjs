import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,readFile,writeFile,rename,rm,cp,access} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID,createHash} from 'node:crypto';
import {menuPlan,shareConfiguration,destinationPath,slotExtensionPath,extensionIdentifier,pluginIdentifier,saveDestinationPath,saveExtensionPath,saveExtensionIdentifier} from '../share/model.mjs';
import {plist,extensionInfo,destinationInfo,saveExtensionInfo,saveDestinationInfo} from '../share/plist.mjs';
import {registerSlots,registerSave} from '../share/registration.mjs';
import {destinations,legacyHosts,unregisterHosts,removeLegacyHosts} from '../share/installed-hosts.mjs';
import {iconResourceName} from '../share/icon-resource.mjs';

const execute=promisify(execFile);
const run=(file,args)=>execute(file,args,{timeout:30000,maxBuffer:2*1024*1024});
const layoutVersion=6;
const exists=path=>access(path).then(()=>true,error=>{if(error.code!=='ENOENT')throw error;return false;});
async function atomicJSON(path,value){
 const temporary=`${path}-${randomUUID()}.tmp`;
 await writeFile(temporary,JSON.stringify(value),{mode:0o600,flag:'wx'});
 await rename(temporary,path);
}

export class ShareMenu {
 constructor({root,template,applicationsRoot,applicationPath,locale='en',onChange=()=>{},command=run,sleep=delay}){
  Object.assign(this,{root,template,applicationsRoot,applicationPath,locale,onChange,command,sleep});
  this.host=join(dirname(root),'ShareMenu.noindex');
  this.busy=false;
  this.status={available:process.platform==='darwin',registered:0,enabled:0,saveRegistered:false,saveEnabled:false,needsUpdate:true};
  this.configQueue=Promise.resolve();
 }
 async initialize(){
  await mkdir(this.root,{recursive:true,mode:0o700});
  const digest=createHash('sha256').update('private-share-hosts-v6');
  for(const file of ['Contents/MacOS/GrokBotMenuHost','Contents/PlugIns/GrokBotShare1.appex/Contents/MacOS/GrokBotShare','Contents/PlugIns/GrokBotSave.appex/Contents/MacOS/GrokBotSave','Contents/Resources/share.entitlements','Contents/Resources/AppIcon.icns']){
   digest.update(await readFile(join(this.template,file)).catch(()=>Buffer.alloc(0)));
  }
  this.templateHash=digest.digest('hex');
  try{
   const installed=JSON.parse(await readFile(join(this.root,'menu-state.json'),'utf8'));
   if(Array.isArray(installed?.entries))this.installed=installed;
  }catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}
  if(!this.currentLayout())return;
  // An unreadable legacy directory should surface through menu sync, not prevent startup.
  this.cleanupPending=await legacyHosts(this.applicationsRoot).then(hosts=>hosts.length>0,()=>true);
  const {entries,saveEnabled}=this.installed;
  const paths=entries.map(entry=>slotExtensionPath(this.host,entry.slot));
  if(saveEnabled)paths.push(saveExtensionPath(this.host));
  this.missing=(await Promise.all(paths.map(exists))).includes(false);
  await this.readElections().catch(()=>{});
  this.refreshStatus(entries.length,!!saveEnabled,this.missing);
 }
 currentLayout(){
  return this.installed?.layoutVersion===layoutVersion&&this.installed.hostPath===this.host;
 }
 needsBuild(plan){
  return !this.currentLayout()||this.missing||plan.rebuild||this.installed.templateHash!==this.templateHash||
   this.installed.applicationPath!==this.applicationPath||this.installed.saveEnabled!==plan.saveEnabled;
 }
 async readElections(){
  const {entries,saveEnabled}=this.installed;
  if(!entries.length&&!saveEnabled){this.electedSlots=[];this.saveElected=false;return;}
  const {stdout}=await this.command('/usr/bin/pluginkit',['-m','-p','com.apple.share-services']);
  const enabled=new Set(stdout.split('\n').filter(line=>line.startsWith('+')).map(line=>line.trim().split(/\s+/)[1]?.split('(')[0]));
  this.electedSlots=entries.filter(entry=>enabled.has(entry.extensionId)).map(entry=>entry.slot);
  this.saveElected=enabled.has(saveExtensionIdentifier());
 }
 refreshStatus(enabled,saveEnabled,rebuild){
  const registered=this.electedSlots?.length??0,saveRegistered=!!this.saveElected;
  this.status={...this.status,enabled,registered,saveEnabled,saveRegistered,busy:this.busy,
   needsUpdate:!!this.cleanupPending||!!rebuild||registered!==enabled||saveEnabled!==saveRegistered};
  this.onChange();
 }
 async sync(state){
  this.state=state;
  // A transient empty roster must not revoke the previous account bindings.
  if(state.accountBusy)return;
  const configuration=shareConfiguration(state);
  this.configQueue=this.configQueue.catch(()=>{}).then(async()=>{
   const key=JSON.stringify(configuration);
   if(key!==this.configurationKey){
    await atomicJSON(join(this.root,'configuration.json'),configuration);
    this.configurationKey=key;
   }
   if(!this.currentLayout()||this.busy)return;
   // Revoke removed destinations immediately, even while icon rendering for
   // a replacement is pending. Never elect an unbound slot.
   for(const entry of this.installed.entries){
    if(!this.electedSlots?.includes(entry.slot)||configuration.entries.some(e=>e.accountId===entry.accountId&&e.botId===entry.botId))continue;
    await this.command('/usr/bin/pluginkit',['-e','ignore','-i',entry.extensionId]);
    this.electedSlots=this.electedSlots.filter(slot=>slot!==entry.slot);
   }
   if(this.saveElected&&!configuration.saveToLocal){
    await this.command('/usr/bin/pluginkit',['-e','ignore','-i',saveExtensionIdentifier()]);
    this.saveElected=false;
   }
  });
  await this.configQueue;
  if(this.state!==state)return;
  const plan=menuPlan(state,this.installed);
  this.refreshStatus(plan.enabledSlots.length,plan.saveEnabled,this.needsBuild(plan));
 }
 async buildHost({staged,entry,icon,work,build}){
  const slot=entry?.slot,save=!entry;
  const app=save?saveDestinationPath(staged):destinationPath(staged,slot);
  const extension=save?saveExtensionPath(staged):slotExtensionPath(staged,slot);
  const inside=join(app,'Contents'),resources=join(extension,'Contents/Resources');
  const template=join(this.template,'Contents');
  await mkdir(join(inside,'MacOS'),{recursive:true});
  await mkdir(join(inside,'Resources'),{recursive:true});
  await cp(join(template,'MacOS/GrokBotMenuHost'),join(inside,'MacOS/GrokBotMenuHost'));
  await cp(join(template,'PlugIns',save?'GrokBotSave.appex':'GrokBotShare1.appex'),extension,{recursive:true});
  const cn=save?'保存到本地':`发给 ${entry.botName}`,en=save?'Save to This Mac':`Send to ${entry.botName}`;
  const name=this.locale.startsWith('zh')?cn:en;
  const binding=save?{version:1,save:true}:{version:1,slot,accountId:entry.accountId,botId:entry.botId};
  await writeFile(join(resources,'binding.json'),JSON.stringify(binding));
  for(const [language,label] of [['zh-Hans',cn],['en',en]]){
   const folder=join(resources,`${language}.lproj`);
   await mkdir(folder,{recursive:true});
   await writeFile(join(folder,'InfoPlist.strings'),`"CFBundleDisplayName" = ${JSON.stringify(label)};\n`);
  }
  let iconFile='AppIcon.icns';
  if(!save){
   const data=icon?.png;
   if(typeof data!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data)||data.length>2*1024*1024)throw new Error('MENU_AVATAR_MISSING');
   const pixels=Buffer.from(data.split(',')[1],'base64');
   iconFile=iconResourceName(pixels);
   const input=join(resources,'avatar.png');
   await writeFile(input,pixels);
   const iconset=join(work,`slot${slot}.iconset`);
   await mkdir(iconset,{recursive:true});
   for(const size of [16,32,128,256,512])for(const scale of [1,2]){
    const out=join(iconset,`icon_${size}x${size}${scale===2?'@2x':''}.png`);
    await this.command('/usr/bin/sips',['-z',String(size*scale),String(size*scale),input,'--out',out]);
   }
   await this.command('/usr/bin/iconutil',['--convert','icns','--output',join(resources,iconFile),iconset]);
   await rename(join(extension,'Contents/MacOS/GrokBotShare'),join(extension,'Contents/MacOS',`GrokBotShare${slot}`));
  }
  // Missing icons are a failed build, never a reason to install a blank app.
  await cp(join(resources,iconFile),join(inside,'Resources',iconFile));
  const appInfo=save?saveDestinationInfo(this.applicationPath,iconFile,build):destinationInfo(slot,name,this.applicationPath,iconFile,build);
  const info=save?saveExtensionInfo(name,iconFile,build):{...extensionInfo(slot,name,iconFile),CFBundleExecutable:`GrokBotShare${slot}`,CFBundleIdentifier:entry.extensionId,CFBundleVersion:String(build)};
  await writeFile(join(inside,'Info.plist'),plist(appInfo));
  await writeFile(join(extension,'Contents/Info.plist'),plist(info));
  await this.command('/usr/bin/codesign',['--force','--sign','-','--entitlements',join(template,'Resources/share.entitlements'),extension]);
  await this.command('/usr/bin/codesign',['--force','--sign','-',app]);
 }
 async register(installed,isCurrent){
  const options={isCurrent,identifier:slot=>pluginIdentifier(installed,slot)};
  const count=await registerSlots(this.host,installed.enabledSlots,this.command,this.sleep,options);
  const saved=await registerSave(this.host,installed.saveEnabled,this.command,this.sleep,options);
  if(count!==installed.enabledSlots.length||!!saved!==installed.saveEnabled)throw new Error('MENU_ELECTION_FAILED');
 }
 async update(state,icons,{isCurrent=()=>true,force=false}={}){
  if(process.platform!=='darwin')throw new Error('MAC_ONLY');
  if(this.busy)throw new Error('MENU_UPDATE_BUSY');
  const check=()=>{if(!isCurrent())throw new Error('MENU_SUPERSEDED');};
  check();
  if(state.accountBusy)throw new Error('ACCOUNT_BUSY');
  this.busy=true;this.status.busy=true;this.onChange();
  const work=join(dirname(this.root),'MenuUpdates.noindex',randomUUID()),staged=join(work,'Next'),backup=join(work,'Previous');
  const previous=this.installed;
  let swapped=false,backedUp=false,registrationTouched=false,preserveWork=false,completed=false;
  try{
   if(force)this.configurationKey=undefined;
   await this.sync(state);check();
   const plan=menuPlan(state,previous);
   const rebuild=force||this.needsBuild(plan);
   const build=(previous?.build??2)+(rebuild?1:0);
   const entries=plan.entries.map(({bot,...entry})=>{
    const old=previous?.entries.find(other=>other.slot===entry.slot);
    // A cached menu row must never acquire a different account or recipient.
    // The build counter also advances while a previously used slot is vacant.
    const rebound=previous&&(!this.currentLayout()||!old||old.accountId!==entry.accountId||old.botId!==entry.botId);
    const generation=rebound?Math.max(build,(old?.generation??0)+1):(entry.generation??1);
    return {...entry,generation,extensionId:extensionIdentifier(entry.slot,generation)};
   });
   const next={layoutVersion,hostPath:this.host,entries,enabledSlots:plan.enabledSlots,saveEnabled:plan.saveEnabled,templateHash:this.templateHash,applicationPath:this.applicationPath,build};
   if(rebuild){
    const canReuse=!force&&this.currentLayout()&&!this.missing&&previous.templateHash===this.templateHash&&previous.applicationPath===this.applicationPath;
    const changed=entries.filter(entry=>!canReuse||!previous.entries.some(old=>old.slot===entry.slot&&old.accountId===entry.accountId&&old.botId===entry.botId&&old.extensionId===entry.extensionId&&old.avatarKey===entry.avatarKey&&old.botName===entry.botName));
    const images=changed.length&&typeof icons==='function'?await icons(changed):icons;
    check();
    await mkdir(staged,{recursive:true,mode:0o700});
    for(const entry of [...entries,...(plan.saveEnabled?[null]:[])]){
     check();
     const appPath=root=>entry?destinationPath(root,entry.slot):saveDestinationPath(root);
     if(entry?!changed.includes(entry):canReuse&&previous.saveEnabled){
      await cp(appPath(this.host),appPath(staged),{recursive:true});
     }else{
      const icon=entry?images.find(i=>i.botId===entry.botId&&(!i.accountId||i.accountId===entry.accountId)):null;
      await this.buildHost({staged,entry,icon,work,build});
     }
     await this.command('/usr/bin/codesign',['--verify','--deep','--strict',appPath(staged)]);
    }
    check();
    if(await exists(this.host)){
     registrationTouched=true;
     await unregisterHosts(await destinations(this.host),this.command);
     await rename(this.host,backup);backedUp=true;
    }
    check();
    if(entries.length||plan.saveEnabled){await rename(staged,this.host);swapped=true;}
   }
   check();registrationTouched=true;
   await this.register(next,isCurrent);check();
   await atomicJSON(join(this.root,'menu-state.json'),next);
   this.installed=next;this.missing=false;
   this.electedSlots=next.enabledSlots;this.saveElected=next.saveEnabled;
   delete this.status.error;
   completed=true;
  }catch(error){
   try{
    if(swapped){
     await unregisterHosts(await destinations(this.host),this.command);
     await rm(this.host,{recursive:true,force:true});
    }
    if(backedUp)await rename(backup,this.host);
   }catch(rollbackError){
    preserveWork=true;
    throw new Error('MENU_ROLLBACK_FAILED',{cause:rollbackError});
   }
   if(registrationTouched&&this.currentLayout()){
    await this.register(previous,()=>true).catch(()=>{});
    await this.readElections().catch(()=>{});
   }
   if(error.message==='MENU_SUPERSEDED')throw error;
   this.status={...this.status,needsUpdate:true,error:'MENU_UPDATE_FAILED'};
   throw new Error('MENU_UPDATE_FAILED',{cause:error});
  }finally{
   try{
    if(!preserveWork)await rm(work,{recursive:true,force:true});
    if(completed){
     this.cleanupPending=true;
     const removed=await removeLegacyHosts(this.applicationsRoot,this.command);
     this.cleanupPending=false;
     // PlugInKit can asynchronously evict a replacement when the old inode
     // disappears. Only repair a missing election, never a superseded layout.
     if((removed||backedUp)&&(this.installed.entries.length||this.installed.saveEnabled)){
      await this.sleep(2000);
      if(isCurrent()){
       await this.readElections();
       if(isCurrent()&&(this.electedSlots.length!==this.installed.entries.length||this.saveElected!==this.installed.saveEnabled)){
        await this.register(this.installed,isCurrent);
        await this.readElections();
       }
      }
     }
    }
   }finally{
    this.busy=false;this.status.busy=false;
    if(this.state)await this.sync(this.state);
   }
  }
  return this.status;
 }
}
