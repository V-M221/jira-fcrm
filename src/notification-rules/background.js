chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if(message?.type!=='fcrm-notification-page')return;
  if(sender.id!==chrome.runtime.id||!/^https:\/\/jit\.o3\.ru\//.test(sender.url||'')||!['list','detail'].includes(message.kind)){sendResponse({ok:false,error:'Недопустимый запрос.'});return;}
  const url=new URL('https://crm.bank.ozon.ru/api/'+(message.kind==='list'?'alertNotificationsList':'alertNotificationsRule')+'.json');
  if(message.kind==='list'){
    if(!Number.isInteger(message.value)||message.value<1||message.value>10000){sendResponse({ok:false,error:'Недопустимая страница.'});return;}
    url.search=new URLSearchParams({page:String(message.value),perPage:'40',filter:'{}',withTotal:'true'}).toString();
  }else{
    if(typeof message.value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(message.value)){sendResponse({ok:false,error:'Неизвестный формат ID правила.'});return;}
    url.search=new URLSearchParams({ruleId:message.value}).toString();
  }
  fetch(url.href,{credentials:'include',headers:{accept:'application/json'},cache:'no-store'})
    .then(async response=>{if(!response.ok)throw new Error(response.status===401||response.status===403?'Нет доступа к CRM. Войдите в CRM и повторите загрузку.':'CRM вернула ошибку '+response.status+'.');const data=await response.json();if(!data||typeof data!=='object')throw new Error('CRM вернула неожиданный ответ.');sendResponse({ok:true,data});})
    .catch(error=>sendResponse({ok:false,error:error?.message||'CRM недоступна. Проверьте подключение и вход в CRM.'}));
  return true;
});
