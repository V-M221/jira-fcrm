// Adapt the Jira board wizard to the extension tab. Its requests use page.js.
async function openFcrmWizard({host,esc,notice,details,onCreated}){
  const launcher=host.querySelector('[data-create]');
  const existing=document.getElementById('ozon-thread-sidebar');
  if(existing){existing.hidden=false;if(!existing.open)existing.showModal();existing.refreshConnection();existing.querySelector('[data-thread-close]').focus();return}
  const projectComponentRequests=new Map(),projectComponentRecords=new Map(),issueCreateMetaByProject={};
  const jiraGroupingUi={progressHtml:text=>'<span role="status">'+esc(text)+'</span>'};
  const showSaveToast=notice,showLinksSnackbar=()=>notice;
  function openSharedFcrmDetails({key}){
    details(key);
    return false;
  }
  function createThreadPicker(options,placeholder,selected=null,onPick=()=>{},searchPlaceholder){
    const element=document.createElement('span'),select=document.createElement('select');
    element.className='fc-picker';select.setAttribute('aria-label',placeholder);
    if(searchPlaceholder)select.dataset.searchable='';
    element.append(select);
    function draw(){
      const empty=new Option(placeholder,'');empty.disabled=true;
      const entries=selected&&!options.some(x=>x.id===selected.id)?[selected,...options]:options;
      select.replaceChildren(empty,...entries.map(x=>new Option(x.name,x.id)));
      select.value=selected?.id||'';
    }
    draw();
    const trigger=installFcrmObi.enhance(select);
    select.onchange=()=>{selected=options.find(x=>String(x.id)===select.value)||null;if(selected)onPick(selected)};
    return {element,trigger,selected:()=>selected,
      select(id){selected=options.find(x=>x.id===id)||null;draw()},
      update(next,keep=true){options=next;selected=next.find(x=>x.id===selected?.id)||(keep?selected:null);draw()},
      reset(){selected=null;draw()}};
  }
  function bindWizard(panel,dirty){
    const q=s=>panel.querySelector(s),close=q('[data-thread-close]');
    close.textContent='×';close.setAttribute('aria-label','Закрыть');
    q('#ozon-thread-title').textContent='Новая задача · DeepSeek';
    q('[data-thread-width]').textContent='';
    const nav=q('.ozon-thread-navigation');
    q('.ozon-thread-head').after(nav);
    nav.append(q('[data-thread-draft-nav]'));
    panel.oncancel=e=>{e.preventDefault();close.click()};
    panel.showModal();

    panel.refreshConnection=()=>refreshDeepseekReadiness(true);
    function guard(e){if(dirty()){e.preventDefault();e.returnValue=''}}
    window.addEventListener('beforeunload',guard);
    const observer=new MutationObserver(()=>{
      if(!panel.isConnected){observer.disconnect();window.removeEventListener('beforeunload',guard)}
    });
    observer.observe(panel.parentElement,{childList:true});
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
