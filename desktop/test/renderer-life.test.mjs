import test from 'node:test';
import assert from 'node:assert/strict';
import {engineProps} from '../src/renderer/avatar-adapter.mjs';
import {cutoutStack} from '../src/renderer/group-avatar.mjs';

test('static avatars and paused avatars skip the per-window pointer listener',()=>{
  const props=extra=>engineProps({shape:'cloud',color:'blue',...extra},36);
  assert.equal(props({reducedMotion:true}).isFollowingPointer,false);
  assert.equal(props({visible:false}).isFollowingPointer,false);
  assert.equal(props({}).isFollowingPointer,true);
  assert.equal(props({follow:false}).isFollowingPointer,false);
});

test('a group avatar waits for actual host changes without polling',t=>{
  const intervals=t.mock.method(globalThis,'setInterval',()=>42);
  t.mock.method(globalThis,'setTimeout',()=>43);
  const stack=cutoutStack({isConnected:false,querySelectorAll:()=>[]});
  assert.equal(intervals.mock.callCount(),0);
  stack.stop();
});

test('scrolling and teardown release each avatar once and ignore stale observer callbacks',async()=>{
  const {watchAvatarHosts,dropTree}=await import('../src/renderer/avatar-view.mjs');
  let notify,disconnected=0,mounts=0,destroyed=0,stopped=0;
  class Observer{
    constructor(callback){notify=callback;}
    observe(target){assert.equal(target,host);}
    disconnect(){disconnected++;}
  }
  const host={
    isConnected:true,
    __paint(){mounts++;return {__avatar:{destroy(){destroyed++;}},__cutout:{stop(){stopped++;}}};},
    replaceChildren(child){this.firstElementChild=child;},
    querySelectorAll(selector){return this.firstElementChild&&['.avatar','.avatar-stack'].includes(selector)?[this.firstElementChild]:[];}
  };
  const root={dataset:{},querySelectorAll:selector=>selector==='.face-host'?[host]:host.querySelectorAll(selector)};
  watchAvatarHosts(root,80,Observer);
  const toggle=isIntersecting=>notify([{target:host,isIntersecting}]);
  toggle(true);toggle(true);toggle(false);toggle(false);
  assert.deepEqual([mounts,destroyed,stopped],[1,1,1]);
  toggle(true);
  dropTree(root);
  dropTree(root);
  host.replaceChildren();
  toggle(true);
  assert.deepEqual([mounts,destroyed,stopped,disconnected],[2,2,2,1]);
});

test('history progressively exposes all matching records and ignores off-page and upload progress changes',async()=>{
  const {historyBatch}=await import('../src/renderer/history-batch.mjs');
  const history=Array.from({length:105},(_,id)=>({id,botId:id%2?'b':'a',text:'old',progress:{bytes:123}}));
  const first=historyBatch(history,'a',50);
  assert.equal(first.items.length,50);
  assert.equal(first.items[0].progress,undefined);
  assert.equal(first.more,true);
  assert.equal(first.items.at(-1).id,98);
  history[0].progress.bytes++;
  history[100].text='new';
  assert.deepEqual(historyBatch(history,'a',50),first);
  const next=historyBatch(history,'a',100);
  assert.equal(next.more,false);
  assert.equal(next.items.length,53);
  assert.equal(next.items[50].text,'new');
  assert.deepEqual(next.items.slice(0,50),first.items);
  assert.equal(historyBatch(history,'',150).items.length,105);
  assert.deepEqual(historyBatch(history,'missing',50),{items:[],more:false});
});
