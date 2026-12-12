// Adapt the Jira board wizard to the extension tab. Its requests use page.js.
async function openFcrmWizard({host,esc,notice,onCreated}){
  const launcher=host.querySelector('[data-create]');
  const existing=document.getElementById('ozon-thread-sidebar');
  if(existing){existing.hidden=false;existing.refreshConnection();existing.querySelector('[data-thread-close]').focus();return}
  const projectComponentRequests=new Map(),projectComponentRecords=new Map(),issueCreateMetaByProject={};
  const jiraGroupingUi={progressHtml:text=>'<span role="status">'+esc(text)+'</span>'};
  const showSaveToast=notice,showLinksSnackbar=()=>notice;
  function openSharedFcrmDetails({key}){
    window.open('https://jit.o3.ru/browse/'+encodeURIComponent(key),'_blank','noopener,noreferrer');
    return false;
  }
  function bindWizard(panel,dirty){
    panel.refreshConnection=()=>refreshDeepseekReadiness(true);
    function guard(e){if(dirty()){e.preventDefault();e.returnValue=''}}
    window.addEventListener('beforeunload',guard);
    const observer=new MutationObserver(()=>{
      if(!panel.isConnected){observer.disconnect();window.removeEventListener('beforeunload',guard)}
    });
    observer.observe(document.body,{childList:true});
  }
  function confirmExit(panel,discard){
    if(panel.querySelector('dialog'))return;
    const d=document.createElement('dialog');
    d.className='fc-wizard-confirm';
    d.setAttribute('aria-label','Удалить черновик?');
    d.innerHTML='<strong>Удалить черновик?</strong><p>Введённые данные будут потеряны.</p><button class="ozon-ext-btn ozon-ext-btn-surface" autofocus>Продолжить редактирование</button><button class="ozon-ext-btn">Удалить черновик</button>';
    d.onkeydown=e=>e.stopPropagation();
    d.onclose=()=>d.remove();
    d.querySelector('button').onclick=()=>d.close();
    d.querySelector('button:last-child').onclick=()=>{d.close();discard()};
    panel.append(d);d.showModal();
  }
  /* packaged wizard */
  refreshDeepseekReadiness(true);
  await openThreadCreationSidebar({currentTarget:launcher});
}
