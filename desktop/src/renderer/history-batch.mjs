export const HISTORY_PAGE_SIZE=50;

// Keep only fields the history rows display. Upload byte counters go to the
// progress bar and should not invalidate a whole list of text and avatars.
export function historyBatch(inbox,botId,limit){
 const items=[];
 for(const row of inbox){
  if(botId&&row.botId!==botId)continue;
  if(items.length===limit)return {items,more:true};
  const {id,accountId,botId:target,botName,title,createdAt,status,phase,holdResolved,text}=row;
  items.push({id,accountId,botId:target,botName,title,createdAt,status,phase,holdResolved,text,
   files:row.files?.map(({name,bytes})=>({name,bytes})),replies:row.replies?.map(({text})=>({text}))});
 }
 return {items,more:false};
}
