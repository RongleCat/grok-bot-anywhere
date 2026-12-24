import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initialUpdateState,
  normalizeProgress,
  normalizeReleaseNotes,
  publicUpdate,
  reduceUpdate,
  updateSupport
} from '../src/shell/update-state.mjs';

test('update support only opens on a packaged macOS build with a feed',()=>{
  assert.deepEqual(updateSupport({platform:'darwin',packaged:true,appPath:'/Applications/Grok Bot Anywhere.app/Contents/Resources/app.asar'}),{supported:true,reason:''});
  assert.equal(updateSupport({platform:'win32',packaged:true}).reason,'PLATFORM');
  assert.equal(updateSupport({platform:'darwin',packaged:true,preview:true}).reason,'PREVIEW');
  assert.equal(updateSupport({platform:'darwin',packaged:false}).reason,'UNPACKAGED');
  assert.equal(updateSupport({platform:'darwin',packaged:true,appPath:'/Volumes/Grok Bot Anywhere/Grok Bot Anywhere.app'}).reason,'READ_ONLY_LOCATION');
  assert.equal(updateSupport({platform:'darwin',packaged:true,feedConfigured:false}).reason,'NO_UPDATE_CONFIG');
});

test('update state moves from checking to download and install',()=>{
  let state=initialUpdateState({supported:true,currentVersion:'0.1.5',arch:'arm64'});
  assert.equal(publicUpdate(state).canCheck,true);
  assert.equal(publicUpdate(state).canDownload,false);

  state=reduceUpdate(state,{type:'checking'});
  assert.equal(state.status,'checking');
  assert.equal(publicUpdate(state).canCheck,false);

  state=reduceUpdate(state,{type:'available',version:'0.1.6',notes:'- 修复更新检查'});
  assert.equal(state.status,'available');
  assert.equal(state.version,'0.1.6');
  assert.equal(state.notes,'- 修复更新检查');
  assert.equal(publicUpdate(state).canDownload,true);
  assert.equal(publicUpdate(state).canCheck,false);

  state=reduceUpdate(state,{type:'progress',percent:42.4,transferred:10,total:20,bytesPerSecond:1024});
  assert.equal(state.status,'downloading');
  assert.deepEqual(publicUpdate(state).progress,{percent:42,transferred:10,total:20,bytesPerSecond:1024});

  state=reduceUpdate(state,{type:'downloaded',version:'0.1.6'});
  assert.equal(state.status,'downloaded');
  assert.equal(publicUpdate(state).canInstall,true);
  assert.equal(publicUpdate(state).progress.percent,100);

  state=reduceUpdate(state,{type:'install'});
  assert.equal(state.status,'installing');
  assert.equal(publicUpdate(state).canInstall,false);
  assert.equal(publicUpdate(state).canCheck,false);
});

test('update errors keep the version and allow another check',()=>{
  let state=initialUpdateState({supported:true,currentVersion:'0.1.5'});
  state=reduceUpdate(state,{type:'available',version:'0.1.6'});
  state=reduceUpdate(state,{type:'error',code:'UPDATE_CHECK_FAILED'});
  assert.equal(state.status,'error');
  assert.equal(publicUpdate(state).error,'UPDATE_CHECK_FAILED');
  assert.equal(publicUpdate(state).canCheck,true);
  assert.equal(publicUpdate(state).version,'0.1.6');
});

test('unsupported builds ignore update events',()=>{
  const state=initialUpdateState({supported:false,reason:'UNPACKAGED',currentVersion:'0.1.5'});
  const next=reduceUpdate(state,{type:'available',version:'0.1.6'});
  assert.equal(next,state);
  assert.equal(publicUpdate(state).status,'unsupported');
  assert.equal(publicUpdate(state).canCheck,false);
  assert.equal(publicUpdate(state).canDownload,false);
  assert.equal(publicUpdate(state).canInstall,false);
});

test('release notes and progress are normalized for the renderer',()=>{
  assert.equal(normalizeReleaseNotes('  hello  '),'hello');
  assert.equal(normalizeReleaseNotes([{version:'0.1.6',note:'one'},{version:'0.1.5',note:'two'}]),'0.1.6\none\n\n0.1.5\ntwo');
  assert.equal(normalizeReleaseNotes(null),'');
  assert.ok(normalizeReleaseNotes('x'.repeat(5000)).length<=4000);
  assert.deepEqual(normalizeProgress({transferred:25,total:100}),{percent:25,transferred:25,total:100,bytesPerSecond:0});
  assert.equal(normalizeProgress({percent:120}).percent,100);
  assert.equal(normalizeProgress({percent:-5}).percent,0);
});
