import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setImmediate as turn} from 'node:timers/promises';
import {AccountManager} from '../src/service/accounts.mjs';
import {ShareInbox} from '../src/service/share-inbox.mjs';
import {InboxStore} from '../src/service/store.mjs';
import {uploadFile} from '../src/service/upload.mjs';

async function workspace(t){
  const root=await mkdtemp(join(tmpdir(),'gba-resources-'));
  const store=new InboxStore(root);
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  return {root,store};
}

test('an interrupted share releases its preparation marker and can be prepared again',async t=>{
  const {root,store}=await workspace(t);
  store.saveRecipient('a','bot',{enabled:true,sources:{wechat:true}});
  const events=[];
  const inbox=new ShareInbox({root,session:{account:{id:'a'},store},onPreparing:data=>events.push(data.id)});
  await inbox.initialize();
  const path=join(root,'Preparing','copy.json');
  const marker=JSON.stringify({id:'copy',version:1,source:'wechat',accountId:'a',botId:'bot',mode:'compose'});
  await writeFile(path,marker);
  await inbox.drain();
  await inbox.drain();
  await rm(path);
  await inbox.drain();
  await writeFile(path,marker);
  await inbox.drain();
  assert.deepEqual(events,['copy','copy']);
});

test('share monitoring scans on startup, merges bursts, rechecks after a busy scan and closes',async t=>{
  const {monitorInbox}=await import('../src/service/inbox-monitor.mjs');
  const listeners=[],closed=[];
  const watch=(directory,options,listener)=>{
    listeners.push(listener);
    return Object.assign(new EventEmitter(),{close(){closed.push(directory);}});
  };
  let calls=0,release;
  const waiting=new Promise(resolve=>{release=resolve;});
  const monitor=monitorInbox({directories:['Preparing','Ready'],watch,drain:async()=>{
    if(++calls===1)await waiting;
  }});
  t.after(()=>{release();monitor.close();});
  await turn();
  assert.equal(calls,1);
  for(let i=0;i<100;i++)for(const notify of listeners)notify();
  await turn();
  assert.equal(calls,1);
  release();
  await turn();await turn();
  assert.equal(calls,2);
  monitor.request();
  monitor.close();
  for(const notify of listeners)notify();
  await turn();
  assert.equal(calls,2);
  assert.deepEqual(closed,['Preparing','Ready']);
});

test('a rejected PUT releases both the response and the unfinished upload body',async t=>{
  const {root}=await workspace(t);
  const path=join(root,'upload.bin');
  await writeFile(path,Buffer.alloc(1024*1024));
  let cancelled=false,upload;
  const fetchImpl=async(url,options)=>{
    if(options.method!=='PUT')return Response.json({mode:2,uploadToken:'test',put:{url:'https://storage.googleapis.com/test'}});
    upload=options.body[Symbol.asyncIterator]();
    assert.equal((await upload.next()).done,false);
    return new Response(new ReadableStream({cancel(){cancelled=true;}}),{status:503});
  };
  await assert.rejects(uploadFile({path,name:'upload.bin'},{credentials:{accessToken:'test'},botId:'bot',fetchImpl}),{message:'UPLOAD_FAILED',httpStatus:503});
  assert.equal(cancelled,true);
  assert.equal((await upload.next()).done,true);
});

async function accounts(t,overrides={}){
  const {store}=await workspace(t);
  const sdk={GrokBotClient:class{
    constructor(credentials){this.id=credentials.accessToken;Object.assign(this,overrides);}
    async getMe(){return {authId:this.id};}
    async listBots(){return {bots:[{id:'bot',name:'Bot',sessionId:'s'}],truncated:false};}
    async getRuntimeSettings(){return {};}
  }};
  const manager=new AccountManager({store,sdk});
  t.after(()=>manager.close());
  await manager.initialize({accounts:['a','b'].map(id=>({id,credentials:{accessToken:id}}))});
  return {manager,store};
}

test('one recipient change reads checked history once and skips hidden account history',async t=>{
  const {manager,store}=await accounts(t);
  await manager.receive({accountId:'a',botId:'bot',source:'drop',manual:true,text:'keep the full receipt'});
  manager.setAccountChecked('b',false);
  await turn();
  const scans=[],events=[];
  const list=store.list.bind(store);
  store.list=(id,...args)=>{scans.push(id);return list(id,...args);};
  manager.onEvent=event=>events.push(event);
  manager.configure({accountId:'a',botId:'bot',patch:{enabled:true}});
  await turn();
  assert.equal(events.length,1);
  assert.equal(events[0].data.inbox[0].text,'keep the full receipt');
  assert.deepEqual(scans,['a']);
});

test('a complete roster refresh closes deleted Bot streams without disturbing other Bots or accounts',async t=>{
  const signals=[];
  const {manager}=await accounts(t,{
    async *watchBot({signal}){
      signals.push(signal);
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    }
  });
  const session=manager.session('a');
  session.watch('bot','s');
  session.watch('bot','s2');
  session.watch('active','s');
  manager.session('b').watch('bot','s');
  session.watchErrors.bot='REPLY_DISCONNECTED';
  let truncated=true;
  session.client.listBots=async()=>({bots:[{id:'active',name:'Active'}],truncated});
  await session.refresh();
  assert.deepEqual(signals.map(s=>s.aborted),[false,false,false,false]);
  truncated=false;
  await session.refresh();
  assert.deepEqual(signals.map(s=>s.aborted),[true,true,false,false]);
  assert.equal(session.watches.size,1);
  assert.equal(session.watchErrors.bot,undefined);
});

test('a deletion updates only receipts that contain that reply, in the matching account and session',async t=>{
  let finished;
  const done=new Promise(resolve=>{finished=resolve;});
  const {manager,store}=await accounts(t,{
    async *watchBot(){
      yield {type:'message.deleted',data:{entryId:'gone'}};
      yield {type:'message.deleted',data:{entryId:'missing'}};
      finished();
    }
  });
  for(const [id,accountId,sessionId,replyId] of [['a1','a','s','gone'],['a2','a','s','other'],['a3','a','other','gone'],['b1','b','s','gone']]){
    store.add({id,accountId,botId:'bot',sessionId,files:[],status:'sent',replies:[{id:replyId,text:'answer'}]});
  }
  const writes=[],update=store.update.bind(store);
  store.update=(id,...args)=>{writes.push(id);return update(id,...args);};
  manager.watch({accountId:'a',botId:'bot',sessionId:'s'});
  await done;
  assert.deepEqual(store.get('a1','a').replies,[]);
  assert.deepEqual(writes,['a1']);
});

test('upload byte updates avoid repeated history scans and keep the terminal state',async t=>{
  const {manager,store}=await accounts(t,{sendMessage:async()=>({})});
  const path=join(store.root,'attachment');
  await writeFile(path,Buffer.alloc(100));
  const item=await manager.receive({accountId:'a',botId:'bot',source:'drop',manual:true,text:'sample',files:[path]});
  const events=[];
  manager.onEvent=event=>events.push(event);
  const session=manager.session('a');
  let now=Date.now();
  session.delivery.now=()=>now;
  let scans=0,progressScans;
  const list=store.list.bind(store);
  store.list=id=>{scans++;return list(id);};
  session.upload=async(file,{onProgress})=>{
    await turn();
    const before=scans;
    for(let i=1;i<=50;i++){
      now+=200;
      onProgress({bytes:i,totalBytes:file.bytes});
      await turn();
    }
    progressScans=scans-before;
    return {path:'uploaded',name:'attachment'};
  };
  const result=await manager.submit(item.id,'sample');
  assert.equal(progressScans,0);
  assert.equal(result.status,'sent');
  const updates=events.filter(event=>event.event==='upload.progress');
  assert.equal(updates.find(e=>e.data.progress.bytes===50)?.data.id,item.id);
  assert.ok(updates.every(e=>e.data.accountId==='a'&&!e.data.inbox));
  assert.equal(events.filter(e=>e.event==='state').at(-1).data.inbox[0].status,'sent');
});
