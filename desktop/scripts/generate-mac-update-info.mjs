// Build the electron-updater feed for the two macOS zips. The GitHub release
// workflow downloads both matrix artifacts, then runs this script once so the
// single latest-mac.yml lists arm64 and x64. Keep this file dependency-free:
// tests and CI both run it directly.
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {dirname,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');

export function selectMacZips(names,version){
  const list=(names??[]).filter(name=>typeof name==='string'&&name.endsWith('-mac.zip'));
  const arm64=list.find(name=>name.endsWith(`-${version}-arm64-mac.zip`))??null;
  const x64=list.find(name=>name.endsWith(`-${version}-mac.zip`)&&!name.includes('-arm64-'))??null;
  return {x64,arm64};
}

export function updateInfoFromFiles(files,{version,releaseDate=new Date().toISOString()}={}){
  if(!Array.isArray(files)||!files.length)throw new Error('NO_MAC_ZIPS');
  const primary=files.find(file=>file.arch==='x64')??files[0];
  // GitHub replaces spaces with dots in release assets. The generic provider
  // would otherwise request a different, percent-encoded path.
  const assetName=file=>file.name.replaceAll(' ','.');
  return {
    version:String(version??''),
    files:files.map(file=>({url:assetName(file),sha512:file.sha512,size:file.size})),
    path:assetName(primary),
    sha512:primary.sha512,
    releaseDate:String(releaseDate)
  };
}

const quote=value=>JSON.stringify(String(value));

export function renderUpdateYaml(info){
  const lines=[
    `version: ${quote(info.version)}`,
    'files:',
    ...info.files.flatMap(file=>[
      `  - url: ${quote(file.url)}`,
      `    sha512: ${quote(file.sha512)}`,
      `    size: ${Number(file.size)}`
    ]),
    `path: ${quote(info.path)}`,
    `sha512: ${quote(info.sha512)}`,
    `releaseDate: ${quote(info.releaseDate)}`,
    ''
  ];
  return lines.join('\n');
}

async function hashFile(path){
  return new Promise((resolveHash,reject)=>{
    const hash=createHash('sha512');
    const stream=createReadStream(path);
    stream.on('error',reject);
    stream.on('data',chunk=>hash.update(chunk));
    stream.on('end',()=>resolveHash(hash.digest('base64')));
  });
}

export async function collectMacZips(directory,version){
  const names=await readdir(directory);
  const selected=selectMacZips(names,version);
  const entries=[
    selected.x64?{name:selected.x64,arch:'x64'}:null,
    selected.arm64?{name:selected.arm64,arch:'arm64'}:null
  ].filter(Boolean);
  const files=[];
  for(const entry of entries){
    const path=join(directory,entry.name);
    const info=await stat(path);
    if(!info.isFile()||!info.size)throw new Error(`EMPTY_ZIP:${entry.name}`);
    files.push({...entry,size:info.size,sha512:await hashFile(path)});
  }
  return files;
}

function parseArgs(argv){
  const args={dir:'release',version:'',requireBoth:false};
  for(let index=0;index<argv.length;index++){
    const arg=argv[index];
    if(arg==='--require-both'){args.requireBoth=true;continue;}
    if(arg==='--dir'||arg==='--version'){
      const value=argv[index+1];
      if(value===undefined||value.startsWith('--'))throw new Error(`MISSING_VALUE:${arg}`);
      args[arg.slice(2)]=value;index++;continue;
    }
    if(arg.startsWith('--dir=')){args.dir=arg.slice(6);continue;}
    if(arg.startsWith('--version=')){args.version=arg.slice(10);continue;}
    throw new Error(`UNKNOWN_ARG:${arg}`);
  }
  return args;
}

async function main(){
  const args=parseArgs(process.argv.slice(2));
  const version=args.version||JSON.parse(await readFile(join(root,'package.json'),'utf8')).version;
  const directory=resolve(process.cwd(),args.dir);
  const files=await collectMacZips(directory,version);
  const missing=[!files.some(file=>file.arch==='x64')?'x64':null,!files.some(file=>file.arch==='arm64')?'arm64':null].filter(Boolean);
  if(args.requireBoth&&missing.length)throw new Error(`MISSING_ARCH:${missing.join(',')}`);
  if(!files.length)throw new Error(`NO_MAC_ZIPS_FOR_VERSION:${version}`);
  const info=updateInfoFromFiles(files,{version});
  const output=join(directory,'latest-mac.yml');
  await writeFile(output,renderUpdateYaml(info));
  console.log(`latest-mac.yml: version=${version} files=${files.map(file=>`${file.arch}:${file.name}`).join(',')} (${relative(root,output)})`);
}

if(process.argv[1]&&resolve(process.argv[1])===resolve(fileURLToPath(import.meta.url))){
  main().catch(error=>{
    console.error(error?.message??String(error));
    process.exit(1);
  });
}
