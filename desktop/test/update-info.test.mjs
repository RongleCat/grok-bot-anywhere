import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import yaml from 'js-yaml';
import {
  collectMacZips,
  renderUpdateYaml,
  selectMacZips,
  updateInfoFromFiles
} from '../scripts/generate-mac-update-info.mjs';

test('selectMacZips picks the two architectures and ignores other versions',()=>{
  const names=[
    'Grok Bot Anywhere-0.1.5-mac.zip',
    'Grok Bot Anywhere-0.1.6-arm64-mac.zip',
    'Grok Bot Anywhere-0.1.6-mac.zip',
    'Grok Bot Anywhere-0.1.6-win.zip'
  ];
  assert.deepEqual(selectMacZips(names,'0.1.6'),{
    x64:'Grok Bot Anywhere-0.1.6-mac.zip',
    arm64:'Grok Bot Anywhere-0.1.6-arm64-mac.zip'
  });
  assert.deepEqual(selectMacZips(['Grok Bot Anywhere-0.1.5-mac.zip'],'0.1.6'),{x64:null,arm64:null});
});

test('renderUpdateYaml produces one feed with both architecture entries',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'gba-update-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,'Grok Bot Anywhere-0.1.6-mac.zip'),'x64');
  await writeFile(join(dir,'Grok Bot Anywhere-0.1.6-arm64-mac.zip'),'arm');
  await writeFile(join(dir,'Grok Bot Anywhere-0.1.6-win.zip'),'win');
  await writeFile(join(dir,'Grok Bot Anywhere-0.1.5-mac.zip'),'old');

  const files=await collectMacZips(dir,'0.1.6');
  assert.deepEqual(files.map(file=>file.arch),['x64','arm64']);
  assert.deepEqual(files.map(file=>file.size),[3,3]);

  const info=updateInfoFromFiles(files,{version:'0.1.6',releaseDate:'2026-11-14T00:00:00.000Z'});
  assert.equal(info.path,'Grok.Bot.Anywhere-0.1.6-mac.zip');
  assert.equal(info.files.length,2);

  const parsed=yaml.load(renderUpdateYaml(info));
  assert.equal(parsed.version,'0.1.6');
  assert.equal(parsed.releaseDate,'2026-11-14T00:00:00.000Z');
  assert.equal(parsed.path,'Grok.Bot.Anywhere-0.1.6-mac.zip');
  assert.equal(parsed.files.length,2);
  assert.deepEqual(parsed.files.map(file=>file.url).sort(),[
    'Grok.Bot.Anywhere-0.1.6-arm64-mac.zip',
    'Grok.Bot.Anywhere-0.1.6-mac.zip'
  ]);
  assert.ok(parsed.files.every(file=>typeof file.sha512==='string'&&file.sha512.length>40));
  assert.ok(parsed.files.every(file=>file.size===3));
});

test('updateInfoFromFiles rejects empty input',()=>{
  assert.throws(()=>updateInfoFromFiles([],{version:'0.1.6'}),/NO_MAC_ZIPS/);
});

test('the CLI writes into a cwd-relative release directory',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'gba-update-cli-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,'Grok Bot Anywhere-0.1.6-mac.zip'),'x64');
  await writeFile(join(dir,'Grok Bot Anywhere-0.1.6-arm64-mac.zip'),'arm');
  const script=fileURLToPath(new URL('../scripts/generate-mac-update-info.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[script,'--dir','.','--version','0.1.6'],{cwd:dir,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const parsed=yaml.load(await readFile(join(dir,'latest-mac.yml'),'utf8'));
  assert.equal(parsed.version,'0.1.6');
  assert.equal(parsed.files.length,2);
});
