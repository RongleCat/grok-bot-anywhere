import {app,shell} from 'electron';
import electronUpdater from 'electron-updater';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {initialUpdateState,normalizeReleaseNotes,publicUpdate,reduceUpdate,updateSupport} from '../shell/update-state.mjs';

const RELEASE_PAGE='https://github.com/RongleCat/grok-bot-anywhere/releases/latest';
const LOG_PREFIX='[update]';

// electron-updater is CommonJS. Importing the default and reading autoUpdater
// keeps this file loadable from Node ESM without named-export interop guesses.
const {autoUpdater}=electronUpdater;

export class UpdateManager{
  constructor({
    notify=()=>{},
    preview=false,
    platform=process.platform,
    packaged=app.isPackaged,
    currentVersion=app.getVersion(),
    appPath=app.getAppPath(),
    autoCheckDelay=15_000,
    client=autoUpdater
  }={}){
    const feedConfigured=!!packaged&&existsSync(join(process.resourcesPath??'','app-update.yml'));
    const support=updateSupport({platform,packaged,preview,appPath,feedConfigured});
    this.state=initialUpdateState({...support,currentVersion,arch:process.arch});
    this.notify=notify;
    this.client=client;
    this.autoCheckDelay=autoCheckDelay;
    this.timer=null;
    this.lastProgressPercent=-1;
    this.lastProgressAt=0;
    if(support.supported)this.#configure();
  }

  #configure(){
    const client=this.client;
    client.autoDownload=false;
    // Release assets are complete ZIPs without blockmaps. Avoid a second cached copy.
    client.disableDifferentialDownload=true;
    client.autoInstallOnAppQuit=false;
    client.autoRunAppAfterInstall=true;
    client.allowPrerelease=false;
    client.allowDowngrade=false;
    client.logger={
      info:message=>console.log(LOG_PREFIX,message),
      warn:message=>console.warn(LOG_PREFIX,message),
      error:message=>console.error(LOG_PREFIX,message),
      debug:()=>{}
    };
    client.on('checking-for-update',()=>this.#dispatch({type:'checking'}));
    client.on('update-available',info=>this.#dispatch({
      type:'available',
      version:info?.version,
      notes:normalizeReleaseNotes(info?.releaseNotes),
      releaseDate:info?.releaseDate
    }));
    client.on('update-not-available',()=>this.#dispatch({type:'not-available',at:Date.now()}));
    client.on('download-progress',progress=>this.#downloadProgress(progress));
    client.on('update-downloaded',info=>this.#dispatch({type:'downloaded',version:info?.version}));
    client.on('error',error=>this.#fail('UPDATE_FAILED',error));
  }

  #dispatch(action){
    const next=reduceUpdate(this.state,action);
    if(next===this.state)return;
    this.state=next;
    this.notify(this.publicState());
  }

  #fail(code,error){
    if(error)console.warn(LOG_PREFIX,code,error?.message??String(error));
    this.#dispatch({type:'error',code});
  }

  #downloadProgress(progress){
    const percent=Math.max(0,Math.min(100,Math.round(Number(progress?.percent)||0)));
    const now=Date.now();
    if(percent===this.lastProgressPercent&&now-this.lastProgressAt<1000)return;
    if(now-this.lastProgressAt<200&&percent<100)return;
    this.lastProgressPercent=percent;
    this.lastProgressAt=now;
    this.#dispatch({type:'progress',...progress,percent});
  }

  publicState(){
    return publicUpdate(this.state);
  }

  start(){
    if(!this.state.supported||this.timer)return;
    this.timer=setTimeout(()=>{
      this.timer=null;
      void this.check({automatic:true});
    },this.autoCheckDelay);
    this.timer.unref?.();
  }

  stop(){
    if(!this.timer)return;
    clearTimeout(this.timer);
    this.timer=null;
  }

  async check({automatic=false}={}){
    if(!this.state.supported){
      if(automatic)return this.publicState();
      throw new Error('UPDATE_UNAVAILABLE');
    }
    this.stop();
    if(!publicUpdate(this.state).canCheck)return this.publicState();
    this.#dispatch({type:'checking'});
    try{
      await this.client.checkForUpdates();
    }catch(error){
      this.#fail('UPDATE_CHECK_FAILED',error);
      if(!automatic)throw new Error('UPDATE_CHECK_FAILED');
    }
    return this.publicState();
  }

  async download(){
    if(this.state.status!=='available')throw new Error('UPDATE_NOT_AVAILABLE');
    this.lastProgressPercent=-1;
    this.lastProgressAt=0;
    this.#dispatch({type:'progress',percent:0,transferred:0,total:0,bytesPerSecond:0});
    try{
      await this.client.downloadUpdate();
    }catch(error){
      this.#fail('UPDATE_DOWNLOAD_FAILED',error);
      throw new Error('UPDATE_DOWNLOAD_FAILED');
    }
    return this.publicState();
  }

  install(){
    if(this.state.status!=='downloaded')throw new Error('UPDATE_NOT_DOWNLOADED');
    this.#dispatch({type:'install'});
    try{
      this.client.quitAndInstall(false,true);
    }catch(error){
      this.#fail('UPDATE_INSTALL_FAILED',error);
      throw new Error('UPDATE_INSTALL_FAILED');
    }
  }

  openReleasePage(){
    return shell.openExternal(RELEASE_PAGE);
  }
}
