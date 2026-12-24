import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ShareMenu} from '../src/main/share-menu.mjs';
import {destinationPath,menuHostName,saveDestinationPath,slotExtensionPath} from '../src/share/model.mjs';
import {destinationInfo,saveDestinationInfo,plist} from '../src/share/plist.mjs';
import {removeLegacyHosts} from '../src/share/installed-hosts.mjs';

const mac={skip:process.platform!=='darwin'};
const png='data:image/png;base64,AA==';
const state=(ids=[],saveToLocal=false)=>({
 account:{id:'a'},saveToLocal,bots:ids.map(id=>({id,name:id})),
 recipients:ids.map((botId,order)=>({botId,order,enabled:true,sources:{wechat:true}}))
});
async function put(path,value){
 await mkdir(join(path,'..'),{recursive:true});
 await writeFile(path,value);
}
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'gba-hosts-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const applicationsRoot=join(dir,'Applications'),template=join(dir,'Template.app');
 const old=join(applicationsRoot,menuHostName);
 const legacy=slot=>put(join(destinationPath(old,slot),'Contents/Info.plist'),plist(destinationInfo(slot,'Grok Bot','/G.app','AppIcon.icns',3)));
 const commands=[],elected=new Set();
 const command=async(file,args)=>{
  commands.push([file,...args]);
  if(file.endsWith('/iconutil'))await writeFile(args[3],'icon');
  if(args[0]==='-e')args[1]==='use'?elected.add(args[3]):elected.delete(args[3]);
  return {stdout:[...elected].map(id=>'+    '+id+'(0.2.0)').join('\n')};
 };
 for(const path of ['MacOS/GrokBotMenuHost','Resources/share.entitlements','PlugIns/GrokBotShare1.appex/Contents/MacOS/GrokBotShare','PlugIns/GrokBotShare1.appex/Contents/Resources/binding.json','PlugIns/GrokBotSave.appex/Contents/MacOS/GrokBotSave','PlugIns/GrokBotSave.appex/Contents/Resources/AppIcon.icns'])await put(join(template,'Contents',path),'template');
 const menu=new ShareMenu({root:join(dir,'data','ShareInbox'),applicationsRoot,applicationPath:'/G.app',template,command,sleep:async()=>{}});
 await menu.initialize();
 return {dir,applicationsRoot,old,legacy,commands,command,menu};
}

test('legacy cleanup is scoped to verified hosts and preserves unrelated files and symlinks',async t=>{
 const {dir,applicationsRoot,old,legacy,commands,command}=await fixture(t);
 await legacy(1);
 await put(join(saveDestinationPath(old),'Contents/Info.plist'),plist(saveDestinationInfo('/G.app','icon',1)));
 await put(join(destinationPath(old,2),'Contents/Info.plist'),plist({...destinationInfo(2,'Test','/G.app','icon',1),CFBundleIdentifier:'unrelated'}));
 const other=join(dir,'other');
 await put(join(other,'Contents/Info.plist'),plist(destinationInfo(3,'Other','/G.app','icon',1)));
 await symlink(other,destinationPath(old,3),process.platform==='win32'?'junction':'dir');
 await put(join(old,'notes.txt'),'keep');
 assert.equal(await removeLegacyHosts(applicationsRoot,command),2);
 assert.equal(existsSync(destinationPath(old,1)),false);
 assert.equal(existsSync(saveDestinationPath(old)),false);
 assert.ok(existsSync(destinationPath(old,2))&&existsSync(destinationPath(old,3)));
 assert.equal(await readFile(join(old,'notes.txt'),'utf8'),'keep');
 assert.equal(commands.filter(([,action])=>action==='-u').length,2);
 assert.equal(await removeLegacyHosts(applicationsRoot,command),0);
});

test('empty menu creates no apps, captures no images and resumes interrupted legacy cleanup',mac,async t=>{
 const {menu,applicationsRoot,commands,legacy,old}=await fixture(t);
 const capture=()=>assert.fail('unexpected capture');
 await menu.update(state(),capture);
 assert.equal(existsSync(applicationsRoot),false);
 assert.equal(existsSync(menu.host),false);
 assert.deepEqual(commands,[]);
 for(let i=1;i<=12;i++)await legacy(i);
 await menu.initialize();
 await menu.sync(state());
 assert.equal(menu.status.needsUpdate,true);
 await menu.update(state(),capture);
 assert.equal(existsSync(destinationPath(old,1)),false);
 assert.equal(commands.filter(([,action])=>action==='-u').length,12);
 assert.equal(menu.status.needsUpdate,false);
});

test('manual repair restores missing configuration even when the menu has not changed',mac,async t=>{
 const {menu}=await fixture(t);
 const path=join(menu.root,'configuration.json');
 await menu.update(state([],true),[]);
 const expected=await readFile(path,'utf8');
 await rm(path);
 await menu.update(state([],true),[],{force:true});
 assert.equal(await readFile(path,'utf8'),expected);
});

test('only enabled destinations exist, retain their icon and require no recapture on removal',mac,async t=>{
 const {menu,applicationsRoot,commands}=await fixture(t);
 const captured=[];
 const capture=entries=>entries.map(({botId})=>{captured.push(botId);return {botId,png};});
 const names=async()=> (await readdir(join(menu.host,'Contents/Helpers'))).sort();
 await menu.update(state(['A','B']),capture);
 assert.deepEqual(await names(),['Destination01.app','Destination02.app']);
 const first=menu.installed.entries[0].extensionId;
 await menu.update(state(['B'],true),capture);
 assert.deepEqual(await names(),['Destination02.app','DestinationSave.app']);
 assert.deepEqual(captured,['A','B']);
 for(const app of [destinationPath(menu.host,2),saveDestinationPath(menu.host)]){
  const xml=await readFile(join(app,'Contents/Info.plist'),'utf8');
  const icon=xml.match(/<key>CFBundleIconFile<\/key><string>([^<]+)<\/string>/)[1];
  assert.ok(existsSync(join(app,'Contents/Resources',icon)));
 }
 await menu.update(state(['C','B']),capture);
 assert.notEqual(menu.installed.entries[0].extensionId,first);
 assert.deepEqual(captured,['A','B','C']);
 commands.length=0;
 await menu.initialize();
 await menu.sync(state(['C','B']));
 assert.equal(menu.status.needsUpdate,false);
 assert.deepEqual(commands.map(([,action])=>action),['-m']);
 await menu.update(state(),capture);
 assert.equal(existsSync(menu.host),false);
 assert.equal(existsSync(applicationsRoot),false);
});

test('failed replacement restores installed files and does not remove legacy hosts',mac,async t=>{
 const {menu,command,old,legacy}=await fixture(t);
 await menu.update(state(['A']),[{botId:'A',png}]);
 await legacy(1);
 const binding=join(slotExtensionPath(menu.host,1),'Contents/Resources/binding.json');
 const initial=await readFile(binding,'utf8');
 let fail=true;
 menu.command=async(file,args)=>{
  if(fail&&args[0]==='-f'){fail=false;throw new Error('registration');}
  return command(file,args);
 };
 await assert.rejects(menu.update(state(['B']),[{botId:'B',png}]),/MENU_UPDATE_FAILED/);
 assert.equal(await readFile(binding,'utf8'),initial);
 assert.ok(existsSync(destinationPath(old,1)));
 assert.equal(menu.installed.entries[0].botId,'A');
 assert.equal(menu.status.needsUpdate,true);
});
