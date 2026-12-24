import {createAvatar} from './avatar-adapter.mjs';
import {cutoutStack,groupMembers,placeStack,stackPlan} from './group-avatar.mjs';

// List rows keep their dimensions when their contents scroll out of view.
export function avatarHost(size,paint){
 const host=document.createElement('div');
 host.className='face-host';
 host.style.width=host.style.height=`${size}px`;
 host.style.flex='none';
 host.__paint=paint;
 return host;
}

function disconnect(root){
 root.__avatarObserver?.disconnect();
 root.__avatarObserver=null;
}

// The owning subtree is the only place retaining controllers. Release engine
// listeners, mask observers and queued paints before removing that subtree.
export function dropTree(root){
 disconnect(root);
 for(const nested of root.querySelectorAll('[data-avatar-scroll]'))disconnect(nested);
 for(const stack of root.querySelectorAll('.avatar-stack')){stack.__cutout?.stop();stack.__cutout=null;}
 for(const face of root.querySelectorAll('.avatar')){
  if(face.__frame!=null)cancelAnimationFrame(face.__frame);
  face.__frame=null;
  face.__avatar?.destroy();
  face.__avatar=null;
 }
}

export function watchAvatarHosts(root,margin=80,Observer=IntersectionObserver){
 disconnect(root);
 const hosts=root.querySelectorAll('.face-host');
 if(!hosts.length)return;
 const observer=new Observer(entries=>{
  if(root.__avatarObserver!==observer)return;
  for(const {target,isIntersecting} of entries){
   if(!target.isConnected)continue;
   if(isIntersecting){
    if(!target.firstElementChild)target.replaceChildren(target.__paint());
   }else if(target.firstElementChild){
    dropTree(target);
    target.replaceChildren();
   }
  }
 },{root,rootMargin:`${margin}px 0px`});
 root.__avatarObserver=observer;
 root.dataset.avatarScroll='1';
 for(const host of hosts)observer.observe(host);
}

function pictureUrl(bot){
 const value=bot.avatar?.kind==='picture'?bot.avatar.picture?.url:'';
 if(typeof value!=='string'||!value)return '';
 try{const url=new URL(value);return ['https:','data:','blob:'].includes(url.protocol)?url.href:'';}catch{return '';}
}

function singleAvatar(bot,size,still,{theme,isMainBot,isRunningBot}){
 const target=document.createElement('div');
 target.className='avatar';
 target.style.width=target.style.height=`${size}px`;
 const paint=()=>{
  target.classList.remove('picture');
  target.__frame=requestAnimationFrame(()=>{
   target.__frame=null;
   if(!target.isConnected)return;
   target.__avatar=createAvatar(target,{
    agentId:bot.id,shape:bot.avatarShape,color:bot.avatarColor,size,
    main:!still&&isMainBot(bot),state:!still&&isRunningBot(bot)?'working':'idle',
    theme:theme==='system'?'auto':theme,
    reducedMotion:still||matchMedia('(prefers-reduced-motion:reduce)').matches,
    maxFrameRate:size<=36?30:60
   });
   target.closest('.avatar-stack')?.__cutout?.observe(target.shadowRoot);
  });
 };
 const url=pictureUrl(bot);
 if(url){
  const image=document.createElement('img');image.alt='';image.decoding='async';
  image.addEventListener('error',()=>{if(!target.isConnected)return;image.remove();paint();},{once:true});
  image.src=url;target.classList.add('picture');target.append(image);
 }else paint();
 return target;
}

export function botAvatar(bot,size,options){
 const members=groupMembers(bot,options.bots);
 if(members.length<2)return singleAvatar(members[0]??bot,size,options.still,options);
 const plan=stackPlan(members),root=document.createElement('div');
 root.className='avatar-stack';root.style.width=root.style.height=`${size}px`;root.dataset.count=String(plan.count);
 const faceSize=Math.round(size*plan.ratio);
 for(const member of plan.shown){
  const face=document.createElement('div');
  face.className='stack-face';
  face.append(singleAvatar(member,faceSize,true,options));
  root.append(face);
 }
 placeStack(root);
 root.__cutout=cutoutStack(root);
 return root;
}
