chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'fcrm-category-tree-page') return;
  if (sender.id !== chrome.runtime.id || !/^https:\/\/jit\.o3\.ru\//.test(sender.url || '') || !['categories','queues'].includes(message.kind) || !Number.isInteger(message.page) || message.page < 1 || message.page > 10000) {
    sendResponse({ok:false,error:'Недопустимый запрос.'}); return;
  }
  const endpoint = message.kind === 'categories' ? 'alertTypes' : 'queues';
  const url = new URL('https://crm.bank.ozon.ru/api/' + endpoint + '.json');
  url.search = new URLSearchParams({page:String(message.page),perPage:'40',filter:JSON.stringify(message.kind === 'categories' ? {showDeleted:false} : {}),sort:'CREATED_AT',sortDirection:'DESC'}).toString();
  fetch(url.href,{credentials:'include',headers:{accept:'application/json'},cache:'no-store'})
    .then(async response => {
      if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'Нет доступа к CRM. Войдите в CRM и повторите загрузку.' : 'CRM вернула ошибку ' + response.status + '.');
      const data = await response.json();
      if (!Array.isArray(data?.items) || !data.pageInfo) throw new Error('CRM вернула неожиданный ответ. Проверьте вход в CRM.');
      sendResponse({ok:true,data});
    })
    .catch(error => sendResponse({ok:false,error:error?.message || 'CRM недоступна. Проверьте подключение и вход в CRM.'}));
  return true;
});
