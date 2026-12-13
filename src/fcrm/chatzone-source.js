// Never retry a write, forward credentials, or change the origin of a user's link.
async function chatZoneSource(rawUrl,position,read){
  const url=new URL(rawUrl), origin=url.origin, id=url.pathname.replace(/\/$/,'').split('/').at(-1);
  const valid=x=>typeof x==='string'&&/^[a-z0-9]{26}$/.test(x);
  function fail(code,text){
    throw Object.assign(new Error('chatZone · ссылка №'+position+'. '+text),{threadCode:'CHATZONE_'+code});
  }
  if(!valid(id)||!['https://chatzone.o3t.ru','https://chatzone.o3.ru'].includes(origin)||url.username||url.password)
    fail('LINK','Проверьте ссылку на сообщение.');
  async function get(postId,thread){
    let status=0,data,redirect=false;
    try{
      const response=await read(origin+'/api/v4/posts/'+postId+(thread?'/thread':''),{
        method:'GET',credentials:'include',cache:'no-store',redirect:'manual',headers:{Accept:'application/json'}
      });
      status=response.status;
      redirect=response.type==='opaqueredirect'||(status>=300&&status<400);
      if(response.ok)data=await response.json().catch(()=>null);
    }catch{}
    if(status===401)fail('AUTH','Сервис не подтвердил вход (401). Обновите вкладку chatZone и повторите подготовку.');
    if(status===403)fail('FORBIDDEN','Нет доступа к сообщению (403). Проверьте доступ к каналу.');
    if(status===404)fail('MISSING','Сообщение не найдено (404). Проверьте ссылку.');
    if(redirect||status===200&&!data)fail('FORMAT','Вместо данных пришла веб-страница или некорректный ответ. Откройте ссылку в этом профиле и обновите вкладку chatZone.');
    if(!status)fail('NETWORK','Нет ответа от сервиса. Проверьте соединение и повторите подготовку.');
    if(status!==200)fail('HTTP','Не удалось получить сообщение (HTTP '+status+'). Повторите подготовку.');
    return data;
  }
  const body=await get(id,true);
  let selected=body?.posts?.[id];
  if(!selected)selected=await get(id,false);
  if(selected?.id!==id||selected.delete_at)fail('MISSING','Исходное сообщение недоступно. Проверьте ссылку.');
  const rootId=selected.root_id||id;
  if(!valid(rootId))fail('FORMAT','Не удалось определить начало треда.');
  let posts=body?.posts;
  if(!posts?.[rootId]||!posts[id]){
    const thread=await get(rootId,true);
    posts=thread?.posts;
  }
  if(posts?.[rootId]?.id!==rootId||posts[rootId].root_id||posts[rootId].delete_at)
    fail('INCOMPLETE','В ответе нет начала обсуждения. Проверьте ссылку на исходное сообщение.');
  // A paginated root response can omit the selected reply.
  const messages=Object.fromEntries(Object.entries(posts).filter(([key,p])=>p?.id===key&&(key===rootId||p.root_id===rootId)));
  messages[id]??=selected;
  return {rootId,posts:messages,canonicalUrl:origin+url.pathname.replace(/\/$/,'').slice(0,-id.length)+rootId};
}
