import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openShareBatch,pickerBots,pickerClick,pickerKey} from '../src/share/picker.mjs';

const bot=id=>({id,name:id});
const recipient=(botId,over={})=>({botId,enabled:true,mode:'compose',prefix:'',sources:{wechat:true,drop:false},order:0,...over});
const state=(over={})=>({account:{id:'acct'},accountBusy:false,bots:[bot('a'),bot('b'),bot('c')],recipients:[recipient('a'),recipient('b'),recipient('c')],...over});

test('the picker lists only Bots whose WeChat source is on',()=>{
  const rows=pickerBots(state({recipients:[recipient('a'),recipient('b',{sources:{wechat:false}}),recipient('c',{enabled:false,sources:{wechat:true}})]}));
  assert.deepEqual(rows.map(row=>row.botId),['a']);
  assert.equal(rows[0].mode,'compose');
  assert.equal(rows[0].name,'a');
});

test('the picker keeps every enabled Bot instead of the macOS 12 slot cap',()=>{
  const bots=Array.from({length:15},(_,index)=>bot(`bot-${index}`));
  const recipients=bots.map((item,index)=>recipient(item.id,{order:index}));
  assert.equal(pickerBots(state({bots,recipients})).length,15);
});

test('the picker follows the configured order and drops unknown Bots',()=>{
  const rows=pickerBots(state({recipients:[recipient('c',{order:2}),recipient('b',{order:0}),recipient('a',{order:1}),recipient('gone',{order:3})]}));
  assert.deepEqual(rows.map(row=>row.botId),['b','a','c']);
});

test('Windows lists every receiving Bot because it has no per-source choice',()=>{
  const recipients=[recipient('a',{sources:{wechat:false,drop:false}}),recipient('b',{sources:{wechat:true}}),recipient('c',{enabled:false,sources:{wechat:true}})];
  assert.deepEqual(pickerBots(state({recipients})).map(row=>row.botId),['b']);
  assert.deepEqual(pickerBots(state({recipients}),{allSources:true}).map(row=>row.botId),['a','b']);
});

test('the picker is empty without a settled account',()=>{
  assert.deepEqual(pickerBots(state({account:null})),[]);
  assert.deepEqual(pickerBots(state({accountBusy:true})),[]);
});

test('arrow keys move and wrap, Enter sends, Escape cancels',()=>{
  assert.deepEqual(pickerKey({key:'ArrowDown',index:2,count:3}),{action:'move',index:0});
  assert.deepEqual(pickerKey({key:'ArrowUp',index:0,count:3}),{action:'move',index:2});
  assert.deepEqual(pickerKey({key:'Enter',index:1,count:3}),{action:'send',index:1});
  assert.deepEqual(pickerKey({key:'Escape',index:1,count:3}),{action:'cancel',index:1});
  assert.deepEqual(pickerKey({key:'ArrowDown',index:0,count:0}),{action:'none',index:0});
  assert.deepEqual(pickerKey({key:'Enter',index:9,count:3}),{action:'send',index:2});
});

test('a single click selects and only a double click sends',()=>{
  assert.deepEqual(pickerClick({index:1}),{action:'select',index:1});
  assert.deepEqual(pickerClick({index:1,doubleClick:true}),{action:'send',index:1});
  assert.deepEqual(pickerClick({index:-1}),{action:'none',index:0});
});

async function pendingBatch(t){
  const root=await mkdtemp(join(tmpdir(),'gba-share-picker-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const batch='a'.repeat(32),dir=join(root,'share-pending',batch);
  const file=join(dir,'example.txt'),other=join(root,'share-pending','b'.repeat(32));
  await mkdir(dir,{recursive:true});
  await writeFile(file,'pending');
  await writeFile(other,'leave alone');
  const manifest=join(dir,'manifest.json');
  const data={version:1,batchId:batch,text:'hello',files:[{path:file,name:'example.txt'}]};
  await writeFile(manifest,JSON.stringify(data));
  return {root,batch,dir,file,other,manifest,data};
}

test('cancel deletes only the selected pending batch and is idempotent',async t=>{
  const {root,batch,file,other}=await pendingBatch(t);
  const pending=await openShareBatch(root,batch);
  assert.deepEqual(pending.files,[file]);
  await Promise.all([pending.cancel(),pending.cancel()]);
  await assert.rejects(readFile(file),{code:'ENOENT'});
  assert.equal(await readFile(other,'utf8'),'leave alone');
});

test('blur during receipt copying cannot remove the source or start a second intake',async t=>{
  const {root,batch,file}=await pendingBatch(t);
  const pending=await openShareBatch(root,batch);
  let done;
  const copying=pending.receive(()=>new Promise(resolve=>{done=resolve;}));
  await pending.cancel();
  assert.equal(await openShareBatch(root,batch),null);
  assert.equal(await pending.receive(()=>assert.fail('duplicate intake')),null);
  assert.equal(await readFile(file,'utf8'),'pending');
  done({id:'durable',status:'unconfirmed'});
  assert.equal((await copying).id,'durable');
  await assert.rejects(readFile(file),{code:'ENOENT'});
});

test('an uncertain receipt RPC leaves the original batch intact after dismissal',async t=>{
  const {root,batch,file}=await pendingBatch(t);
  const pending=await openShareBatch(root,batch);
  await assert.rejects(pending.receive(async()=>{throw new Error('REQUEST_TIMEOUT');}),/REQUEST_TIMEOUT/);
  await pending.cancel();
  assert.equal(await readFile(file,'utf8'),'pending');
});

test('cleanup refuses an unrelated manifest, out-of-batch files and redirected directories',async t=>{
  const {root,batch,dir,file,other,manifest,data}=await pendingBatch(t);
  assert.equal(await openShareBatch(root,'..'),null);
  await writeFile(manifest,JSON.stringify({...data,batchId:'b'.repeat(32)}));
  assert.equal(await openShareBatch(root,batch),null);
  await writeFile(manifest,JSON.stringify({...data,files:[{path:other}]}));
  assert.equal(await openShareBatch(root,batch),null);
  const linked='c'.repeat(32);
  await symlink(dir,join(root,'share-pending',linked),'junction');
  await writeFile(manifest,JSON.stringify({...data,batchId:linked,files:[]}));
  assert.equal(await openShareBatch(root,linked),null);
  assert.equal(await readFile(file,'utf8'),'pending');
  assert.equal(await readFile(other,'utf8'),'leave alone');
});
