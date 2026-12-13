let jiraSessionTab;
async function jiraFetch(path,init={}){
  const url=new URL(path,'https://jit.o3.ru');
  if(url.origin!=='https://jit.o3.ru'||!url.pathname.startsWith('/rest/'))throw Error('Неизвестный адрес Jira');
  const method=init.method||'GET',signal=init.signal;
  const useTab=async id=>{
    signal?.throwIfAborted();
    const res=await chrome.tabs.sendMessage(id,{type:'fcrm:session',method,path:url.pathname+url.search,body:init.body},{frameId:0});
    signal?.throwIfAborted();
    if(!res?.status)throw Error('Вкладка Jira не ответила. Обновите доску Jira и повторите загрузку.');
    return new Response(res.status===204?null:res.text,{status:res.status,headers:{'Content-Type':res.type||'application/json'}});
  };
  const failed=r=>!r||[401,403].includes(r.status)||r.ok&&r.headers.get('content-type')?.includes('text/html');
  // Never replay mutations, even on a timeout or interrupted tab connection.
  if(jiraSessionTab!=null){
    try{
      const response=await useTab(jiraSessionTab);
      if(method!=='GET'||!failed(response))return response;
    }catch(error){if(method!=='GET'||signal?.aborted)throw error}
    jiraSessionTab=undefined;
  }
  let direct;
  try{direct=await globalThis.fetch(url,{...init,credentials:'include',redirect:'error'})}
  catch(error){if(method!=='GET'||signal?.aborted)throw error}
  if(method==='GET'&&failed(direct)&&chrome.tabs?.query){
    const tabs=await chrome.tabs.query({url:'https://jit.o3.ru/*'});
    for(const tab of tabs.sort((a,b)=>Number(b.active)-Number(a.active))){
      try{
        const r=await useTab(tab.id);
        if(!failed(r)){if(r.ok)jiraSessionTab=tab.id;return r}
        if(!direct||r.status===403)direct=r;
      }catch{signal?.throwIfAborted()}
    }
  }
  if(!direct||direct.ok&&failed(direct))throw Error('Нет ответа Jira. Обновите открытую доску Jira и повторите загрузку.');
  return direct;
}
