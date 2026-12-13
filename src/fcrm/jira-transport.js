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
  const html=r=>r.ok&&/text\/html/i.test(r.headers.get('content-type')||'');
  const failed=r=>!r||[401,403].includes(r.status)||html(r);
  async function mutation(response){
    // Jira may label an empty issue-link acknowledgement as HTML.
    if(!html(response))return response;
    if(/^\/rest\/api\/2\/issueLink(?:\/\d+)?$/.test(url.pathname)&&
       [200,201,204].includes(response.status)&&!(await response.clone().text()).trim())return response;
    throw Error('Jira вернула HTML вместо подтверждения записи. Проверьте вход в Jira.');
  }
  // Never replay mutations, even on a timeout or interrupted tab connection.
  if(jiraSessionTab!=null){
    try{
      const response=await useTab(jiraSessionTab);
      if(method!=='GET')return mutation(response);
      if(!failed(response))return response;
    }catch(error){if(method!=='GET'||signal?.aborted)throw error}
    jiraSessionTab=undefined;
  }
  let direct;
  try{direct=await globalThis.fetch(url,{...init,credentials:'include',redirect:'error'})}
  catch(error){if(method!=='GET'||signal?.aborted)throw error}
  if(method!=='GET')return mutation(direct);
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
