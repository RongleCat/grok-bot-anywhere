import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {menuHostTemplate,sharingApplicationPath} from '../src/share/host-path.mjs';

// Expectations are built with join() so the assertion describes the host layout
// rather than pinning a POSIX separator.
test('development and packaged builds both resolve a menu host template',()=>{
  assert.equal(menuHostTemplate({packaged:false,resourcesPath:'/unused',devRoot:'/repo/desktop'}),join('/repo/desktop','native','GrokBotMenuHost.app'));
  assert.equal(menuHostTemplate({packaged:true,resourcesPath:'/App.app/Contents/Resources',devRoot:'/unused'}),join('/App.app/Contents/Resources','native','GrokBotMenuHost.app'));
});

test('share intake launches the real application bundle in both modes',()=>{
  assert.equal(sharingApplicationPath({packaged:false,appPath:'/repo/desktop',execPath:'/repo/desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'}),'/repo/desktop/node_modules/electron/dist/Electron.app');
  assert.equal(sharingApplicationPath({packaged:true,appPath:'/Applications/Grok Bot Anywhere.app/Contents/Resources/app.asar',execPath:'/unused'}),'/Applications/Grok Bot Anywhere.app');
});

test('the runtime host is private, outside Applications and the share extension inbox',async()=>{
  const {ShareMenu}=await import('../src/main/share-menu.mjs');
  const menu=new ShareMenu({root:join('/data','ShareInbox'),applicationsRoot:'/Applications'});
  assert.equal(menu.host,join('/data','ShareMenu.noindex'));
});
