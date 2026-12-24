import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {plist} from '../src/share/plist.mjs';

test('mac packaging gives the Electron background helpers a real bundle icon before signing',{skip:process.platform!=='darwin'},async t=>{
 const {build}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
 assert.ok(build.afterPack);
 const {default:afterPack}=await import(new URL(build.afterPack,new URL('../',import.meta.url)));
 const appOutDir=await mkdtemp(join(tmpdir(),'gba-package-'));
 t.after(()=>rm(appOutDir,{recursive:true,force:true}));
 const productFilename=build.productName;
 const app=join(appOutDir,productFilename+'.app','Contents');
 const helper=join(app,'Frameworks',productFilename+' Helper (Renderer).app','Contents');
 await mkdir(join(app,'Resources'),{recursive:true});
 await mkdir(helper,{recursive:true});
 await writeFile(join(app,'Resources','icon.icns'),'icon data');
 const info=join(helper,'Info.plist');
 await writeFile(info,plist({LSUIElement:true,CFBundleIdentifier:'test.renderer'}));
 await afterPack({electronPlatformName:'win32'});
 await afterPack({appOutDir,packager:{appInfo:{productFilename}},electronPlatformName:'darwin'});
 const read=key=>execFileSync('/usr/bin/plutil',['-extract',key,'raw',info],{encoding:'utf8'}).trim();
 assert.equal(read('CFBundleIdentifier'),'test.renderer');
 assert.equal(read('LSUIElement'),'true');
 assert.equal(await readFile(join(helper,'Resources',read('CFBundleIconFile')),'utf8'),'icon data');
});
