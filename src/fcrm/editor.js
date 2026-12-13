// The same field forms serve the table and the issue drawer.
function openFcrmEditor({typeIcon,related,quickAction,parentKey,epicBadge,avatar,host,k,field,anchor,planning,issueFields,names,esc,options,normalize,sprintCell,statusTone,updateIssue,notice,epics,rows,resolveThemes}){
  const dlg=document.createElement('dialog'),inline=!!field,side=!inline;
  const labels={...names,task:'Название',description:'Описание'};
  const api='/rest/api/2/',agile='/rest/agile/1.0/',issue=api+'issue/'+k;
  const ids={type:'issuetype',author:'reporter',created:'created',task:'summary',description:'description',owner:'assignee',customer:planning.customer,component:'components',epic:planning.epic,labels:'labels',points:planning.points[0],priority:'priority',status:'status',sprint:planning.sprint,theme:'issuelinks'};
  let expectedEpic,data,r,dirty=false,saving=false,revision=0,searchTimer,write,afterDiscard;
  const abort=new AbortController(),q=s=>dlg.querySelector(s),all=s=>[...dlg.querySelectorAll(s)];
  const btn=(action,text,attr='')=>'<button data-op="'+action+'" '+attr+'>'+esc(text)+'</button>';
  const main=()=>q('.fc-list'),fail=msg=>{q('[role=alert]').textContent=msg};
  const guard=e=>{if(dirty||saving){e.preventDefault();e.returnValue=''}};
  const mark=()=>host.querySelectorAll('[data-details="'+k+'"]').forEach(x=>x.closest('tr')?.classList.add('fc-current'));
  dlg.className='fc-editor '+(side?'fc-panel fc-details':'fc-inline');
  if(['owner','customer'].includes(field))dlg.classList.add('fc-people-picker');
  if(field==='epic')dlg.classList.add('fc-wide-edit','fc-epic-picker');
  if(field==='priority')dlg.classList.add('fc-priority');
  if(['theme','description','labels'].includes(field))dlg.classList.add('fc-wide-edit');
  dlg.setAttribute('aria-label',(inline?labels[field]:'Детали задачи')+' · '+k);
  dlg.innerHTML=(side?'<div class="fc-resizer" role="separator" aria-label="Ширина карточки" aria-orientation="vertical" tabindex="0"></div>':'')+
    '<div class="fc-bar"><strong></strong>'+btn('refresh','Обновить','title="Обновить карточку"')+btn('close','×','aria-label="Закрыть"')+'</div>'+
    '<div class="fc-list"></div><div role="alert"></div><div class="fc-foot"></div><div class="fc-discard" hidden>Есть несохранённые изменения.'+btn('stay','Продолжить правку')+btn('discard','Отбросить')+'</div>';
  if(!inline){
    dlg.classList.add('fc-compact');
    q('.fc-bar').insertAdjacentHTML('afterbegin',parentKey?btn('close','←','aria-label="Назад к '+esc(parentKey)+'" title="Назад к '+esc(parentKey)+'"'):'');
    q('[data-op=refresh]').insertAdjacentHTML('beforebegin',btn('expand','⛶','aria-label="Развернуть карточку" title="Развернуть карточку" aria-pressed="false"'));
  }
  host.append(dlg);mark();
  function width(n){
    const value=Math.min(innerWidth,Math.max(360,n||(inline?520:760)));
    dlg.style.width=value+'px';q('.fc-resizer').setAttribute('aria-valuenow',value);
  }
  if(side){
    const refresh=q('[data-op=refresh]');
    refresh.autofocus=true;refresh.setAttribute('aria-label',refresh.title);
    refresh.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 5v6h-6 M20 11a8 8 0 1 0-2 7"/></svg>';
    const widthKey=inline?'fcrm.drawerWidth':'fcrm.detailsWidth';
    let saved;try{saved=+localStorage.getItem(widthKey)||(!inline&&Math.max(760,+localStorage.getItem('fcrm.drawerWidth')))}catch{}
    width(saved);
    const grip=q('.fc-resizer'),persist=()=>{try{localStorage.setItem(widthKey,dlg.offsetWidth)}catch{}};
    grip.onpointerdown=e=>{grip.setPointerCapture(e.pointerId);grip.onpointermove=x=>width(innerWidth-x.clientX)};
    grip.onlostpointercapture=()=>{grip.onpointermove=null;persist()};
    grip.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();width(dlg.offsetWidth+(e.key==='ArrowLeft'?24:-24));persist()}};
  }
  dlg.showModal();
  if(!side&&anchor&&!dlg.classList.contains("fc-wide-edit")){
    const box=anchor.getBoundingClientRect();
    dlg.style.left=Math.max(8,Math.min(box.left,innerWidth-dlg.offsetWidth-8))+'px';
    if(box.bottom+360<innerHeight)dlg.style.top=Math.max(8,Math.min(box.bottom+4,innerHeight/2))+'px';
    else dlg.style.bottom=Math.max(8,Math.min(innerHeight-box.top+4,innerHeight/2))+'px';
  }
  if(side&&!matchMedia('(prefers-reduced-motion: reduce)').matches)dlg.animate([{translate:'100% 0'},{translate:'0 0'}],{duration:180});
  window.addEventListener('beforeunload',guard);
  let activeChild=null;
  dlg.onclose=()=>{
    revision++;clearTimeout(searchTimer);abort.abort();window.removeEventListener('beforeunload',guard);
    host.querySelectorAll('.fc-current').forEach(x=>x.classList.remove('fc-current'));dlg.remove();
  };
  function linked(id,field,anchor){
    if(activeChild)return;
    const scroll=main().scrollTop;
    const child=activeChild=openFcrmEditor({typeIcon,related,quickAction,parentKey:k,epicBadge,avatar,host,k:id,field,anchor,planning,issueFields,names,esc,options,normalize,sprintCell,statusTone,updateIssue,notice,epics,rows,resolveThemes});
    child.addEventListener('close',()=>{
      activeChild=null;
      if(!dlg.open)return;
      mark();
      if(child.dataset.changed){
        dlg.dataset.changed='true';
        if(id===k&&child.currentIssue)setData(child.currentIssue);
        const collapsed=all('details:not([open])').map(x=>x.querySelector('summary')?.textContent);
        view();
        for(const x of all('details'))if(collapsed.includes(x.querySelector('summary')?.textContent))x.open=false;
      }
      if(anchor?.isConnected)anchor.focus({preventScroll:true});
      main().scrollTop=scroll;
    },{once:true});
  }
  function leave(next){
    if(saving)return;
    if(!dirty)return next();
    afterDiscard=next;q('.fc-discard').hidden=false;main().inert=true;q('.fc-foot').inert=true;q('[data-op=stay]').focus();
  }
  function resume(){q('.fc-discard').hidden=true;main().inert=false;q('.fc-foot').inert=false}
  const back=()=>inline?dlg.close():view();
  dlg.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.defaultPrevented)return;
    e.preventDefault();e.stopPropagation();
    if(!e.repeat&&!activeChild)dlg.dispatchEvent(new Event('cancel',{cancelable:true}));
  });
  dlg.oncancel=e=>{e.preventDefault();e.stopPropagation();if(activeChild)return;if(!q('.fc-discard').hidden)resume();else leave(()=>dlg.close())};
  dlg.oninput=dlg.onchange=e=>{
    e.stopPropagation();
    if(e.target.matches('[data-value-input], [data-choice], [data-component]'))dirty=true;
  };
  dlg.onclick=e=>{
    e.stopPropagation();
    const b=e.target.closest('button[data-op]');if(!b||saving)return;
    const a=b.dataset.op,id=b.dataset.id;
    if(activeChild)return;
    if(a==='stay')return resume();
    if(a==='discard'){resume();dirty=false;return afterDiscard()}
    if(a==='close')return leave(()=>dlg.close());
    if(a==='back')return leave(back);
    if(a==='refresh')return leave(()=>{checks.clear();load(field,true)});
    if(a==='field')return leave(()=>linked(k,id,b));
    if(a==='more'){
      const compact=q('.fc-description').classList.toggle('fc-short');
      b.setAttribute('aria-expanded',String(!compact));b.textContent=compact?'Показать полностью':'Свернуть описание';
      if(compact)b.scrollIntoView({block:'nearest'});
      return;
    }
    if(a==='expand'){
      const expanded=dlg.classList.toggle('fc-expanded');
      b.setAttribute('aria-pressed',String(expanded));
      b.title=expanded?'Свернуть карточку':'Развернуть карточку';b.setAttribute('aria-label',b.title);return;
    }
    if(a==='copy'){
      const out=q('.fc-copy-feedback');
      const report=msg=>{out.textContent=msg;clearTimeout(out.timer);out.timer=setTimeout(()=>out.textContent='',2100)};
      if(b.dataset.login)navigator.clipboard.writeText(b.dataset.login).then(()=>report('Логин скопирован'),()=>report('Нет доступа к буферу обмена'));
      else quickAction(b).then(report);
      return;
    }
    if(a==='project'){
      const open=b.getAttribute('aria-expanded')==='true';
      b.setAttribute('aria-expanded',String(!open));b.closest('h4').nextElementSibling.hidden=open;return;
    }
    if(a==='transition')return leave(()=>transition(id));
    if(a==='development')return leave(()=>{
      const scroll=main().scrollTop;
      const child=activeChild=openDevelopmentTask({host,project:id,source:data,request,esc});
      child.addEventListener('close',async()=>{
        activeChild=null;
        if(!dlg.open||!child.returnValue)return;
        const key=child.returnValue;
        const sections=()=>all('.fc-list>details,.fc-operations>details,.fc-links>details');
        const states=sections().map(x=>x.open);
        const token=revision;
        saving=true;main().inert=true;
        try{
          const latest=await read();
          if(!dlg.open||token!==revision)return;
          setData(latest);updateIssue(data);mark();dlg.dataset.changed='true';
          view();
          sections().forEach((x,i)=>x.open=states[i]??x.open);
          main().scrollTop=scroll;
          const row=q('[data-peer="'+key+'"]');
          if(row){row.scrollIntoView({block:'nearest'});row.querySelector('button')?.focus({preventScroll:true})}
          notice(key+' создана и связана с '+k);
        }catch(e){fail(key+' создана и связана с '+k+'. Обновите карточку. '+e.message)}
        finally{saving=false;main().inert=false}
      },{once:true});
    });
    if(a==='linked')return leave(()=>linked(id,b.dataset.field||'',b));
    if(a==='save')return commit();
  };
  async function request(url,method='GET',body){
    const res=await fetch(url,{method,signal:abort.signal,cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    if(!res.ok){
      let err={};try{err=await res.json()}catch{}
      throw Error([...(err.errorMessages||[]),...Object.values(err.errors||{})].join(' · ')||'Ошибка Jira · HTTP '+res.status);
    }
    if(method==='GET')return res.json();
  }
  const read=async(key=k,fields=issueFields+',description,updated')=>{
    if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(key))throw Error('Некорректный ключ задачи');
    const x=await request(api+'issue/'+key+'?fields='+fields);
    if(x.key!==key||!x.fields)throw Error('Не удалось проверить задачу '+key);
    return x;
  };
  function setData(x){
    data=x;r=normalize(x,planning.sprint,planning.epic);ids.customer=r.customerField;dlg.currentIssue=x;
    const graph=new Map([...epics,...rows.map(t=>[t.key,t]),[k,r]]);
    resolveThemes(graph,[r],true);
  }
  function header(text){
    q('.fc-head-actions')?.remove();
    q('.fc-bar strong').textContent=text+' · '+k;fail('');main().scrollTop=0;
    q('.fc-foot').innerHTML='';dirty=false;write=null;
  }
  function footer(){q('.fc-foot').innerHTML=btn('back','Отмена')+btn('save','Сохранить','class="fc-primary"')}
  async function load(id='',sync=false){
    expectedEpic=undefined;
    const token=++revision;clearTimeout(searchTimer);main().onclick=null;main().onchange=null;
    header(id?labels[id]:'Задача');main().innerHTML='<div class="fc-skeleton" aria-label="Загрузка"></div>';
    try{
      if(id==='theme'&&!sync){
        r=r||rows.find(t=>t.key===k)||epics.get(k);
        if(r)return await themes(token);
      }
      const x=await read();
      if(id==='points'&&planning.points.length>1){
        const matched=planning.points.filter(key=>x.fields[key]!=null);
        if(matched.length!==1)throw Error('Не удалось однозначно определить поле оценки для записи');
        ids.points=matched[0];
      }
      if(token!==revision)return;
      setData(x);if(sync){updateIssue(data);mark()}
      if(id)await form(id,token);else view();
    }catch(e){if(token===revision){fail(e.message);main().innerHTML=btn('back',inline||!data?'Закрыть':'Назад');if(!data)q('[data-op=back]').dataset.op='close'}}
  }
  async function commit(){
    if(!write||saving)return;
    saving=true;main().inert=true;q('.fc-foot').inert=true;fail('');
    const save=q('[data-op=save]'),caption=save.textContent;save.textContent='Сохранение…';
    let accepted=false;
    try{
      await write();dlg.dataset.changed='true';accepted=true;dirty=false;
      const x=await read();
      if(expectedEpic!==undefined){
        if(!Object.hasOwn(x.fields,planning.epic)||normalize(x,planning.sprint,planning.epic).epic!==expectedEpic)
          throw Error('Jira не подтвердила новый Epic Link. Обновите задачу.');
      }
      setData(x);updateIssue(x);mark();
      if(inline){dlg.close();notice(k+' обновлена')}else view();
    }catch(e){
      if(accepted){write=null;main().innerHTML='';q('.fc-foot').innerHTML=btn('refresh','Обновить');fail('Jira приняла изменение. Не удалось перечитать задачу. '+e.message)}
      else fail(e.message);
    }finally{saving=false;main().inert=false;q('.fc-foot').inert=false;save.textContent=caption}
  }
  const epicType=t=>/^(эпик|epic)$/i.test(t);
  const section=(title,body)=>'<details open><summary>'+esc(title)+'</summary>'+body+'</details>';
  async function transition(id){
    if(saving||!/^\d+$/.test(id))return;
    saving=true;main().inert=true;fail('');
    let written=false;
    try{
      await request(issue+'/transitions','POST',{transition:{id}});
      written=true;dlg.dataset.changed='true';
      const x=await read();setData(x);updateIssue(x);mark();
      if(inline){dlg.close();notice(k+' обновлена')}else view();
    }catch(e){
      if(written)q('.fc-transitions')?.replaceChildren();
      fail(written?'Статус изменён. Обновите карточку.':e.message);
    }finally{saving=false;main().inert=false}
  }
  function transitionOptions(transitions,full){
    return (transitions||[]).filter(t=>/^\d+$/.test(t.id)).map(t=>{
      const status=t.to?.name||t.name,tone=statusTone({status,category:t.to?.statusCategory?.key});
      const required=Object.values(t.fields||{}).some(x=>x.required&&!x.hasDefaultValue);
      if(!full&&(required||status===r.status))return '';
      const caption=full&&t.name&&t.name!==status?t.name+' → '+status:status;
      const badge='<em class="'+tone+'">'+esc(caption)+'</em>';
      if(required)return '<a href="https://jit.o3.ru/browse/'+k+'" target="_blank" rel="noopener" title="Заполните обязательные поля в Jira">'+badge+' в Jira ↗</a>';
      return '<button data-op="transition" data-id="'+t.id+'" title="Перевести в статус · '+esc(status)+'">'+badge+'</button>';
    }).join('');
  }
  function showTransitions(){
    const node=q('.fc-transitions');
    request(issue+'/transitions?expand=transitions.fields').then(({transitions})=>{
      if(!node.isConnected)return;
      node.innerHTML=transitionOptions(transitions,false);
      if(node.childElementCount)node.insertAdjacentHTML('afterbegin','<span>Перевести в →</span>');
    }).catch(()=>node.replaceChildren());
  }
  const loginControl=name=>name?'<span class="fc-user-login"><button type="button" data-op="copy" data-login="'+esc(name)+'" aria-label="Скопировать логин '+esc(name)+'" title="Скопировать логин"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H4a1 1 0 0 0-1 1v11h2"/></svg></button></span>':'';
  function labelControls(){
    const area=q('[data-attr=labels] .fc-value');
    const current=data.fields.labels||[];
    const protectedLabel=x=>x.toLowerCase()==='fcrm_umb_epic';
    area.innerHTML=current.map(x=>'<span class="fc-tag"><span>'+esc(x)+'</span>'+
      (protectedLabel(x)?'':'<button type="button" data-remove-label="'+esc(x)+'" aria-label="Удалить метку '+esc(x)+'" title="Удалить метку">×</button>')+'</span>').join('')+
      '<button data-add-label type="button" aria-label="Добавить метку" title="Добавить метку"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 8h10M8 3v10"/></svg></button>';
    async function change(ops){
      if(saving||!ops.length)return;
      saving=true;main().inert=true;fail('');
      let accepted=false;
      try{
        await request(issue,'PUT',{update:{labels:ops}});
        accepted=true;dlg.dataset.changed='true';
        const updated=await read();
        setData(updated);updateIssue(updated);mark();
        if(!inline&&ops.some(x=>x.add&&protectedLabel(x.add)))view();
        else labelControls();
      }catch(e){
        fail(accepted?'Jira приняла изменения. Обновите карточку. '+e.message:e.message);
      }finally{saving=false;main().inert=false}
    }
    for(const b of area.querySelectorAll('[data-remove-label]')){
      b.onclick=()=>change([{remove:b.dataset.removeLabel}]);
    }
    const add=area.querySelector('[data-add-label]');
    add.onclick=()=>{
      const form=document.createElement('form');
      form.className='fc-tag-form';
      form.innerHTML='<input aria-label="Новая метка" placeholder="Новая метка" autocomplete="off" required><button type="submit" class="fc-primary">Добавить</button><button type="button" aria-label="Отменить добавление">×</button>';
      add.replaceWith(form);
      const input=form.querySelector('input');
      input.focus();
      const cancel=()=>{form.replaceWith(add);add.focus()};
      form.querySelector('[type=button]').onclick=cancel;
      makeLabelSuggestions(input,{issueId:data.id,existing:current,known:()=>[...rows,...related.values()].flatMap(x=>x.labelNames||[])});
      input.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();cancel()}});
      input.oninput=()=>input.setCustomValidity('');
      form.onsubmit=e=>{
        e.preventDefault();
        const seen=new Set(current.map(x=>x.toLowerCase()));
        const next=input.value.split(/[,\s]+/).filter(x=>x&&!seen.has(x.toLowerCase())&&seen.add(x.toLowerCase()));
        if(!next.length){input.setCustomValidity('Введите новую метку');input.reportValidity();return}
        change(next.map(add=>({add})));
      };
    };
  }
  // Cache only within this drawer. A new task or changed inputs start fresh checks.
  const checks=new Map();
  function checkFields(){
    if(!/^FCRM-\d+$/.test(k))return;
    const input={subjectKey:k,componentId:data.fields.components?.[0]?.id,summary:r.task,description:String(data.fields.description||''),componentName:r.componentNames[0]||'',themeKey:r.themeKeys?.[0]||''};
    const signature=JSON.stringify([input,r.componentNames,r.themeKeys]);
    for(const operation of ['component','theme']){
      const area=q('[data-attr="'+operation+'"] .fc-value');
      if(!area)continue;
      const name=operation==='component'?'компонента':'тематики';
      const current=operation==='component'?(data.fields.components||[]).map(x=>String(x.id)):(r.themeKeys||[]);
      const badge=document.createElement('button'),info=document.createElement('div');
      badge.type='button';badge.className='fc-advice';badge.dataset.check=operation;
      info.className='fc-advice-note';info.hidden=true;info.id='advice-'+crypto.randomUUID();
      badge.setAttribute('aria-controls',info.id);badge.setAttribute('aria-expanded','false');
      badge.setAttribute('aria-live','polite');
      const fieldButton=area.querySelector('[data-op=field]');
      const line=document.createElement('div');
      line.className='fc-advice-line';
      fieldButton.title=fieldButton.textContent;
      line.append(fieldButton,badge);
      area.append(line,info);
      async function run(retry=false){
        info.hidden=true;badge.setAttribute('aria-expanded','false');
        badge.disabled=true;badge.dataset.state='pending';badge.textContent='Проверяем…';
        badge.title='DeepSeek · проверка '+name;
        let entry=checks.get(operation);
        if(retry||entry?.signature!==signature){
          entry={signature};
          entry.pending=fetchDraftAdvice(operation,input,input.componentName,
            ()=>!abort.signal.aborted&&dlg.open&&checks.get(operation)===entry);
          checks.set(operation,entry);
        }
        let result;
        try{result=await entry.pending}catch(e){result={state:'unavailable',reason:e.message}}
        if(!badge.isConnected||!dlg.open||checks.get(operation)!==entry||!result)return;
        const item=result.items?.[0],same=item&&(current.includes(String(item.key))||operation==='component'&&r.componentNames.includes(item.title));
        const failed=result.state==='unavailable'||!item;
        const label=item?(operation==='theme'?item.key+' · ':'')+item.title:'';
        const status=failed?'Повторить':same?'✓ Подходит':'Не подходит';
        badge.dataset.state=failed?'error':same?'ok':'suggest';
        badge.textContent=status;
        const detail=failed?'Не удалось получить оценку. Нажмите для повторной проверки.':
          [!same&&'Рекомендуется '+label,item.reason].filter(Boolean).join(' · ');
        badge.title='DeepSeek · проверка '+name+' · '+(detail||status);
        if(failed){
          badge.onclick=()=>run(true);
          badge.disabled=false;
          return;
        }
        badge.onclick=()=>{info.hidden=!info.hidden;badge.setAttribute('aria-expanded',String(!info.hidden))};
        badge.disabled=false;
        info.textContent='DeepSeek · '+(detail||status)+' ';
        const again=document.createElement('button');
        again.type='button';again.textContent='Повторить';again.title='Повторить проверку '+name;
        again.onclick=()=>run(true);info.append(again);
      }
      void run();
    }
  }
  function view(){

    revision++;clearTimeout(searchTimer);main().onclick=null;main().onchange=null;header('Задача');
    const editable=id=>!['author','created'].includes(id)&&ids[id]&&!(epicType(r.type)&&['epic','sprint'].includes(id));
    const longDescription=data.fields.description?.length>500;
    const obKey=String(r.ob||epics.get(r.epic)?.ob||'').toUpperCase().match(/OBPROJECT-\d+/)?.[0];
    const route=r.themePaths?.map(path=>path.join(' → ')).join(' · ');
    const hints={
      theme:(route?'Путь к тематике — '+route+'. ':'В загруженных данных тематика не найдена. ')+
        'Тематика — задача с меткой fcrm_umb_epic. Сначала проверяем саму задачу и прямые связи «Задача проекта», затем эпик и вышестоящие задачи. Показываем все тематики на ближайшем уровне.',
      ob:(obKey?'Источник — '+(r.ob?k:r.epic)+' → '+obKey+'. ':r.ob?'Ключ OBPROJECT не распознан. ':'Ключ OBPROJECT не найден. ')+
        'Берём ключ из поля Jira customfield_20100 текущей задачи. Если поле пустое, проверяем то же поле её эпика. Название, цветную метку и статус загружаем из OBPROJECT.'
    };
    const hint=id=>hints[id]?'<button type="button" class="fc-help" data-help="'+id+'" aria-label="Как определяется поле «'+esc(labels[id])+'»">?</button>':'';
    const groups=[
      ['Основное',['status','type','priority','labels','created']],
      ['Планирование',['points','sprint','component','epic',...(k.startsWith('FCRM-')?['theme','ob']:r.ob?['ob']:[])]],
      ['Участники',['owner','customer','author']]
    ];
    const controls=id=>'data-id="'+id+'" title="'+esc(labels[id])+'"';
    main().innerHTML='<div class="fc-title">'+btn('field',r.task,controls('task'))+'</div>'+
      groups.map(([name,attrs])=>section(name,'<div class="fc-attributes">'+attrs.map(id=>{
        let text=id==='sprint'?sprintCell(r):esc(r[id]??(id==='points'?'—':''));
        if(id==='ob'&&obKey)text='<span data-ob-card>'+esc(obKey)+'</span>';
        if(id==='epic'&&r.epic)text+=epicBadge(epics.get(r.epic));
        if(['owner','customer','author'].includes(id)){
          text=[data.fields[ids[id]]].flat().filter(Boolean).map(person=>{
            const owner=String(person.displayName||(person.name?'Пользователь':'')||person.key||person.value||(typeof person==='string'?person:'')).trim();
            const images=person.avatarUrls;
            const login=loginControl(person.name);
            const tag=editable(id)?'button':'span';
            return owner?'<div class="fc-user"><'+tag+(editable(id)?' data-op="field" '+controls(id):'')+' class="fc-person">'+avatar({owner,avatar:images?.['24x24']||images?.['48x48']||images?.['32x32']||images?.['16x16']})+'<span>'+esc(owner)+'</span></'+tag+'>'+login+'</div>':'';
          }).join('');
        }
        if(text&&id==='type')text=typeIcon(r.type)+text;
      if(text&&id==='status')text='<em class="'+statusTone(r)+'">'+text+'</em>';
      if(text&&id==='priority')text=jiraPriorityService.icon(r.priority)+text;
        const control=id==='labels'?'':text&&['owner','customer','author'].includes(id)?text:editable(id)?'<button data-op="field" '+controls(id)+'>'+(text||'Выбрать')+'</button>':'<span>'+(text||'—')+'</span>';
        const transitions=id==='status'?'<div class="fc-transitions" aria-label="Быстрая смена статуса"></div>':'';
        return '<div class="fc-attr" data-attr="'+id+'"><span>'+esc(labels[id])+hint(id)+'</span><div class="fc-value">'+control+transitions+'</div>'+'</div>';
      }).join('')+'</div>')).join('')+
      section('Описание','<div class="fc-description'+(longDescription?' fc-short':'')+'" title="Двойной клик для редактирования">'+preview(data.fields.description)+'</div>'+(longDescription?btn('more','Показать полностью','aria-expanded="false"'):'')+btn('field','Изменить описание',controls('description')))+
      '<div class="fc-operations"></div>';
    main().onscroll=()=>all('.fc-field-tip:popover-open').forEach(t=>{if(t.shownAtScroll!==main().scrollTop)t.hidePopover()});
    labelControls();
    for(const button of all('[data-help]')){
      const tip=document.createElement('div');
      tip.className='fc-field-tip';tip.popover='auto';tip.setAttribute('role','tooltip');
      tip.id='fc-hint-'+crypto.randomUUID();tip.textContent=hints[button.dataset.help];
      button.setAttribute('aria-describedby',tip.id);button.after(tip);
      function show(){
        tip.shownAtScroll=main().scrollTop;
        if(!tip.matches(':popover-open'))tip.showPopover();
        const pos=button.getBoundingClientRect();
        tip.style.left=Math.max(8,Math.min(pos.left,innerWidth-tip.offsetWidth-8))+'px';
        tip.style.top=(pos.bottom+tip.offsetHeight+12<innerHeight?pos.bottom+6:Math.max(6,pos.top-tip.offsetHeight-6))+'px';
      }
      button.onmouseenter=button.onfocus=button.onclick=show;
      button.onmouseleave=()=>{if(document.activeElement!==button)tip.hidePopover()};
      button.onblur=()=>tip.hidePopover();

    }
    if(obKey){
      const target=q('[data-ob-card]');
      const drawOb=x=>{
        if(!target?.isConnected)return;
        target.innerHTML=btn('linked',obKey+(x?.task?' · '+x.task:''),'data-id="'+obKey+'"')+'<span class="fc-ob-badges">'+epicBadge(x)+(x?.status?'<em class="'+statusTone(x)+'">'+esc(x.status)+'</em>':'')+'</span>';
      };
      drawOb(epics.get(obKey));
      if(!epics.has(obKey))read(obKey,planning.epicFields||issueFields).then(x=>drawOb(normalize(x,planning.sprint,planning.epic))).catch(()=>{});
    }
    q('.fc-description').ondblclick=e=>{if(!e.target.closest('a')&&!saving)leave(()=>linked(k,'description',q('.fc-description')))};
    showTransitions();
    checkFields();
    const records=new Map([...epics,...rows.map(x=>[x.key,x]),...related]);
    const lookup=key=>records.get(key);
    mountIssueActions({avatar,typeIcon,loginControl,lookup,linkFields:[...new Set(['summary','assignee','status','priority','issuetype','components','sprint','closedSprints','epic',planning.epic,planning.sprint,...planning.points].filter(Boolean))].join(','),
      normalizeLink:x=>normalize(x,planning.sprint,planning.epic),box:q('.fc-operations'),issue:data,r,esc,options,section,btn,statusTone,request,
      reload:()=>load('',true),busy:v=>{saving=v},markDraft:v=>{dirty=v}});
    const icon=path=>'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
    const copy=(kind,title,path)=>'<button data-op="copy" data-quick="'+kind+'" data-issue="'+k+'" data-summary="'+esc(r.task)+'" title="'+title+'" aria-label="'+title+'">'+icon(path)+'</button>';
    q('.fc-bar strong').insertAdjacentHTML('afterend','<div class="fc-head-actions">'+
      copy('key','Скопировать ключ','M8 8h12v13H8z M15 5V3H3v13h2')+
      copy('link','Скопировать ссылку с названием','M10 14l4-4 M8 11l-3 3a4 4 0 0 0 6 6l3-3 M16 13l3-3a4 4 0 0 0-6-6l-3 3')+
      '<a target="_blank" rel="noopener" href="https://jit.o3.ru/browse/'+k+'" title="Открыть в Jira" aria-label="Открыть в Jira">'+icon('M14 4h6v6 M20 4L10 14 M10 5H4v15h15v-6')+'</a><span role="status" class="fc-copy-feedback"></span></div>');
  }
  load(field);
  function wiki(text){return fcrmWiki(text)}
  function preview(value){return fcrmPreview(value,esc)}
  async function pages(path,params,key='values'){
    const result=[];
    while(true){
      const page=await request(path+'?'+new URLSearchParams({...params,startAt:result.length,maxResults:50}));
      const items=page[key];if(!Array.isArray(items))throw Error('Jira не вернула список');
      if(items.length&&result.length&&items[0].id&&items[0].id===result[0].id)throw Error('Повторная страница Jira');
      result.push(...items);
      if(!items.length||page.isLast||result.length>=page.total||(page.isLast==null&&page.total==null&&items.length<50))return result;
    }
  }
  async function sprints(){
    const project=k.split('-')[0];
    const normalizeTeam=name=>String(name||'').toUpperCase().replace(/[^\p{L}\p{N}]/gu,'');
    const known=new Map([['CS',6197],['CRMCORE',7180],['CRMBO',12696]]);
    const names=[...new Set(r.componentNames.filter(x=>normalizeTeam(x)))];
    async function resolve(name){
      const team=normalizeTeam(name);
      if(known.has(team))return {id:known.get(team),name};
      const boards=await pages(agile+'board',{type:'scrum',name});
      const exact=boards.filter(b=>normalizeTeam(b.name)===team&&!b.closed&&!b.archived&&/^\d+$/.test(b.id));
      const local=exact.filter(b=>b.location?.projectKey===project);
      return (local.length?local:exact).map(b=>({id:Number(b.id),name:b.name}));
    }
    const items=new Map();
    const backlog=['backlog','Вернуть в бэклог','backlog'];
    if(project!=='FCRM'&&!names.length){
      fail('Выберите компонент задачи, чтобы определить доску спринтов.');
      return [backlog];
    }
    const boards=new Map();
    if(project==='FCRM')boards.set(Number(CONFIG.rapidViewId),'FCRM');
    else{
      const resolved=await Promise.allSettled(names.map(resolve));
      for(const result of resolved)if(result.status==='fulfilled'){
        for(const b of [result.value].flat())boards.set(b.id,b.name);
      }
      if(!boards.size){
        fail(resolved.some(x=>x.status==='rejected')?'Не удалось получить доску Jira. Обновите список.':'Не найдена Scrum-доска для компонента '+names.join(', ')+'.');
        return [backlog];
      }
    }
    const activeBoard=[data.fields.sprint,data.fields[planning.sprint]].flat().map(strategicDashboard.parseSprint)
      .find(x=>x?.state==='active'&&boards.has(Number(x.originBoardId||x.rapidViewId)));
    if(activeBoard&&boards.size>1){
      const id=Number(activeBoard.originBoardId||activeBoard.rapidViewId);
      const name=boards.get(id);boards.clear();boards.set(id,name);
    }
    const batches=await Promise.allSettled([...boards].map(async ([id,name])=>{
      const list=await pages(agile+'board/'+id+'/sprint',{state:'active,future'});
      for(const x of list){
        const origin=x.originBoardId??x.rapidViewId;
        if(origin!=null?Number(origin)!==id:project!=='FCRM')continue;
        if(!/^\d+$/.test(x.id)||!x.name||!/^(active|future)$/i.test(x.state))continue;
        items.set(String(x.id),{state:x.state.toLowerCase(),name:x.name,board:name,id});
      }
    }));
    if(batches.some(x=>x.status==='rejected'))fail('Не удалось загрузить спринты с доски Jira. Обновите список.');
    else if(!items.size)fail('На доске '+[...boards.values()].join(', ')+' нет доступных активных или будущих спринтов.');
    return [backlog,...[...items].sort((a,b)=>a[1].state.localeCompare(b[1].state)||a[1].name.localeCompare(b[1].name,'ru',{numeric:true}))
      .map(([id,x])=>[id,(boards.size>1?x.board+' #'+x.id+' · ':'')+x.name,x.state])];
  }
  function choiceList(id,items,current,render,apply){
    main().innerHTML='<div class="fc-'+id+'-list" role="radiogroup" aria-label="'+esc(labels[id])+'">'+
      items.map(item=>'<label title="'+esc(item[1])+'"><input type="radio" name="'+id+'" data-choice value="'+esc(item[0])+'"'+
        (item[0]===current?' checked':'')+'>'+render(item)+'</label>').join('')+'</div>';
    footer();
    const save=q('[data-op=save]'),selected=()=>q('[data-choice]:checked')?.value;
    save.disabled=true;
    main().onchange=()=>{dirty=selected()!==current;save.disabled=!dirty};
    write=()=>{
      const v=selected();
      if(v===current||!items.some(([key])=>key===v))throw Error('Выберите другое значение');
      return apply(v);
    };
  }
  function picker(items,id,callback){
    const pairs=[['','Выберите значение'],...items];
    main().innerHTML='<select data-choice '+(id==='type'?'data-issue-type ':'')+'aria-label="'+esc(labels[id])+'">'+options(pairs,'')+'</select>';
    write=()=>{
      const v=q('[data-choice]').value;
      if(!v||!items.some(([key])=>key===v))throw Error('Выберите значение');
      return callback(v);
    };
  }
  async function form(id,token){
    const f=data.fields,key=ids[id],value=f[key],stale=()=>token!==revision;
    const put=v=>request(issue,'PUT',{fields:{[key]:v}});
    const input=()=>q('[data-value-input]').value;
    if(id==='theme')return themes(token);
    if(!key)throw Error('В Jira не найдено поле');
    if(id==='labels'){
      main().innerHTML='<div data-attr="labels"><div class="fc-value"></div></div>';
      labelControls();q('[data-add-label]').click();
      q('.fc-foot').innerHTML=btn('close','Готово');return;
    }
    if(id==='type'){
      const meta=await request(issue+'/editmeta');if(stale())return;
      const types=meta.fields?.issuetype?.allowedValues?.filter(x=>x.id&&x.name&&x.name!==r.type);
      if(!types?.length)throw Error('Нет других доступных типов. Для смены процесса откройте задачу в Jira.');
      picker(types.map(x=>[String(x.id),x.name]),id,v=>put({id:v}));
    }else if(id==='status'){
      const {transitions}=await request(issue+'/transitions?expand=transitions.fields');
      if(stale())return;
      if(!transitions?.length)throw Error('Нет доступных переходов');
      main().innerHTML='<div data-attr="status" class="fc-transitions"><span>Перевести в →</span>'+transitionOptions(transitions,true)+'</div>';
      return;
    }else if(id==='sprint'){
      if(epicType(r.type))throw Error('Эпик нельзя перенести в спринт');
      const list=await sprints();if(stale())return;
      const current=r.sprintState==='backlog'?'backlog':r.sprintId;
      return choiceList(id,list,current,([,name,state])=>sprintCell({sprint:name,sprintState:state}),
        v=>request(agile+(v==='backlog'?'backlog':'sprint/'+encodeURIComponent(v))+'/issue','POST',{issues:[k]}));
    }else if(id==='priority'){
      const list=await jiraPriorityService.options(k);if(stale())return;
      if(!list.length)throw Error('Нет доступных приоритетов');
      const current=list.findIndex(x=>x.value.id&&value?.id!=null?x.value.id===String(value.id):x.label===r.priority);
      return choiceList(id,list.map((x,i)=>[String(i),x.label]),String(current),
        ([,name])=>jiraPriorityService.icon(name)+esc(name),
        v=>jiraPriorityService.save(k,list[v].value));
    }else if(id==='component'){
      const meta=await request(issue+'/editmeta');if(stale())return;
      const list=meta.fields?.components?.allowedValues;
      if(!Array.isArray(list))throw Error('Jira не разрешила выбрать компоненты');
      const components=new Map([...list,...(value||[])].filter(c=>c.id!=null).map(c=>[String(c.id),c.name]));
      if(value?.some(c=>!c.id))throw Error('Jira не вернула идентификаторы текущих компонентов');
      main().innerHTML='<input type="search" placeholder="Поиск компонента">'+[...components].map(([key,title])=>'<label><input type="checkbox" data-component value="'+esc(key)+'" '+(value?.some(c=>String(c.id)===key)?'checked':'')+'> '+esc(title)+'</label>').join('');
      q('input').oninput=e=>all('[data-component]').forEach(x=>x.parentElement.hidden=!x.parentElement.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
      write=()=>put(all('[data-component]:checked').map(x=>({id:x.value})));
    }else if(id==='epic'){
      const project=k.split('-')[0],scope=['OB','OBFRONT'].includes(project)?'OBPROJECT':project;
      const available=new Map(),catalog=planning.epicCatalog??=new Map();
      function include(t){
        if(t.key!==k&&t.key.startsWith(scope+'-')&&epicType(t.type))available.set(t.key,t);
      }
      for(const t of [...epics.values(),...rows,...(catalog.get(scope)||[])])include(t);
      const current=epics.get(r.epic)||available.get(r.epic);
      main().innerHTML='<p class="fc-current-epic">'+esc(r.epic?'Сейчас · '+r.epic+(current?' · '+current.task:''):'Эпик не назначен')+epicBadge(current)+'</p>'+
        '<input type="search" placeholder="Ключ или название эпика" aria-label="Поиск эпика"><p role="status"></p><div class="fc-results"></div>'+
        (r.epic?'<label><input type="radio" name="choice" data-choice value=""> Снять назначение</label>':'');
      footer();
      const save=q('[data-op=save]'),search=q('input[type=search]');
      save.disabled=true;
      let loading=false,warning='';
      function draw(){
        const checked=q('[data-choice]:checked')?.value;
        const text=search.value.trim().toLowerCase().replace(/^.*\/browse\//,'').split(/[?#]/)[0];
        const shown=[...available.values()].filter(t=>t.key!==r.epic&&[t.key,t.task,t.epicName].join(' ').toLowerCase().includes(text));
        shown.sort((a,b)=>Number(b.key.toLowerCase()===text)-Number(a.key.toLowerCase()===text)||Number(b.category!=='done')-Number(a.category!=='done'));
        q('[role=status]').textContent=(shown.length?'Эпики '+scope+' · '+shown.length:loading?'Загружаем эпики…':'Нет совпадений')+warning;
        q('.fc-results').innerHTML=shown.slice(0,100).map(t=>'<label><input type="radio" name="choice" data-choice value="'+esc(t.key)+'" '+(t.key===checked?'checked':'')+'><span>'+esc(t.key+' · '+t.task)+epicBadge(t)+'</span></label>').join('')+(shown.length>100?'<p>Показаны первые 100. Уточните поиск.</p>':'');
        save.disabled=!q('[data-choice]:checked');
      }
      main().onchange=()=>{save.disabled=!q('[data-choice]:checked')};
      search.oninput=()=>{const old=q('[data-choice]:checked');if(old)old.checked=false;dirty=false;draw()};
      write=()=>{
        const selected=q('[data-choice]:checked')?.value;
        if(selected===undefined||selected&&!available.has(selected))throw Error('Выберите эпик');
        expectedEpic=selected;
        if(selected&&!epics.has(selected))epics.set(selected,available.get(selected));
        return put(selected||null);
      };
      draw();search.focus({preventScroll:true});
      if(!catalog.has(scope)&&!(scope==='FCRM'&&planning.fullProject)){
        loading=true;draw();
        try{
          const data=await pages(api+'search',{jql:'project = '+scope+' AND issuetype = Epic ORDER BY updated DESC',fields:planning.epicFields||issueFields},'issues');
          if(stale())return;
          const items=data.map(x=>normalize(x,planning.sprint,planning.epic));catalog.set(scope,items);
          items.forEach(include);
          const resolved=available.get(r.epic);
          if(resolved&&!current){
            epics.set(resolved.key,resolved);
            q('.fc-current-epic').innerHTML=esc('Сейчас · '+r.epic+' · '+resolved.task)+epicBadge(resolved);
          }
        }catch(e){warning=' · Не удалось получить полный список. '+e.message}
        if(!stale()){loading=false;draw()}
      }
      return;
    }else if(['owner','customer'].includes(id)){
      const assignee=id==='owner',schema=planning.meta.find(x=>x.id===key)?.schema;
      main().innerHTML='<input type="search" placeholder="Имя или логин"><p role="status">Введите минимум два символа</p><div class="fc-results"></div><label><input type="radio" name="choice" data-choice value=""> Снять назначение</label>';
      let seq=0,results=[];
      q('input').oninput=e=>{
        const text=e.target.value.trim(),n=++seq;clearTimeout(searchTimer);
        q('.fc-results').replaceChildren();q('[role=status]').textContent=text.length<2?'Введите минимум два символа':'Ищем…';
        if(text.length<2)return;
        searchTimer=setTimeout(async()=>{
          try{
            const params={username:text,maxResults:30};if(assignee)params.issueKey=k;
            const users=await request(api+'user/'+(assignee?'assignable/':'')+'search?'+new URLSearchParams(params));
            if(stale()||n!==seq)return;
            results=users.filter(x=>x.active!==false&&(x.name||x.accountId));
            q('[role=status]').textContent=results.length?'Выберите вариант':'Ничего не найдено';
            q('.fc-results').innerHTML=results.map((user,i)=>{
              const owner=user.displayName||user.name||user.accountId;
              const images=user.avatarUrls||{};
              const image=avatar({owner,avatar:images['32x32']||images['48x48']||images['24x24']||images['16x16']});
              const login=user.name&&user.name!==owner?'<small>'+esc(user.name)+'</small>':'';
              return '<label><input name="choice" type="radio" data-choice value="'+i+'"><span class="fc-person">'+image+'<span>'+esc(owner)+login+'</span></span></label>';
            }).join('');
          }catch(e){if(!stale()&&n===seq)q('[role=status]').textContent=e.message}
        },250);
      };
      write=()=>{
        const x=q('[data-choice]:checked');if(!x)throw Error('Выберите вариант');
        const user=results[x.value];
        const target=x.value===''?null:user.name?{name:user.name}:{accountId:user.accountId};
        if(assignee)return request(issue+'/assignee','PUT',target||{name:null});
        if(schema?.type==='string'&&target&&!target.name)throw Error('Для этого поля Jira требуется логин');
        return put(!target?null:schema?.type==='array'?[target]:schema?.type==='string'?target.name:target);
      };
    }else if(id==='description'){
      if(value!=null&&typeof value!=='string')throw Error('Это описание можно изменить только в Jira');
      main().innerHTML='<select aria-label="Формат описания"><option>Jira Wiki</option><option>Markdown</option></select><textarea data-value-input rows="10" aria-label="Описание"></textarea><p>Предпросмотр · сохранение в Jira Wiki</p><div class="fc-description"></div>';
      q('textarea').value=value||'';
      fcrmFormatting(q('textarea'),q('select'));
      const text=()=>q('select').selectedIndex?wiki(input()):input();
      const render=()=>q('.fc-description').innerHTML=preview(text());
      q('textarea').oninput=render;q('select').onchange=()=>{dirty=true;render()};render();
      write=async()=>{
        const latest=await read(k,'description');
        if((latest.fields.description||'')!==(value||''))throw Error('Описание изменено в Jira. Скопируйте ваш текст перед обновлением.');
        return put(text()||null);
      };
    }else{
      main().innerHTML='<input data-value-input aria-label="'+esc(labels[id])+'" value="'+esc(value??'')+'">';
      write=()=>{
        const text=input().trim();
        if(id==='task'&&!text)throw Error('Введите название');
        if(id==='points'){
          const n=Number(text.replace(',','.'));if(!Number.isFinite(n)||n<0)throw Error('Введите неотрицательное число');
          return put(text?n:null);
        }
        return put(text);
      };
    }
    footer();
  }
  async function themes(token,message=''){
    const project=/^(задача проекта|project task)$/i,reverse=/^(в проекте|in project)$/i;
    const relations=f=>(f.issuelinks||[]).filter(l=>project.test(l.inwardIssue?l.type?.inward:l.type?.outward))
      .map(l=>({key:(l.inwardIssue||l.outwardIssue)?.key,id:String(l.id||'')}));
    const milestone=t=>/(?:^|[\s\[])веха\s*(?=[:—–\]-]|$)/i.test(t.task);
    const active=t=>t.thematic&&epicType(t.type)&&!milestone(t)&&t.category!=='done'&&!/cancel|отмен|отклон|rejected/i.test(t.status);
    const components=new Set(r.componentNames);
    const graph=new Map([...epics,...rows.map(x=>[x.key,x]),[k,r]]);
    const index=new Map();
    for(const t of [...(planning.themeCatalog||[]),...graph.values()]){
      if(t.thematic&&/^FCRM-\d+$/.test(t.key))index.set(t.key,t);
    }
    for(const [id,t] of index)graph.set(id,t);
    const direct=r.themeRefs.filter(l=>index.has(l.key));
    const multiple=direct.length>1;
    let replacing=multiple?null:direct[0],adding=!direct.length;
    const children=new Map(),roots=[];
    for(const t of index.values()){
      const p=[...t.parents].find(id=>index.has(id)&&id!==t.key);
      if(!p)roots.push(t);
      else{if(!children.has(p))children.set(p,[]);children.get(p).push(t)}
    }
    function reaches(t,key){
      const seen=new Set(),queue=[t];
      for(const x of queue){
        if(!x||seen.has(x.key))continue;
        if(x.key===key)return true;
        seen.add(x.key);
        for(const p of x.parents)queue.push(graph.get(p));
      }
      return false;
    }
    const current=direct.map(l=>'<div class="fc-association"><span>'+esc(l.key+' · '+index.get(l.key).task)+'</span>'+
      (multiple&&/^\d+$/.test(l.id)?btn('replace','Заменить','data-id="'+l.id+'"')+btn('unlink','Удалить','data-id="'+l.id+'"'):'')+'</div>');
    if(!direct.length)for(const p of r.parents){
      const parent=graph.get(p);
      for(const id of parent?.thematic?[p]:parent?.themeKeys||[]){
        current.push('<p>'+esc((p===r.epic?'От эпика':'Через задачу')+' · '+(p===id?'':p+' → ')+id+' · '+(graph.get(id)?.task||''))+'</p>');
      }
    }
    if(r.thematic)current.unshift('<p>Тематика · '+esc(k)+'</p>');
    main().innerHTML=section(multiple?'Текущие тематики':'Текущая тематика',current.join('')||'Нет тематик')+
      (direct.length?btn('add','+ Добавить ещё','class="fc-theme-add"'):'')+
      '<p class="fc-selection" role="status"></p>'+
      '<input type="search" placeholder="Ключ или название тематики" aria-label="Поиск тематики">'+
      (components.size?'<label><input type="checkbox" data-scope-theme checked> Только мои компоненты · '+esc([...components].join(', '))+'</label>':'')+
      '<div class="fc-branches"></div><p class="fc-catalog"></p>';
    const hint=q('.fc-selection');
    function explain(){
      hint.textContent=replacing?'Выберите замену для '+replacing.key+'. Изменение сохранится сразу.':
        adding?(direct.length?'Выберите ещё одну тематику. Прежние связи сохранятся.':'Выберите тематику. Изменение сохранится сразу.'):'Укажите, какую тематику заменить, или добавьте ещё одну.';
      all('[data-op=replace]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.id===replacing?.id)));
      const add=q('[data-op=add]');
      if(add)add.textContent=adding?'Отменить добавление':'+ Добавить ещё';
    }
    explain();
    if(message)fail(message);
    function draw(){
      const text=q('input[type=search]').value.trim().toLowerCase(),seen=new Set();
      function branch(t){
        if(seen.has(t.key))return '';
        seen.add(t.key);
        const inner=(children.get(t.key)||[]).map(branch).join('');
        const match=(!q('[data-scope-theme]')?.checked||t.componentNames.some(c=>components.has(c)))&&(t.key+' '+t.task).toLowerCase().includes(text);
        if(!inner&&!match)return '';
        const allowed=match&&active(t)&&!direct.some(l=>l.key===t.key)&&!reaches(t,k);
        const ready=adding||replacing;
        const choice=btn('link',inner?'Выбрать эту тематику':t.key+' · '+t.task,'data-id="'+t.key+'" '+(allowed&&ready?'':'disabled'));
        return inner?'<details open><summary>'+esc(t.key+' · '+t.task)+'</summary>'+(allowed?choice:'')+'<div class="fc-nested">'+inner+'</div></details>':choice;
      }
      q('.fc-branches').innerHTML=[...roots,...index.values()].map(branch).join('')||'<p>Нет подходящих тематик</p>';
    }
    q('input[type=search]').oninput=draw;
    if(q('[data-scope-theme]'))q('[data-scope-theme]').onchange=draw;
    q('.fc-foot').innerHTML=btn('back',inline?'Закрыть':'Назад');
    draw();
    main().onclick=e=>{
      const b=e.target.closest('button[data-op]');
      if(!b||saving)return;
      const {op,id}=b.dataset;
      if(op==='add'||op==='replace'){
        adding=op==='add'&&!adding;
        replacing=adding?null:op==='replace'?direct.find(l=>l.id===id):multiple?null:direct[0];
        explain();draw();q('input[type=search]').focus();return;
      }
      if(op==='unlink')return change(null,direct.find(l=>l.id===id));
      if(op==='link'&&(adding||replacing))return change(id,replacing);
    };
    const catalog=q('.fc-catalog');
    if(!planning.fullProject&&!planning.themeCatalog){
      catalog.textContent='Догружаем тематики вне выборки…';
      const fields=['summary','issuetype','labels','status','components','issuelinks',planning.epic].join(',');
      pages(api+'search',{jql:'project = FCRM AND labels = fcrm_umb_epic ORDER BY key ASC',fields},'issues').then(list=>{
        planning.themeCatalog=list.map(x=>normalize(x,planning.sprint,planning.epic)).filter(t=>t.thematic);
        if(revision!==token||saving||!catalog.isConnected)return;
        if(planning.themeCatalog.every(t=>index.has(t.key))){catalog.textContent='';return}
        const text=q('input[type=search]').value,scope=q('[data-scope-theme]')?.checked;
        const focused=document.activeElement===q('input[type=search]'),scroll=main().scrollTop;
        const mode=adding?'add':replacing?.id;
        themes(token).then(()=>{
          if(revision!==token)return;
          if(mode==='add'&&q('[data-op=add]')&&direct.length)q('[data-op=add]').click();
          else if(mode&&/^\d+$/.test(mode))q('[data-op=replace][data-id="'+mode+'"]')?.click();
          const search=q('input[type=search]');
          if(q('[data-scope-theme]')&&scope!==undefined)q('[data-scope-theme]').checked=scope;
          search.value=text;search.oninput();if(focused)search.focus({preventScroll:true});main().scrollTop=scroll;
        });
      }).catch(()=>{catalog.textContent='Показаны загруженные тематики. Обновите для повторной попытки.'});
    }
    async function change(next,old){
      if(saving||(!next&&!old))return;
      saving=true;main().inert=true;q('.fc-foot').inert=true;fail('');
      hint.textContent=next?'Сохраняем тематику…':'Удаляем связь…';
      const same=(links,l)=>links.some(x=>x.key===l.key&&x.id===l.id);
      const oldPresent=x=>same(relations(x.fields),old);
      const nextPresent=x=>relations(x.fields).some(l=>l.key===next);
      const themeFields='labels,issuetype,summary,status,issuelinks,'+planning.epic;
      // Verify writes by reading Jira. Never repeat a POST or DELETE on lost responses.
      async function writeAndCheck(path,method,body,check,fields){
        let error;
        try{await request(path,method,body)}catch(e){error=e}
        for(const delay of [0,250,650]){
          if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
          abort.signal.throwIfAborted();
          try{
            const snapshot=await read(k,fields);
            if(Array.isArray(snapshot.fields.issuelinks)&&check(snapshot))return snapshot;
          }catch(e){error??=e}
        }
        const note=method==='POST'?'Новая связь не подтверждена.':'Удаление связи не подтверждено.';
        throw Error(note+' '+(error?.message||'Обновите карточку перед повтором.'));
      }
      let added=false,removed=false,confirmed;
      try{
        const [source,target,previous]=await Promise.all([read(k,'issuelinks'),next&&read(next,themeFields),old&&read(old.key,themeFields)]);
        const links=relations(source.fields);
        if(!Array.isArray(source.fields.issuelinks)||links.length!==r.themeRefs.length||r.themeRefs.some(l=>!same(links,l)))
          throw Error('Связи изменились. Обновите задачу перед правкой.');
        if(old){
          const prev=normalize(previous,planning.sprint,planning.epic);
          if(!prev.thematic||!epicType(prev.type)||!/^\d+$/.test(old.id)||!oldPresent(source))throw Error('Нельзя подтвердить прежнюю связь. Обновите задачу.');
        }
        if(next){
          const t=normalize(target,planning.sprint,planning.epic);
          if(!active(t)||reaches(t,k)||nextPresent(source))throw Error('Тематика недоступна или уже связана с задачей');
          if(!planning.themeLinkType){
            const types=(await request(api+'issueLinkType')).issueLinkTypes.filter(t=>
              project.test(t.inward)&&reverse.test(t.outward)||project.test(t.outward)&&reverse.test(t.inward));
            if(types.length!==1)throw Error('Не удалось определить тип связи «Задача проекта»');
            planning.themeLinkType=types[0];
          }
          const type=planning.themeLinkType,inward=project.test(type.inward);
          confirmed=await writeAndCheck(api+'issueLink','POST',
            {type:{name:type.name},inwardIssue:{key:inward?next:k},outwardIssue:{key:inward?k:next}},
            nextPresent,old?'issuelinks':undefined);
          added=true;
          if(!rows.some(x=>x.key===next)&&!epics.has(next))epics.set(next,index.get(next)||t);
          if(old&&!oldPresent(confirmed))throw Error('Состав связей изменился во время замены.');
        }else{
          const other=direct.find(l=>l.key!==old.key&&same(links,l));
          if(!other)throw Error('Нельзя удалить последнюю тематику');
          const alt=normalize(await read(other.key,themeFields),planning.sprint,planning.epic);
          if(!alt.thematic||!epicType(alt.type))throw Error('Нельзя удалить последнюю тематику');
        }
        if(old){
          confirmed=await writeAndCheck(api+'issueLink/'+old.id,'DELETE',undefined,
            x=>!oldPresent(x)&&(!next||nextPresent(x)));
          removed=true;
        }
        const fresh=confirmed;
        if(!Array.isArray(fresh.fields.issuelinks)||(old&&oldPresent(fresh))||(next&&!nextPresent(fresh)))
          throw Error('Jira пока не подтвердила изменение. Обновите задачу.');
        setData(fresh);updateIssue(fresh);mark();dlg.dataset.changed='true';
        if(inline){dlg.close();notice(next?'Тематика сохранена':'Связь удалена')}else view();
      }catch(e){
        const msg=added&&old&&!removed?'Замена не завершена. Проверьте обе связи. '+e.message:e.message;
        try{
          const fresh=await read();setData(fresh);updateIssue(fresh);mark();dlg.dataset.changed='true';
          await themes(++revision,msg);
        }catch{
          main().innerHTML='';fail('Проверьте текущее состояние через «Обновить». '+msg);
        }
      }finally{saving=false;main().inert=false;q('.fc-foot').inert=false}
    }
  }
  return dlg;
}
