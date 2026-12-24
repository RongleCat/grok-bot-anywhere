import {execFile} from 'node:child_process';
import {copyFile,mkdir,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';

const run=promisify(execFile);

// Electron's background apps have LSUIElement but ship without bundle icons.
// Only touch the packaged copy, after electron-builder renames it and before signing.
export default async function afterPack({electronPlatformName,appOutDir,packager}){
 if(electronPlatformName!=='darwin')return;
 const name=packager.appInfo.productFilename;
 const contents=join(appOutDir,name+'.app','Contents');
 const frameworks=join(contents,'Frameworks');
 const icon='icon.icns';
 for(const entry of await readdir(frameworks,{withFileTypes:true})){
  if(!entry.isDirectory()||!entry.name.startsWith(name+' Helper')||!entry.name.endsWith('.app'))continue;
  const helper=join(frameworks,entry.name,'Contents');
  await mkdir(join(helper,'Resources'),{recursive:true});
  await copyFile(join(contents,'Resources',icon),join(helper,'Resources',icon));
  await run('/usr/bin/plutil',['-replace','CFBundleIconFile','-string',icon,join(helper,'Info.plist')]);
 }
}
