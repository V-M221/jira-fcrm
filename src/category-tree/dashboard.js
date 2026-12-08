/* The dashboard receives only read-only CRM pages through the extension worker. */
export function createCategoryTree() {
  const fields = [['service','Сервис'],['product','Продукт'],['category','Категория'],['theme','Тема'],['queue','Очередь'],['branch','Направление'],['channel','Канал'],['priority','Приоритет']];
  const state = {groups:['service','product','category','theme'], rows:[], loading:false, loaded:false, error:'', progress:'', query:'', collapsed:new Set(), limit:500, run:0};
  let container;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const value = (x, missing = 'Не указано') => x == null || x === '' ? missing : String(x);
  function merge(categories, queues) {
    const byId = new Map(categories.map(c => [String(c.id), c]));
    const linked = new Map();
    for (const q of queues) {
      const id = String(q.alertType?.alertTypeId ?? '');
      if (!linked.has(id)) linked.set(id, []);
      linked.get(id).push(q);
    }
    const rows = [];
    function append(c, q) {
      const themes = c?.themes?.length ? c.themes : [null];
      for (const theme of themes) rows.push({service:value(c?.service), product:value(c?.product), category:value(c?.alertName ?? q?.alertType?.alertName,'Категория не найдена'), theme:value(theme?.name,'Без темы'), queue:value(q?.name,'Без очереди'), branch:value(q?.branch), channel:value(q?.channel), priority:value(q?.priority)});
    }
    for (const c of categories) {
      const qs = linked.get(String(c.id)) || [];
      if (!qs.length) append(c, null); else qs.forEach(q => append(c,q));
    }
    for (const q of queues) if (!byId.has(String(q.alertType?.alertTypeId ?? ''))) append(null,q);
    return rows;
  }
  function request(kind,page) {
    return new Promise((resolve,reject) => {
      try { chrome.runtime.sendMessage({type:'fcrm-category-tree-page',kind,page}, result => {
        if (chrome.runtime.lastError) return reject(new Error('Расширение не отвечает. Обновите страницу Jira.'));
        if (!result?.ok) return reject(new Error(result?.error || 'Не удалось получить данные CRM.'));
        resolve(result.data);
      }); } catch (_) { reject(new Error('Не удалось связаться с расширением.')); }
    });
  }
  async function load() {
    const run = ++state.run; state.loading=true; state.error=''; state.progress='Подключение к CRM…'; draw();
    try {
      let done=0, total=0;
      async function dataset(kind) {
        const first=await request(kind,1); const pages=Number(first.pageInfo?.totalPages);
        if (!Array.isArray(first.items) || !Number.isInteger(pages) || pages < 0 || pages > 10000) throw new Error('CRM вернула неожиданный формат списка.');
        total+=Math.max(1,pages); done++; state.progress=`Загружено страниц: ${done} из ${total} (расчёт уточняется)`; if (run===state.run) draw();
        const result = new Array(Math.max(1,pages)); result[0]=first.items; let next=2;
        async function worker() { while (next<=pages) { const page=next++; const data=await request(kind,page); if (!Array.isArray(data.items)) throw new Error('CRM вернула неполную страницу.'); result[page-1]=data.items; done++; if(run===state.run){state.progress=`Загружено страниц: ${done} из ${total} (расчёт уточняется)`;draw();} } }
        await Promise.all(Array.from({length:3},worker)); return result.flat();
      }
      const [categories,queues]=await Promise.all([dataset('categories'),dataset('queues')]);
      if(run!==state.run)return;
      state.rows=merge(categories,queues); state.loaded=true; state.counts={categories:categories.length,queues:queues.length}; state.limit=500;
    } catch(e) { if(run===state.run){state.error=e instanceof Error ? e.message : 'Ошибка загрузки данных CRM.'; state.loaded=false;state.rows=[];} }
    finally {if(run===state.run){state.loading=false;draw();}}
  }
  function draw() {
    if (!container || !container.isConnected) return;
    const focus = container.querySelector('[data-ct-search]') === document.activeElement;
    const caret = focus ? container.querySelector('[data-ct-search]').selectionStart : null;
    const query=state.query.trim().toLocaleLowerCase('ru');
    const rows=query ? state.rows.filter(r=>fields.some(([key])=>r[key].toLocaleLowerCase('ru').includes(query))) : state.rows;
    const opts = fields.map(([key,label])=>`<option value="${key}">${label}</option>`).join('');
    const groups = state.groups.map((key,i)=>`<span class="ct-group"><select data-ct-group="${i}" aria-label="Уровень группировки ${i+1}">${opts.replace(`value="${key}"`,`value="${key}" selected`)}</select><button data-ct-remove="${i}" title="Убрать уровень" aria-label="Убрать уровень">×</button></span>`).join('');
    let body='', shown=0;
    const keys = state.groups;
    const walk=(items,depth,path)=> {
      if (shown>=state.limit) return;
      if(depth===keys.length) {
        for (const row of items) { if(shown>=state.limit)break; shown++; body+=`<tr>${fields.map(([key])=>`<td>${esc(row[key])}</td>`).join('')}</tr>`; } return;
      }
      const map=new Map(); for(const row of items){const k=row[keys[depth]];if(!map.has(k))map.set(k,[]);map.get(k).push(row);}
      for(const [name,subset] of [...map].sort((a,b)=>a[0].localeCompare(b[0],'ru'))) {
        if(shown>=state.limit)break; const id=JSON.stringify([...path,name]); const closed=state.collapsed.has(id); shown++;
        body+=`<tr class="ct-heading"><td colspan="8"><button data-ct-toggle="${esc(id)}" aria-expanded="${!closed}" style="padding-left:${depth*18+8}px">${closed?'▸':'▾'} ${esc(name)} <small>(${subset.length})</small></button></td></tr>`;
        if(!closed)walk(subset,depth+1,[...path,name]);
      }
    };
    if(state.loaded)walk(rows,0,[]);
    container.innerHTML=`<section class="ct-panel"><header><div><h2>Категорийное дерево CRM</h2><p>Очереди связаны с категорией; темы перечислены внутри категории. Очередь показана рядом с каждой темой категории.</p></div><button data-ct-load ${state.loading?'disabled':''}>${state.loading?'Загрузка…':state.loaded?'Обновить данные':'Загрузить из CRM'}</button></header>
      ${state.loading?`<p role="status">${esc(state.progress)}</p>`:''}${state.error?`<p class="ct-error" role="alert">${esc(state.error)}</p>`:''}
      ${state.loaded?`<div class="ct-controls"><label>Поиск <input data-ct-search value="${esc(state.query)}" placeholder="По всем полям"></label><div><span>Группировка по порядку:</span> ${groups} ${keys.length<fields.length?'<button data-ct-add>+ Уровень</button>':''} <button data-ct-expand>Развернуть всё</button> <button data-ct-collapse>Свернуть всё</button></div></div><p class="ct-meta">Категорий: ${state.counts.categories} · Очередей: ${state.counts.queues} · Строк с учётом тем: ${rows.length}</p><div class="ct-scroll"><table><thead><tr>${fields.map(([,label])=>`<th>${label}</th>`).join('')}</tr></thead><tbody>${body || '<tr><td colspan="8">Ничего не найдено</td></tr>'}</tbody></table></div>${shown>=state.limit?'<button data-ct-more>Показать ещё</button>':''}`:'<p>Загрузите данные, чтобы настроить группировку и посмотреть таблицу.</p>'}</section>`;
    if(focus){const input=container.querySelector('[data-ct-search]');input.focus();if(caret!==null)input.setSelectionRange(caret,caret);}
  }
  function mount(el) {
    container=el; draw();
    el.addEventListener('click', e=>{
      const target=e.target.closest('button'); if(!target)return;
      if(target.hasAttribute('data-ct-load'))load();
      if(target.hasAttribute('data-ct-add')){const key=fields.find(([k])=>!state.groups.includes(k))?.[0];if(key)state.groups.push(key);state.collapsed.clear();draw();}
      if(target.hasAttribute('data-ct-remove')){state.groups.splice(Number(target.dataset.ctRemove),1);state.collapsed.clear();draw();}
      if(target.hasAttribute('data-ct-toggle')){const id=target.dataset.ctToggle;state.collapsed.has(id)?state.collapsed.delete(id):state.collapsed.add(id);draw();}
      if(target.hasAttribute('data-ct-expand')){state.collapsed.clear();draw();}
      if(target.hasAttribute('data-ct-collapse')){state.collapsed=new Set(state.rows.map(r=>JSON.stringify([r[state.groups[0]]])));draw();}
      if(target.hasAttribute('data-ct-more')){state.limit+=500;draw();}
    });
    el.addEventListener('change',e=>{if(e.target.matches('[data-ct-group]')){const index=Number(e.target.dataset.ctGroup), old=state.groups[index], selected=e.target.value, other=state.groups.indexOf(selected);state.groups[index]=selected;if(other>=0&&other!==index)state.groups[other]=old;state.collapsed.clear();draw();}});
    el.addEventListener('input',e=>{if(e.target.matches('[data-ct-search]')){state.query=e.target.value;state.limit=500;draw();}});
  }
  return {mount, merge};
}
