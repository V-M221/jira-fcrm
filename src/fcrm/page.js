document.documentElement.className='fc-page';
document.title='FCRM · Бэклог';
const style=document.createElement('link');
style.rel='stylesheet';style.href='styles.css';document.head.append(style);
document.body.innerHTML='<main id="ozon-structure-root"><div class="fc-top"><strong>FCRM</strong><span>Бэклог</span><a target="_blank" rel="noopener" href="'+CONFIG.boardUrl+'">Доска Jira ↗</a>'+widgetTheme.control()+'</div><section class="fc-work" aria-label="FCRM"></section></main>';
installFcrmObi();
createFcrmTab().mount(document.querySelector('.fc-work'));
function fetch(path,init={}){
  const url=new URL(path,'https://jit.o3.ru');
  if(url.origin!=='https://jit.o3.ru'||!url.pathname.startsWith('/rest/'))throw Error('Неизвестный адрес Jira');
  return window.fetch(url,{...init,credentials:'include',redirect:'error'}).catch(error=>{
    if(error.name==='AbortError')throw error;
    throw Error('Нет подключения к Jira. Откройте доску Jira, проверьте вход и повторите загрузку.');
  });
}
