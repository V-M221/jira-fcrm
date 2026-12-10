/* Standalone factory: serialized into the extension content script. */
export function createNotificationRules() {
  const fields=[['id','ID'],['name','Название правила'],['status','Статус'],['template','Текст уведомления'],['notificationType','Тип уведомления'],['channelName','Канал'],['queues','Очереди'],['stakeholders','Ответственные'],['createdAt','Создано'],['updatedAt','Обновлено'],['deactivatedAt','Деактивировано']];
  const defaults=['name','status','template','id','channelName'];
  const state={rows:[],loaded:false,loading:false,progress:'',error:'',failures:0,run:0,query:'',id:'',status:'',settings:false,columns:defaults.slice(),limit:100};
  try {const saved=JSON.parse(localStorage.getItem('fcrm-notification-columns')||'null');if(Array.isArray(saved)){const list=fields.map(([k])=>k).filter(k=>saved.includes(k));if(list.length)state.columns=list;}} catch (_) {}
  let container;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const str=v=>v == null || v === ''?'—':String(v);
  const statusLabel=value=>({ACTIVE:'Активно',INACTIVE:'Неактивно'})[value]||str(value);
  const date=value=>{if(!value)return '—';const parsed=new Date(value);return Number.isNaN(parsed.valueOf())?String(value):new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(parsed)};
  function request(kind,value){return new Promise((resolve,reject)=>{try {chrome.runtime.sendMessage({type:'fcrm-notification-page',kind,value},result=>{if(chrome.runtime.lastError)return reject(new Error('Расширение не отвечает. Обновите страницу Jira.'));if(!result?.ok)return reject(new Error(result?.error||'Ошибка загрузки CRM.'));resolve(result.data);});}catch(_){reject(new Error('Не удалось связаться с расширением.'));}})}
  function normalize(item,detail,error){
    const queue=Array.isArray(detail?.queues)?detail.queues.map(q=>q?.name).filter(Boolean).join(', '):'';
    const people=Array.isArray(item.stakeholders)?item.stakeholders.map(p=>typeof p==='string'?p:p?.fullName||p?.upn).filter(Boolean).join(', '):'';
    return {id:str(item.id),name:str(detail?.name||item.name),status:str(detail?.status||item.status),template:detail ? str(detail.template) : '',notificationType:detail ? str(detail.notificationType) : '',channelName:detail ? str(detail.channelName) : '',queues:detail ? str(queue) : '',stakeholders:str(people),createdAt:date(item.createdAt),updatedAt:date(item.updatedAt),deactivatedAt:date(item.deactivatedAt),detailError:error||''};
  }
  async function load(){
    if(state.loading)return;const run=++state.run;state.loading=true;state.error='';state.progress='Загружаем список правил…';draw();
    try{
      const first=await request('list',1);const pages=Number(first?.pageInfo?.totalPages);
      if(!Array.isArray(first?.items)||!Number.isInteger(pages)||pages<0||pages>10000)throw new Error('CRM вернула неожиданный формат списка правил.');
      const batches=[first.items];for(let p=2;p<=pages;p++){const result=await request('list',p);if(!Array.isArray(result?.items))throw new Error('CRM вернула неполную страницу правил.');batches.push(result.items);if(run===state.run){state.progress=`Загружаем список: страница ${p} из ${pages}`;draw();}}
      const items=batches.flat();const ids=new Set();for(const item of items){if(typeof item.id!=='string'||!item.id||ids.has(item.id))throw new Error('В списке CRM обнаружены записи без ID или повторяющиеся ID. Обновите данные.');ids.add(item.id);}
      let next=0,done=0,failed=0;const rows=new Array(items.length);
      state.progress=`Загружаем тексты правил: ${done} из ${items.length}`;draw();
      async function worker(){while(next<items.length){const index=next++;const item=items[index];try{const details=await request('detail',item.id);if(!details||String(details.id)!==item.id||typeof details.template!=='string')throw new Error('CRM вернула неожиданный ответ.');rows[index]=normalize(item,details,'');}catch(e){failed++;rows[index]=normalize(item,null,e instanceof Error?e.message:'Ошибка загрузки правила.');}done++;if(run===state.run){state.progress=`Загружаем тексты правил: ${done} из ${items.length}`;draw();}}}
      await Promise.all(Array.from({length:4},()=>worker()));if(run!==state.run)return;
      state.rows=rows;state.loaded=true;state.failures=failed;state.limit=100;
    }catch(e){if(run===state.run){state.error=e instanceof Error?e.message:'Не удалось загрузить правила.';state.loaded=false;state.rows=[];}}
    finally{if(run===state.run){state.loading=false;draw();}}
  }
  function draw(){
    if(!container?.isConnected)return;
    const active=container.contains(document.activeElement)?document.activeElement:null;
    const focus=active?.matches('[data-nr-search]')?'search':active?.matches('[data-nr-id]')?'id':'';const start=focus?active.selectionStart:null,end=focus?active.selectionEnd:null;
    const oldScroll=container.querySelector('.nr-scroll'),scroll=oldScroll?[oldScroll.scrollTop,oldScroll.scrollLeft]:null;
    const oldSettings=container.querySelector('.nr-settings-body'),settingsScroll=oldSettings?.scrollTop||0;
    const term=state.query.trim().toLocaleLowerCase('ru'),id=state.id.trim().toLocaleLowerCase('ru');
    const rows=state.rows.filter(r=>(!term||r.template.toLocaleLowerCase('ru').includes(term))&&(!id||r.id.toLocaleLowerCase('ru').includes(id))&&(!state.status||r.status===state.status));
    const visible=fields.filter(([k])=>state.columns.includes(k));
    const statuses=[...new Set(state.rows.map(r=>r.status))].filter(x=>x!=='—').sort((a,b)=>statusLabel(a).localeCompare(statusLabel(b),'ru'));
    const config=fields.map(([key,label])=>`<label class="nr-column"><input type="checkbox" data-nr-column="${key}" ${state.columns.includes(key)?'checked':''} ${state.columns.length===1&&state.columns.includes(key)?'disabled':''}><span>${esc(label)}</span></label>`).join('');
    let body=rows.slice(0,state.limit).map(row=>`<tr>${visible.map(([key])=>{let content=key==='status'?statusLabel(row[key]):row[key];if(row.detailError&&['template','notificationType','channelName','queues'].includes(key))return `<td><span class="nr-unavailable" title="${esc(row.detailError)}">Не загружено</span></td>`;return `<td class="${key==='template'?'nr-template':key==='id'?'nr-id':''}">${esc(content)}</td>`;}).join('')}</tr>`).join('');
    container.innerHTML=`<section class="ct-panel nr-panel"><header class="ct-header"><div class="ct-header-title"><span class="ct-eyebrow">CRM · СПРАВОЧНИКИ</span><h2>Правила уведомлений</h2><p>Поиск по текстам и просмотр правил уведомлений</p></div><button class="ct-primary" data-nr-load ${state.loading?'disabled':''}>${state.loading?'Загрузка…':state.loaded?'Обновить данные':'Загрузить из CRM'}</button></header>
    ${state.loading?`<p class="nr-progress" role="status">${esc(state.progress)}</p>`:''}${state.error?`<p class="ct-error" role="alert">${esc(state.error)}</p>`:''}
    ${state.loaded?`<div class="nr-toolbar"><label>Текст уведомления<input data-nr-search value="${esc(state.query)}" placeholder="Поиск по содержимому"></label><label>ID правила<input data-nr-id value="${esc(state.id)}" placeholder="Полностью или часть"></label><label>Статус<select data-nr-status><option value="">Все статусы</option>${statuses.map(s=>`<option value="${esc(s)}" ${state.status===s?'selected':''}>${esc(statusLabel(s))}</option>`).join('')}</select></label><button data-nr-settings aria-expanded="${state.settings}">⚙ &nbsp; Столбцы <span class="ct-settings-count">${visible.length}</span></button></div>
    ${state.failures?`<p class="nr-warning" role="alert">Не загружены тексты и детали ${state.failures} правил. Поиск по тексту может быть неполным. Нажмите «Обновить данные», чтобы повторить.</p>`:''}
    <div class="ct-table-heading"><div><strong>Правила</strong><span class="ct-meta">Найдено: ${rows.length} из ${state.rows.length}</span></div></div><div class="nr-scroll"><table><thead><tr>${visible.map(([,label])=>`<th>${esc(label)}</th>`).join('')}</tr></thead><tbody>${body||`<tr><td colspan="${visible.length}">Ничего не найдено</td></tr>`}</tbody></table></div>${rows.length>state.limit?`<button data-nr-more>Показать ещё (${rows.length-state.limit})</button>`:''}
    ${state.settings?`<div class="nr-settings-layer"><button class="nr-backdrop" data-nr-close aria-label="Закрыть настройки"></button><aside class="nr-settings" aria-label="Отображаемые столбцы"><header><div><strong>Столбцы таблицы</strong><p>Выберите, какие поля показывать</p></div><button data-nr-close aria-label="Закрыть настройки">×</button></header><div class="nr-settings-body">${config}</div></aside></div>`:''}`:'<div class="ct-empty"><strong>Данные ещё не загружены</strong><p>Загрузите правила, чтобы искать по тексту уведомлений.</p></div>'}</section>`;
    if(scroll){const el=container.querySelector('.nr-scroll');if(el){el.scrollTop=scroll[0];el.scrollLeft=scroll[1];}}
    if(state.settings){const el=container.querySelector('.nr-settings-body');if(el)el.scrollTop=settingsScroll;}
    if(focus){const el=container.querySelector(focus==='search'?'[data-nr-search]':'[data-nr-id]');el?.focus({preventScroll:true});if(start!=null&&end!=null)el?.setSelectionRange(start,end);}
  }
  function mount(el){container=el;draw();
    el.addEventListener('click',event=>{const target=event.target.closest('button');if(!target)return;if(target.hasAttribute('data-nr-load'))load();if(target.hasAttribute('data-nr-settings')){state.settings=true;draw();}if(target.hasAttribute('data-nr-close')){state.settings=false;draw();container.querySelector('[data-nr-settings]')?.focus();}if(target.hasAttribute('data-nr-more')){state.limit+=100;draw();}});
    el.addEventListener('input',event=>{if(event.target.matches('[data-nr-search]')){state.query=event.target.value;state.limit=100;draw();}else if(event.target.matches('[data-nr-id]')){state.id=event.target.value;state.limit=100;draw();}});
    el.addEventListener('change',event=>{if(event.target.matches('[data-nr-status]')){state.status=event.target.value;state.limit=100;draw();}else if(event.target.matches('[data-nr-column]')){const key=event.target.dataset.nrColumn;if(event.target.checked)state.columns=fields.map(([k])=>k).filter(k=>k===key||state.columns.includes(k));else if(state.columns.length>1)state.columns=state.columns.filter(k=>k!==key);try{localStorage.setItem('fcrm-notification-columns',JSON.stringify(state.columns))}catch(_){}draw();}});
    el.addEventListener('keydown',event=>{if(event.key==='Escape'&&state.settings){event.stopPropagation();state.settings=false;draw();container.querySelector('[data-nr-settings]')?.focus();}});
  }
  return {mount,normalize};
}
