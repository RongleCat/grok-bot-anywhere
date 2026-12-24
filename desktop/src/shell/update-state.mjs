// Pure state for the macOS in-app updater. Keep Electron and electron-updater
// out of this module so the UI contract can be tested with plain Node.

export const UPDATE_REASONS=Object.freeze({
  PLATFORM:'PLATFORM',
  PREVIEW:'PREVIEW',
  UNPACKAGED:'UNPACKAGED',
  READ_ONLY_LOCATION:'READ_ONLY_LOCATION',
  NO_UPDATE_CONFIG:'NO_UPDATE_CONFIG'
});

const MAX_NOTES=4000;
const ZERO_PROGRESS=Object.freeze({percent:0,transferred:0,total:0,bytesPerSecond:0});

const finite=value=>Number.isFinite(Number(value))?Math.max(0,Number(value)):0;
const clampPercent=value=>Math.max(0,Math.min(100,Math.round(finite(value))));

export function updateSupport({platform,packaged,preview=false,appPath='',feedConfigured=true}={}){
  if(platform!=='darwin')return {supported:false,reason:UPDATE_REASONS.PLATFORM};
  if(preview)return {supported:false,reason:UPDATE_REASONS.PREVIEW};
  if(!packaged)return {supported:false,reason:UPDATE_REASONS.UNPACKAGED};
  if(typeof appPath==='string'&&/(^|\/)Volumes\//.test(appPath))return {supported:false,reason:UPDATE_REASONS.READ_ONLY_LOCATION};
  if(!feedConfigured)return {supported:false,reason:UPDATE_REASONS.NO_UPDATE_CONFIG};
  return {supported:true,reason:''};
}

export function initialUpdateState({supported=false,reason='',currentVersion='',arch=''}={}){
  return {
    supported:!!supported,
    reason:String(reason??''),
    currentVersion:String(currentVersion??''),
    arch:String(arch??''),
    status:supported?'idle':'unsupported',
    version:'',
    notes:'',
    releaseDate:'',
    error:'',
    progress:{...ZERO_PROGRESS},
    checkedAt:0
  };
}

export function normalizeReleaseNotes(value){
  if(typeof value==='string')return value.trim().slice(0,MAX_NOTES);
  if(Array.isArray(value)){
    return value
      .map(item=>{
        if(typeof item==='string')return item;
        const version=typeof item?.version==='string'?item.version.trim():'';
        const note=typeof item?.note==='string'?item.note.trim():'';
        return [version,note].filter(Boolean).join('\n');
      })
      .filter(Boolean)
      .join('\n\n')
      .slice(0,MAX_NOTES);
  }
  return '';
}

export function normalizeProgress({percent,transferred,total,bytesPerSecond}={}){
  const totalBytes=finite(total);
  const transferredBytes=finite(transferred);
  const derived=totalBytes>0?transferredBytes/totalBytes*100:0;
  return {
    percent:clampPercent(Number.isFinite(Number(percent))?percent:derived),
    transferred:transferredBytes,
    total:totalBytes,
    bytesPerSecond:finite(bytesPerSecond)
  };
}

export function reduceUpdate(state,action={}){
  switch(action.type){
    case 'checking':
      return {...state,status:'checking',version:'',notes:'',releaseDate:'',error:'',progress:{...ZERO_PROGRESS}};
    case 'available':
      if(!state.supported)return state;
      return {
        ...state,
        status:'available',
        version:String(action.version??''),
        notes:normalizeReleaseNotes(action.notes),
        releaseDate:String(action.releaseDate??''),
        error:'',
        progress:{...ZERO_PROGRESS}
      };
    case 'not-available':
      if(!state.supported)return state;
      return {...state,status:'up-to-date',version:'',notes:'',releaseDate:'',error:'',progress:{...ZERO_PROGRESS},checkedAt:finite(action.at)};
    case 'progress':
      if(!state.supported||!['available','downloading'].includes(state.status))return state;
      return {...state,status:'downloading',progress:normalizeProgress(action)};
    case 'downloaded':
      if(!state.supported)return state;
      return {
        ...state,
        status:'downloaded',
        version:String(action.version??state.version??''),
        error:'',
        progress:{...state.progress,percent:100,transferred:state.progress.total||state.progress.transferred}
      };
    case 'error':
      if(!state.supported)return state;
      return {...state,status:'error',error:String(action.code??'UPDATE_FAILED')};
    case 'install':
      if(!state.supported||state.status!=='downloaded')return state;
      return {...state,status:'installing',error:''};
    case 'reset':
      if(!state.supported)return state;
      return {...initialUpdateState(state),checkedAt:state.checkedAt};
    default:
      return state;
  }
}

export function publicUpdate(state){
  const status=state.status??'unsupported';
  const progress=state.progress??ZERO_PROGRESS;
  return {
    supported:!!state.supported,
    reason:state.reason??'',
    currentVersion:state.currentVersion??'',
    arch:state.arch??'',
    status,
    version:state.version??'',
    notes:state.notes??'',
    releaseDate:state.releaseDate??'',
    error:state.error??'',
    progress:{
      percent:clampPercent(progress.percent),
      transferred:finite(progress.transferred),
      total:finite(progress.total),
      bytesPerSecond:finite(progress.bytesPerSecond)
    },
    canCheck:!!state.supported&&['idle','up-to-date','error'].includes(status),
    canDownload:!!state.supported&&status==='available',
    canInstall:!!state.supported&&status==='downloaded'
  };
}
