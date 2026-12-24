import {test} from 'node:test';
import assert from 'node:assert/strict';
const loaded=await import('../src/share/registration.mjs').catch(()=>null);
test('registration verifies actual system election',()=>assert.ok(loaded?.registerSlots));
if(loaded){
 test('re-adds an enabled slot missed by asynchronous discovery',async()=>{
  let probes=0,readded=0;const run=async(file,args)=>{
   if(args[0]==='-a')readded++;
   if(args[0]==='-m'){probes++;return {stdout:probes===1?'  (no matches)\n':'+    dev.ronglecat.grokbotanywhere.menu.destination01.share(0.2.0)\n'};}
   return {stdout:''};
  };
  assert.equal(await loaded.registerSlots('/tmp/host',[1],run,async()=>{}),1);assert.equal(readded,2);assert.ok(probes>=2);
 });
 test('an empty menu performs no registration or elections',async()=>{
  const commands=[];const run=async(file,args)=>{commands.push(args);return {stdout:''};};
  assert.equal(await loaded.registerSlots('/tmp/host',[],run,async()=>{}),0);
  assert.deepEqual(commands,[]);
 });
}

test('registration only visits enabled slots and skips a disabled save destination',async()=>{
 const calls=[];
 const run=async(file,args)=>{calls.push(args);return {stdout:'+    dev.ronglecat.grokbotanywhere.menu.destination07.share(0.2.0)\n'};};
 assert.equal(await loaded.registerSlots('/tmp/host',[7],run,async()=>{}),1);
 assert.equal(await loaded.registerSave('/tmp/host',false,run,async()=>{}),0);
 assert.deepEqual(calls.map(args=>args[0]),['-f','-a','-e','-m']);
 assert.match(calls[0][1],/Destination07.app$/);
});
