// Run after npm run build, on a machine with a graphical desktop.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import electron from 'electron';

if(!process.versions.electron){
 const dir=mkdtempSync(join(tmpdir(),'gba-renderer-'));
 try{
  const env={...process.env,GBA_RENDERER_FIXTURE:dir};
  delete env.ELECTRON_RUN_AS_NODE;
  const result=spawnSync(electron,[`--user-data-dir=${dir}`,fileURLToPath(import.meta.url)],{env,stdio:'inherit',timeout:60000});
  if(result.error)throw result.error;
  assert.equal(result.status,0);
 }finally{rmSync(dir,{recursive:true,force:true,maxRetries:3});}
}else{
 const {app}=electron;
 const dir=process.env.GBA_RENDERER_FIXTURE;
 assert.ok(dir,'Run with node, not the app launcher');
 app.setPath('userData',dir);
 app.setPath('sessionData',dir);
 app.dock?.hide();
 app.whenReady().then(()=>checkRenderer(dir)).then(()=>app.quit(),error=>{console.error(error);app.exit(1);});
}

// Inject a synthetic roster before loading the built renderer. There is no
// preload, service, network request, account access or send path in this test.
function fixture(){
 const pointers=new Set(),media=new Set();
 const match=window.matchMedia;
 window.matchMedia=query=>{
  const result=match.call(window,query);
  const {addEventListener:add,removeEventListener:remove}=result;
  result.addEventListener=(type,fn,...args)=>{media.add(fn);return add.call(result,type,fn,...args);};
  result.removeEventListener=(type,fn,...args)=>{media.delete(fn);return remove.call(result,type,fn,...args);};
  return result;
 };
 const {addEventListener:add,removeEventListener:remove}=window;
 window.addEventListener=(type,fn,...args)=>{
  if(type==='pointermove')pointers.add(fn);
  return add.call(window,type,fn,...args);
 };
 window.removeEventListener=(type,fn,...args)=>{
  if(type==='pointermove')pointers.delete(fn);
  return remove.call(window,type,fn,...args);
 };
 const bots=Array.from({length:100},(_,i)=>({id:'b'+i,accountId:'a',name:'Bot '+i,avatarShape:'cloud',avatarColor:'brown'}));
 const inbox=Array.from({length:201},(_,i)=>({id:'r'+i,accountId:'a',botId:'b'+i%2,botName:'Bot '+i%2,text:'Msg '+i,createdAt:i,status:'sent'}));
 const state={theme:'system',account:{id:'a'},bots,recipients:[],inbox,host:{locale:'en',preview:true}};
 const count=selector=>document.querySelectorAll(selector).length;
 window.metrics=()=>({avatars:count('.avatar'),pointers:pointers.size,media:media.size});
 window.anywhere={state:async()=>state,noteBot:async()=>{},onWindowState(){},onChange(){}};
 window.waitFor=async test=>{
  const start=performance.now();
  while(!test()){
   if(performance.now()-start>5000)throw new Error('Renderer timeout: '+test);
   await new Promise(requestAnimationFrame);
  }
 };
}

async function checkRenderer(dir){
 const out=fileURLToPath(new URL('../out/',import.meta.url));
 const html=readFileSync(join(out,'index.html'),'utf8');
 writeFileSync(join(dir,'fixture.js'),`(${fixture.toString()})();`);
 writeFileSync(join(dir,'index.html'),html.replace('<script type="module"','<script src="fixture.js"></script><script type="module"'));
 for(const name of ['app.js','styles.css'])copyFileSync(join(out,name),join(dir,name));
 const win=new electron.BrowserWindow({show:false,width:920,height:680,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 await win.loadFile(join(dir,'index.html'));
 const run=code=>win.webContents.executeJavaScript(`(async()=>{${code}})()`);
 const before=await run(`
  await waitFor(()=>document.querySelector('#grid .avatar')?.shadowRoot?.querySelector('svg'));
  return metrics();
 `);
 assert.ok(before.avatars>1&&before.avatars<100,'off-screen rows should not mount their engines');
 const after=await run(`
  for(let i=0;i<20;i++){
   document.querySelector('.more-button').click();
   [...document.querySelectorAll('.more-item')].at(-1).click();
   await waitFor(()=>document.querySelector('.bot-detail-avatar .avatar')?.shadowRoot?.querySelector('svg'));
   document.querySelector('.bot-detail-head .icon-button').click();
  }
  return metrics();
 `);
 assert.deepEqual(after,before,'opening and closing details must release all avatar listeners');
 await run(`
  document.querySelector('[data-page=inbox]').click();
  const content=document.querySelector('#content');
  for(const total of [50,100,150,200,201]){
   if(total!==50)content.scrollTop=content.scrollHeight;
   const top=content.scrollTop;
   await waitFor(()=>content.querySelectorAll('article').length===total);
   if(Math.abs(top-content.scrollTop)>1)throw new Error('Scroll position jumped');
  }
  content.scrollTop=0;
  document.querySelector('.bot-filter-toggle').click();
  document.querySelector('.bot-filter-option[data-id="b1"]').click();
  await waitFor(()=>content.querySelectorAll('article').length===50);
  content.querySelector('.page > button.secondary').click();
  await waitFor(()=>content.querySelectorAll('article').length===100);
  if(content.querySelectorAll('.record-text')[99].textContent!=='Msg 199')throw new Error('Missing filtered record');
  document.querySelector('[data-page=settings]').click();
  await waitFor(()=>document.querySelectorAll('.overlay-thumb').length===2);
  document.querySelector('.bot-cell').click();
  await waitFor(()=>document.querySelector('.hero-face .avatar')?.shadowRoot?.querySelector('svg'));
 `);
 assert.deepEqual(await run('return metrics()'),before,'leaving history must release child avatars');
 const bridge=readFileSync(join(out,'native-avatar','index.html'),'utf8');
 writeFileSync(join(dir,'strip.html'),bridge.replace('<script type="module"','<script src="fixture.js"></script><script type="module"'));
 copyFileSync(join(out,'native-avatar','bridge.js'),join(dir,'bridge.js'));
 await win.loadFile(join(dir,'strip.html'));
 const cleared=await run(`
  const bot={id:'shared',shape:'cloud',color:'brown'};
  for(let i=0;i<10;i++)window.renderStrip({bots:[bot,bot],theme:'auto'});
  window.renderStrip({bots:[]});
  return metrics();
 `);
 assert.deepEqual(cleared,{avatars:0,pointers:0,media:0},'strip teardown must release every cell, including duplicate IDs');
 console.log('Renderer smoke passed',{bots:100,detailCycles:20,before,after,history:201});
 win.destroy();
}
