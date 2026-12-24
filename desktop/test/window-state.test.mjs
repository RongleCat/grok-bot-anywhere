import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NativeCompanion} from '../src/main/companion.mjs';

const state={
 account:{id:'a',email:'private'},connected:true,bots:[{id:'one',name:'bot'}],
 accounts:[{account:{id:'a'},runtime:{statuses:[]}}],recipients:[{botId:'one',order:2,prefix:'private'}],
 host:{locale:'zh-CN'},activeBotId:'one',runtime:{mainAgentId:'one',statuses:[]},
 inbox:[
  {id:'past',status:'sent',text:'private',files:[{path:'/private'}]},
  {id:'resolved',status:'unconfirmed',holdResolved:true},
  {id:'held',status:'unconfirmed',botId:'one',messageId:'message',accountId:'a',replies:['private']},
  {id:'active',botId:'one',phase:'uploading',progress:{bytes:100},text:'private'}
 ]
};

test('native state contains only unresolved holds, and unrelated history updates do not queue RPCs',async()=>{
 const calls=[];
 const native=new NativeCompanion({});
 native.ready=true;
 native.rpc={call:async(method,params)=>{calls.push({method,params});return {};}};
 await native.call('state',state);
 for(let i=0;i<100;i++)await native.call('state',{...state,inbox:[...state.inbox,{id:String(i),status:'sent'}]});
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].params.inbox,[{botId:'one',status:'unconfirmed',messageId:'message'}]);
 assert.doesNotMatch(JSON.stringify(calls),/private/);
 await native.call('state',{...state,inbox:[]});
 await native.call('state',{...state,account:{id:'b'},inbox:[]});
 assert.equal(calls.length,3);
 assert.deepEqual(calls[1].params.inbox,[]);
});

test('a failed native state delivery does not suppress the next snapshot',async()=>{
 const native=new NativeCompanion({});
 native.ready=true;
 let attempts=0;
 native.rpc={call:async()=>{if(!attempts++)throw new Error('TIMEOUT');return {};}};
 await assert.rejects(native.call('state',state),/TIMEOUT/);
 await native.call('state',state);
 assert.equal(attempts,2);
});

test('only the composer card receives holds and the active send, without message bodies',async()=>{
 const {composerState}=await import('../src/main/window-state.mjs');
 const compact=composerState(state);
 assert.equal(compact.inbox,undefined);
 assert.deepEqual(compact.bots,state.bots);
 assert.equal(compact.accounts[0].account.id,'a');
 assert.equal(compact.recipients[0].order,2);
 const card=composerState(state,{card:true,sendId:'active'});
 assert.deepEqual(card.inbox.map(row=>row.id),['held','active']);
 assert.equal(card.inbox[1].progress.bytes,100);
 assert.doesNotMatch(JSON.stringify(card),/private/);
});
