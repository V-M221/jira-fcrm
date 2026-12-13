// Creation and linking are separate Jira writes. Once we have a key, only the
// link may be retried, after rereading the parent.
function openDevelopmentTask({host,project,source,request,esc}){
  const api='/rest/api/2/',key=source.key,design=project==='FTD';
  const titles={OB:'Бэкенд',OBFRONT:'Фронтенд',FTD:'Дизайн'};
  if(!Object.hasOwn(titles,project)||!/^FCRM-\d+$/.test(key))throw Error('Недоступный проект');
  const dialog=document.createElement('dialog');
  dialog.className='fc-editor fc-panel fc-development';
  dialog.setAttribute('aria-label',titles[project]+' · '+project);
  dialog.innerHTML='<div class="fc-bar"><strong>'+titles[project]+' · '+project+'</strong><button data-close aria-label="Закрыть">×</button></div>'+
    '<div class="fc-list"><p>Связь «В проекте» с '+esc(key)+' · '+esc(source.fields.summary)+'</p>'+
    '<div data-form><label>Название<input data-name maxlength="255" required></label>'+
    '<label>Описание<textarea data-body rows="7" required></textarea></label>'+
    (design?'<div class="fc-tools"><button data-ai-draft disabled>Подготовить с DeepSeek</button></div><label hidden data-follow>Уточнение для DeepSeek<textarea rows="2"></textarea></label>':'')+
    '<fieldset><legend>Компонент</legend><input type="search" aria-label="Поиск компонента" placeholder="Поиск компонента"><div data-options></div></fieldset></div>'+
    '<div role="status">Загружаем параметры Jira…</div></div><div role="alert"></div>'+
    '<div class="fc-foot"><button data-cancel>Отмена</button><button class="fc-primary" disabled data-save>Создать и связать</button></div>'+
    '<div class="fc-discard" hidden>Закрыть без сохранения?<button data-stay>Продолжить редактирование</button><button data-discard>Закрыть</button></div>';
  const q=s=>dialog.querySelector(s),save=q('[data-save]'),status=q('[role=status]'),error=q('[role=alert]');
  const name=q('[data-name]'),body=q('[data-body]'),form=q('[data-form]');
  let dirty=false,writing=false,ready=false,created='',unknown=false,meta,type,relation,components;
  const guard=e=>{if(writing||dirty){e.preventDefault();e.returnValue=''}};
  const confirm=visible=>{
    q('.fc-discard').hidden=!visible;
    form.inert=visible;q('.fc-foot').inert=visible;
    if(visible)q('[data-stay]').focus();
  };
  function close(){
    if(writing)return;
    if(dirty)return confirm(true);
    dialog.close();
  }
  dialog.oncancel=e=>{e.preventDefault();e.stopPropagation();if(q('.fc-discard').hidden)close();else confirm(false)};
  dialog.onkeydown=e=>e.stopPropagation();
  q('[data-close]').onclick=q('[data-cancel]').onclick=close;
  q('[data-discard]').onclick=()=>dialog.close();
  q('[data-stay]').onclick=()=>confirm(false);
  dialog.onclose=()=>{window.removeEventListener('beforeunload',guard);dialog.remove()};
  dialog.oninput=e=>{if(e.target.type!=='search')dirty=true};
  window.addEventListener('beforeunload',guard);
  host.append(dialog);dialog.showModal();

  const inProject=/^(в проекте|in project)$/i,parent=/^(задача проекта|project task)$/i;
  async function load(){
    save.disabled=true;error.textContent='';status.textContent='Загружаем параметры Jira…';
    try{
      const base=api+'issue/createmeta/'+project+'/issuetypes',page='?startAt=0&maxResults=1000';
      const [types,list,relations]=await Promise.all([
        request(base+page).catch(()=>request(api+'project/'+project+'/statuses')),
        request(api+'project/'+project+'/components'),request(api+'issueLinkType')]);
      type=(Array.isArray(types)?types:types.values||types.issueTypes||[]).find(t=>!t.subtask&&/^(задача|task)$/i.test(t.name.trim()));
      if(!type?.id)throw Error('В '+project+' недоступен тип «Задача»');
      const matches=relations.issueLinkTypes.filter(t=>inProject.test(t.outward)&&parent.test(t.inward)||inProject.test(t.inward)&&parent.test(t.outward));
      if(matches.length!==1)throw Error('Jira не подтвердила однозначный тип связи «В проекте»');
      relation=matches[0];
      components=list.filter(c=>c.id&&fcVisibleComponent(c)&&c.name).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
      if(!components.length)throw Error('Нет доступных компонентов '+project);
      const fields=await request(base+'/'+encodeURIComponent(type.id)+page).catch(()=>({fields:type.fields||{}}));
      const raw=fields.values||fields.fields||{};
      meta=Array.isArray(raw)?Object.fromEntries(raw.map(f=>[f.fieldId||f.key,f])):raw;
      const preferred=components.find(c=>design?c.name.trim().toLowerCase()==='bank crm':source.fields.components?.some(x=>x.name===c.name));
      if(preferred)components=[preferred,...components.filter(c=>c!==preferred)];
      q('[data-options]').innerHTML=components.map(c=>'<label><input type="radio" name="component" value="'+esc(String(c.id))+'" '+(c===preferred?'checked':'')+'>'+esc(c.name)+'</label>').join('');
      q('input[type=search]').oninput=e=>{
        const term=e.target.value.toLowerCase().trim();
        const rows=[...q('[data-options]').children];
        rows.forEach((row,i)=>row.hidden=!components[i].name.toLowerCase().includes(term));
        status.textContent=rows.every(r=>r.hidden)?'Нет совпадений':'';
      };
      ready=true;save.textContent='Создать и связать';status.textContent='';
    }catch(e){error.textContent=e.message;status.textContent='';save.textContent='Повторить загрузку'}
    finally{save.disabled=false;if(design)q("[data-ai-draft]").disabled=!ready}
  }

  if(design){
    const ai=q('[data-ai-draft]'),reply=q('[data-follow] textarea');
    ai.onclick=async()=>{
      const preview='<ftd_summary>'+name.value+'</ftd_summary>\n<ftd_description>'+body.value+'</ftd_description>';
      if((name.value||body.value)&&!reply.value.trim()){
        q('[data-follow]').hidden=false;reply.focus();error.textContent='Уточните, как изменить текущий текст.';return;
      }
      error.textContent='';ai.disabled=true;name.readOnly=body.readOnly=reply.readOnly=true;
      save.disabled=true;status.textContent='DeepSeek готовит черновик…';
      try{
        const res=await fcrmMessage({type:'o3ds:chat',mode:'design',issueKey:key,
          clarification:reply.value.trim()?{preview,reply:reply.value.trim()}:undefined});
        if(!dialog.open)return;
        const title=/<ftd_summary>([\s\S]*?)<\/ftd_summary>/i.exec(res.text)?.[1].trim();
        const description=/<ftd_description>([\s\S]*?)<\/ftd_description>/i.exec(res.text)?.[1].trim();
        if(!title||!description)throw Error('Не удалось получить черновик. Можно заполнить задачу вручную.');
        name.value=title;body.value=description;dirty=true;reply.value='';
        q('[data-follow]').hidden=false;ai.textContent='Уточнить с DeepSeek';
      }catch(e){error.textContent=e.message}
      finally{ai.disabled=false;name.readOnly=body.readOnly=reply.readOnly=false;save.disabled=false;status.textContent=''}
    };
  }
  const checkLink=async()=>{
    const current=await request(api+'issue/'+key+'?fields=issuelinks');
    if(current.key!==key||!Array.isArray(current.fields?.issuelinks))throw Error('Не удалось проверить связи '+key);
    return current.fields.issuelinks.some(l=>(l.inwardIssue||l.outwardIssue)?.key===created&&inProject.test(l.type?.[l.inwardIssue?'inward':'outward']));
  };
  async function bind(){
    if(await checkLink())return;
    const outward=inProject.test(relation.outward);
    try{
      await request(api+'issueLink','POST',{type:{name:relation.name},inwardIssue:{key:outward?key:created},outwardIssue:{key:outward?created:key}});
    }catch(e){if(await checkLink())return;throw e}
    if(!await checkLink())throw Error('Jira пока не подтвердила связь.');
  }
  async function create(){
    const component=q('[data-options] input:checked');
    if(!name.value.trim()||!body.value.trim()||name.value.length>255)throw Error('Заполните название (до 255 символов) и описание');
    if(!component||component.closest('label').hidden)throw Error('Выберите компонент проекта '+project);
    const fields={project:{key:project},issuetype:{id:String(type.id)},components:[{id:component.value}],summary:name.value.trim(),description:body.value.trim()};
    if(meta.reporter?.required){
      const me=await request(api+'myself');
      if(!me.name)throw Error('Jira не вернула имя автора');
      fields.reporter={name:me.name};
    }
    const missing=Object.entries(meta).filter(([id,m])=>m.required&&!m.hasDefaultValue&&!Object.hasOwn(fields,id));
    if(missing.length)throw Error('Jira требует дополнительные поля — '+missing.map(([id,m])=>m.name||id).join(', '));
    unknown=true;
    const res=await fetch(api+'issue',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({fields})});
    const result=await res.json().catch(()=>({}));
    if(!res.ok){
      if(res.status>=400&&res.status<500&&res.status!==408)unknown=false;
      throw Error([...(result.errorMessages||[]),...Object.values(result.errors||{})].join(' · ')||'Jira · HTTP '+res.status);
    }
    if(!new RegExp('^'+project+'-[0-9]+$').test(result.key))throw Error('Jira не вернула ключ задачи.');
    created=result.key;unknown=false;dirty=false;form.hidden=true;
    status.textContent=created+' создана. Проверяем привязку…';
  }
  save.onclick=async()=>{
    if(writing||unknown||q('[data-ai-draft]')?.disabled)return;
    if(!ready)return load();
    writing=true;form.inert=true;save.disabled=true;error.textContent='';
    q('[data-cancel]').disabled=q('[data-close]').disabled=true;
    try{
      if(!created)await create();
      await bind();
      dialog.returnValue=created;dialog.close();
    }catch(e){
      if(created){
        status.textContent=created+' создана, связь с '+key+' не подтверждена.';
        save.textContent='Повторить привязку';q('[data-cancel]').textContent='Закрыть';
      }
      error.textContent=(unknown?'Результат создания неизвестен. Проверьте проект '+project+' перед повтором. ':'')+e.message;
    }finally{
      writing=false;form.inert=false;save.disabled=unknown;
      q('[data-cancel]').disabled=q('[data-close]').disabled=false;
    }
  };
  load();return dialog;
}
