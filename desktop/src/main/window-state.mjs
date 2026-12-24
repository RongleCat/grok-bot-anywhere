// Only the main window needs history. A progress bar follows one receipt,
// including its terminal update, and the card can unlock outstanding holds.
const held=item=>item.status==='unconfirmed'&&!item.holdResolved;

export function composerState(state,{card=false,sendId}={}){
 const {activeBotId,bots,composerPrefs,theme,runtime,host,accounts=[],recipients=[],inbox=[]}=state;
 const result={
  activeBotId,bots,composerPrefs,theme,runtime,host:{locale:host?.locale},
  accounts:accounts.map(({account,runtime})=>({account:{id:account?.id},runtime})),
  recipients:recipients.map(({botId,accountId,order,composerAfterSend})=>({botId,accountId,order,composerAfterSend}))
 };
 if(card)result.inbox=inbox.filter(item=>held(item)||item.id===sendId)
  .map(({id,botId,accountId,status,holdResolved,phase,progress,error})=>({id,botId,accountId,status,holdResolved,phase,progress,error}));
 return result;
}

export function companionState({account,connected,bots,runtime,inbox=[]}){
 return {
  account:account?{id:account.id}:null,connected,bots,
  runtime:{mainAgentId:runtime?.mainAgentId,statuses:runtime?.statuses??[]},
  inbox:inbox.filter(held).map(({botId,status,messageId})=>({botId,status,messageId}))
 };
}
