// Only watch this request's own assistant message, including tool call results.
// A missing history poll or a completed message is not evidence of a stall.
function searchStallDetector(){
  let last,changedAt;
  return message=>{
    if(!message||message.done===true||!discussionMessagePending(message)){
      last=undefined;return false;
    }
    const snapshot=JSON.stringify([message.content,message.status,message.output,message.tool_calls]);
    if(snapshot!==last){last=snapshot;changedAt=Date.now();return false}
    return Date.now()-changedAt>=60000;
  };
}
async function stopTemporarySearch(base,chatId,headers){
  if(!/^[a-z0-9_-]+$/i.test(chatId))return false;
  try{
    const response=await fetch(base+encodeURIComponent(chatId)+'/stop',{
      method:'POST',credentials:'include',headers,redirect:'error',signal:AbortSignal.timeout(8000)
    });
    return response.ok&&(await response.json()).status===true;
  }catch{return false}
}
