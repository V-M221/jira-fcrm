// The same field forms serve the table and the issue drawer.
function openFcrmEditor({host,k,field,anchor,planning,issueFields,names,esc,options,normalize,sprintCell,statusTone,updateIssue,notice,epics,rows,resolveThemes}){
  const dlg=document.createElement('dialog'),inline=!!field,side=!inline||field==='theme';
  const labels={...names,task:'Название',description:'Описание'};
  const api='/rest/api/2/',agile='/rest/agile/1.0/',issue=api+'issue/'+k;
  const ids={type:'issuetype',author:'reporter',created:'created',task:'summary',description:'description',owner:'assignee',customer:planning.customer,lead:planning.lead,component:'components',epic:planning.epic,labels:'labels',points:planning.points[0],priority:'priority',status:'status',sprint:planning.sprint,theme:'issuelinks'};
  let checkLink,idForSave,data,r,dirty=false,saving=false,revision=0,searchTimer,write,afterDiscard;
  const abort=new AbortController(),q=s=>dlg.querySelector(s),all=s=>[...dlg.querySelectorAll(s)];
  const btn=(action,text,attr='')=>'<button data-op="'+action+'" '+attr+'>'+esc(text)+'</button>';
  const main=()=>q('.fc-list'),fail=msg=>{q('[role=alert]').textContent=msg};
  const guard=e=>{if(dirty||saving){e.preventDefault();e.returnValue=''}};
  const mark=()=>host.querySelectorAll('[data-details="'+k+'"]').forEach(x=>x.closest('tr')?.classList.add('fc-current'));
  dlg.className='fc-editor '+(side?'fc-panel fc-details':'fc-inline');
  dlg.setAttribute('aria-label',(inline?labels[field]:'Детали задачи')+' · '+k);
  dlg.innerHTML=(side?'<div class="fc-resizer" role="separator" aria-label="Ширина карточки" aria-orientation="vertical" tabindex="0"></div>':'')+
    '<div class="fc-bar"><strong></strong>'+btn('refresh','Обновить','title="Обновить карточку"')+btn('close','×','aria-label="Закрыть"')+'</div>'+
    '<div class="fc-list"></div><div role="alert"></div><div class="fc-foot"></div><div class="fc-discard" hidden>Есть несохранённые изменения.'+btn('stay','Продолжить правку')+btn('discard','Отбросить')+'</div>';
  host.append(dlg);mark();
  function width(n){
    const value=Math.min(innerWidth,Math.max(360,n||520));
    dlg.style.width=value+'px';q('.fc-resizer').setAttribute('aria-valuenow',value);
  }
  if(side){
    q('[data-op=refresh]').autofocus=true;
    let saved;try{saved=+localStorage.getItem('fcrm.drawerWidth')}catch{}
    width(saved);
    const grip=q('.fc-resizer'),persist=()=>{try{localStorage.setItem('fcrm.drawerWidth',dlg.offsetWidth)}catch{}};
    grip.onpointerdown=e=>{grip.setPointerCapture(e.pointerId);grip.onpointermove=x=>width(innerWidth-x.clientX)};
    grip.onlostpointercapture=()=>{grip.onpointermove=null;persist()};
    grip.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();width(dlg.offsetWidth+(e.key==='ArrowLeft'?24:-24));persist()}};
  }
  dlg.showModal();
  if(!side&&anchor){
    const box=anchor.getBoundingClientRect();
    dlg.style.left=Math.max(8,Math.min(box.left,innerWidth-dlg.offsetWidth-8))+'px';
    if(box.bottom+360<innerHeight)dlg.style.top=box.bottom+4+'px';
    else dlg.style.bottom=Math.max(8,Math.min(innerHeight-box.top+4,innerHeight/2))+'px';
  }
  if(side&&!matchMedia('(prefers-reduced-motion: reduce)').matches)dlg.animate([{translate:'100% 0'},{translate:'0 0'}],{duration:180});
  window.addEventListener('beforeunload',guard);
  dlg.onclose=()=>{
    revision++;clearTimeout(searchTimer);abort.abort();window.removeEventListener('beforeunload',guard);
    host.querySelectorAll('.fc-current').forEach(x=>x.classList.remove('fc-current'));dlg.remove();
  };
  function leave(next){
    if(saving)return;
    if(!dirty)return next();
    afterDiscard=next;q('.fc-discard').hidden=false;main().inert=true;q('.fc-foot').inert=true;q('[data-op=stay]').focus();
  }
  function resume(){q('.fc-discard').hidden=true;main().inert=false;q('.fc-foot').inert=false}
  const back=()=>inline?dlg.close():view();
  dlg.oncancel=e=>{e.preventDefault();if(!q('.fc-discard').hidden)resume();else leave(()=>dlg.close())};
  dlg.oninput=dlg.onchange=e=>{
    e.stopPropagation();
    if(e.target.matches('[data-value-input], [data-choice], [data-component]'))dirty=true;
  };
  dlg.onclick=e=>{
    e.stopPropagation();
    const b=e.target.closest('button[data-op]');if(!b||saving)return;
    const a=b.dataset.op,id=b.dataset.id;
    if(a==='stay')return resume();
    if(a==='discard'){resume();dirty=false;return afterDiscard()}
    if(a==='close')return leave(()=>dlg.close());
    if(a==='back')return leave(back);
    if(a==='refresh')return leave(()=>load(field,true));
    if(a==='field')return load(id);
    if(a==='reload')return load('',true,id);
    if(a==='linked')return leave(()=>{dlg.addEventListener('close',()=>openFcrmEditor({host,k:id,field:'',planning,issueFields,names,esc,options,normalize,sprintCell,statusTone,updateIssue,notice,epics,rows,resolveThemes}),{once:true});dlg.close()});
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
    data=x;r=normalize(x,planning.sprint,planning.epic);
    const graph=new Map([...epics,...rows.map(t=>[t.key,t]),[k,r]]);
    resolveThemes(graph,[r]);
  }
  function header(text){
    q('.fc-bar strong').textContent=text+' · '+k;fail('');main().scrollTop=0;
    q('.fc-foot').innerHTML='';dirty=false;write=null;
  }
  function footer(){q('.fc-foot').innerHTML=btn('back','Отмена')+btn('save','Сохранить','class="fc-primary"')}
  async function load(id='',sync=false,part=''){
    idForSave=id;checkLink=null;
    const token=++revision;clearTimeout(searchTimer);main().onclick=null;
    header(id?labels[id]:'Задача');main().innerHTML='<div class="fc-skeleton" aria-label="Загрузка"></div>';
    try{
      const keys=part==='sprint'?[planning.sprint,'sprint','closedSprints']:part==='theme'?['issuelinks','labels',planning.epic]:[ids[part]];
      const x=await read(k,part?keys.join(','):undefined);
      if(id==='points'&&planning.points.length>1){
        const matched=planning.points.filter(key=>x.fields[key]!=null);
        if(matched.length!==1)throw Error('Не удалось однозначно определить поле оценки для записи');
        ids.points=matched[0];
      }
      if(token!==revision)return;
      if(part){
        const merged={...data.fields};
        for(const key of keys)merged[key]=x.fields[key]??null;
        x.fields=merged;
      }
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
      await write();accepted=true;dirty=false;
      const x=await read();
      if(idForSave==='theme'&&checkLink&&!checkLink(x.fields))throw Error('Обновите связи через несколько секунд.');
      setData(x);updateIssue(x);mark();
      if(inline){dlg.close();notice(k+' обновлена')}else view();
    }catch(e){
      if(accepted){write=null;main().innerHTML='';q('.fc-foot').innerHTML=btn('refresh','Обновить');fail('Jira приняла изменение. Не удалось перечитать задачу. '+e.message)}
      else fail(e.message);
    }finally{saving=false;main().inert=false;q('.fc-foot').inert=false;save.textContent=caption}
  }
  const epicType=t=>/^(эпик|epic)$/i.test(t);
  const section=(title,body)=>'<details open><summary>'+esc(title)+'</summary>'+body+'</details>';
  function view(){
    revision++;clearTimeout(searchTimer);main().onclick=null;header('Задача');
    const editable=id=>!['type','author','created'].includes(id)&&ids[id]&&!(epicType(r.type)&&['epic','sprint'].includes(id));
    const attrs=['status','type','priority','points','owner','sprint','component','epic','customer',...(planning.lead!==planning.customer?['lead']:[]),'author','labels','created'];
    if(k.startsWith('FCRM-'))attrs.push('theme');
    const controls=id=>'data-id="'+id+'" title="'+esc(labels[id])+'"';
    const refresh=id=>btn('reload','↻','data-id="'+id+'" title="Обновить · '+esc(labels[id])+'" aria-label="Обновить · '+esc(labels[id])+'"');
    main().innerHTML='<div class="fc-title">'+btn('field',r.task,controls('task'))+refresh('task')+'</div>'+
      section('Атрибуты',attrs.map(id=>{
        let text=id==='sprint'?sprintCell(r):esc(r[id]??'');
      if(text&&id==='status')text='<em class="'+statusTone(r)+'">'+text+'</em>';
      if(text&&id==='priority')text=jiraPriorityService.icon(r.priority)+text;
        return '<div class="fc-attr"><span>'+esc(labels[id])+'</span>'+(editable(id)?'<button data-op="field" '+controls(id)+'>'+(text||'Выбрать')+'</button>':'<span>'+(text||'—')+'</span>')+(ids[id]?refresh(id):'')+'</div>';
      }).join(''))+
      section('Описание','<div class="fc-description">'+preview(data.fields.description)+'</div>'+btn('field','Изменить описание',controls('description'))+refresh('description'))+
      section('Связи · '+r.links.length,r.links.map(l=>btn('linked',l.direction+' · '+l.key+' · '+l.task+' · '+l.status,'class="fc-link-row" data-state="'+statusTone(l)+'" data-id="'+esc(l.key)+'"')).join('')||'Нет связей');
    q('.fc-foot').innerHTML='<a target="_blank" rel="noopener" href="https://jit.o3.ru/browse/'+k+'">Открыть '+k+' в Jira ↗</a>';
  }
  load(field);
  function wiki(text){
    return text.replace(/^([#]{1,6})\s+(.+)$/gm,(_,s,t)=>'h'+s.length+'. '+t)
      .replace(/^\s*[-+]\s+/gm,'* ').replace(/^\d+\.\s+/gm,'# ').replace(/^> /gm,'bq. ')
      .replace(/\*\*(.+?)\*\*/g,'*$1*').replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,'[$1|$2]')
      .replace(/\x60\x60\x60[^\n]*\n([\s\S]*?)\x60\x60\x60/g,'{code}\n$1{code}').replace(/\x60([^\n\x60]+)\x60/g,'{{$1}}');
  }
  function preview(value){
    if(!value)return 'Нет описания';
    if(typeof value!=='string')return 'Формат описания доступен в Jira';
    const inline=s=>esc(s).replace(/\*([^*\n]+)\*/g,'<b>$1</b>').replace(/_([^_\n]+)_/g,'<i>$1</i>').replace(/\{\{(.+?)\}\}/g,'<code>$1</code>')
      .replace(/\[([^\]|]+)\|(https?:\/\/[^\]\s<>]+)\]/g,'<a href="$2" target="_blank" rel="noopener">$1</a>');
    return value.split(/\{(?:code|noformat)(?::[^}]*)?\}/i).map((chunk,i)=>i%2?'<pre>'+esc(chunk)+'</pre>':chunk.split('\n').map(line=>{
      if(/^h[1-6]\. /.test(line))return '<strong>'+inline(line.slice(4))+'</strong>';
      if(/^bq\. /.test(line))return '<blockquote>'+inline(line.slice(4))+'</blockquote>';
      return inline(line.replace(/^[*#] /,'• '));
    }).join('<br>')).join('');
  }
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
    const boards=project==='FCRM'?[{id:CONFIG.rapidViewId,name:'FCRM'}]:await pages(agile+'board',{projectKeyOrId:project,type:'scrum'});
    const found=new Map();
    let inaccessible=0;
    for(const board of boards){
      let items;
      try{items=await pages(agile+'board/'+encodeURIComponent(board.id)+'/sprint',{state:'active,future'})}
      catch(e){if(abort.signal.aborted)throw e;inaccessible++;continue}
      for(const x of items)if(/^(active|future)$/i.test(x.state)&&(!x.originBoardId||String(x.originBoardId)===String(board.id)))
        found.set(String(x.id),(x.state.toLowerCase()==='active'?'Активный':'Будущий')+' · '+x.name+' · '+board.name);
    }
    if(inaccessible)fail('Нет доступа к части досок. Получены спринты только доступных досок.');
    return [['backlog','Вернуть в бэклог'],...found];
  }
  function picker(items,id,callback){
    const pairs=[['','Выберите значение'],...items];
    main().innerHTML='<select data-choice aria-label="'+esc(labels[id])+'" '+(id==='priority'?'data-priority-select':'')+'>'+options(pairs,'')+'</select>';
    if(id==='status')for(const option of all('option'))if(option.value)option.dataset.tone=statusTone({status:option.textContent.split(' → ').pop()});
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
    if(id==='status'){
      const {transitions}=await request(issue+'/transitions?expand=transitions.fields');
      if(stale())return;
      if(!transitions?.length)throw Error('Нет доступных переходов');
      picker(transitions.map(x=>[String(x.id),x.name+(x.to?.name&&x.name!==x.to.name?' → '+x.to.name:'')]),id,v=>request(issue+'/transitions','POST',{transition:{id:v}}));
    }else if(id==='sprint'){
      if(epicType(r.type))throw Error('Эпик нельзя перенести в спринт');
      const list=await sprints();if(stale())return;
      picker(list,id,v=>request(agile+(v==='backlog'?'backlog':'sprint/'+encodeURIComponent(v))+'/issue','POST',{issues:[k]}));
    }else if(id==='priority'){
      const list=await jiraPriorityService.options(k);if(stale())return;
      picker(list.map((x,i)=>[String(i),x.label]),id,v=>jiraPriorityService.save(k,list[v].value));
    }else if(id==='component'){
      const meta=await request(issue+'/editmeta');if(stale())return;
      const list=meta.fields?.components?.allowedValues;
      if(!Array.isArray(list))throw Error('Jira не разрешила выбрать компоненты');
      const components=new Map([...list,...(value||[])].filter(c=>c.id!=null).map(c=>[String(c.id),c.name]));
      if(value?.some(c=>!c.id))throw Error('Jira не вернула идентификаторы текущих компонентов');
      main().innerHTML='<input type="search" placeholder="Поиск компонента">'+[...components].map(([key,title])=>'<label><input type="checkbox" data-component value="'+esc(key)+'" '+(value?.some(c=>String(c.id)===key)?'checked':'')+'> '+esc(title)+'</label>').join('');
      q('input').oninput=e=>all('[data-component]').forEach(x=>x.parentElement.hidden=!x.parentElement.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
      write=()=>put(all('[data-component]:checked').map(x=>({id:x.value})));
    }else if(['owner','customer','lead','epic'].includes(id)){
      const epic=id==='epic',assignee=id==='owner',schema=planning.meta.find(x=>x.id===key)?.schema;
      main().innerHTML='<input type="search" placeholder="'+(epic?'Ключ или название эпика':'Имя или логин')+'"><p role="status">Введите минимум два символа</p><div class="fc-results"></div><label><input type="radio" name="choice" data-choice value=""> Снять назначение</label>';
      let seq=0,results=[];
      q('input').oninput=e=>{
        const text=e.target.value.trim(),n=++seq;clearTimeout(searchTimer);
        q('.fc-results').replaceChildren();q('[role=status]').textContent=text.length<2?'Введите минимум два символа':'Ищем…';
        if(text.length<2)return;
        searchTimer=setTimeout(async()=>{
          try{
            let items;
            if(epic){
              const jql='project = '+k.split('-')[0]+' AND issuetype = Epic AND '+(/^[A-Z][A-Z0-9_]*-\d+$/i.test(text)?'key = '+text.toUpperCase():'summary ~ '+JSON.stringify(text+'*'));
              const result=await request(api+'search?'+new URLSearchParams({jql,fields:'summary',maxResults:40}));
              items=result.issues.filter(x=>x.key!==k).map(x=>[x.key,x.key+' · '+x.fields.summary]);
            }else{
              const params={username:text,maxResults:30};if(assignee)params.issueKey=k;
              const users=await request(api+'user/'+(assignee?'assignable/':'')+'search?'+new URLSearchParams(params));
              items=users.filter(x=>x.active!==false&&(x.name||x.accountId)).map(x=>[x.name?{name:x.name}:{accountId:x.accountId},x.displayName+(x.name?' · '+x.name:'')]);
            }
            if(stale()||n!==seq)return;
            results=items;
            q('[role=status]').textContent=items.length?'Выберите вариант':'Ничего не найдено';
            q('.fc-results').innerHTML=items.map((x,i)=>'<label><input name="choice" type="radio" data-choice value="'+i+'">'+esc(x[1])+'</label>').join('');
          }catch(e){if(!stale()&&n===seq)q('[role=status]').textContent=e.message}
        },250);
      };
      write=()=>{
        const x=q('[data-choice]:checked');if(!x)throw Error('Выберите вариант');
        const target=x.value===''?null:results[x.value][0];
        if(assignee)return request(issue+'/assignee','PUT',target||{name:null});
        if(schema?.type==='string'&&target&&!target.name)throw Error('Для этого поля Jira требуется логин');
        return put(!target?null:epic?target:schema?.type==='array'?[target]:schema?.type==='string'?target.name:target);
      };
    }else if(id==='description'){
      if(value!=null&&typeof value!=='string')throw Error('Это описание можно изменить только в Jira');
      main().innerHTML='<select aria-label="Формат описания"><option>Jira Wiki</option><option>Markdown</option></select><textarea data-value-input rows="10" aria-label="Описание"></textarea><p>Предпросмотр · сохранение в Jira Wiki</p><div class="fc-description"></div>';
      q('textarea').value=value||'';
      const text=()=>q('select').selectedIndex?wiki(input()):input();
      const render=()=>q('.fc-description').innerHTML=preview(text());
      q('textarea').oninput=render;q('select').onchange=()=>{dirty=true;render()};render();
      write=()=>put(text()||null);
    }else{
      main().innerHTML='<input data-value-input aria-label="'+esc(labels[id])+'" value="'+esc(id==='labels'?(value||[]).join(', '):value??'')+'">'+(id==='labels'?'<p>Добавьте или удалите метки через запятую.</p>':'');
      write=()=>{
        const text=input().trim();
        if(id==='task'&&!text)throw Error('Введите название');
        if(id==='labels'){
          const next=[...new Set(text.split(/[,\s]+/).filter(Boolean))];
          if(r.thematic&&!next.some(x=>x.toLowerCase()==='fcrm_umb_epic'))throw Error('Нельзя удалить системную метку тематики');
          return put(next);
        }
        if(id==='points'){
          const n=Number(text.replace(',','.'));if(!Number.isFinite(n)||n<0)throw Error('Введите неотрицательное число');
          return put(text?n:null);
        }
        return put(text);
      };
    }
    footer();
  }
  async function themes(token){
    const project=/^(задача проекта|project task)$/i,reverse=/^(в проекте|in project)$/i;
    const relations=f=>(f.issuelinks||[]).filter(l=>project.test(l.inwardIssue?l.type?.inward:l.type?.outward))
      .map(l=>({key:(l.inwardIssue||l.outwardIssue)?.key,id:String(l.id||'')}));
    const milestone=t=>/(?:^|[\s\[])веха\s*(?=[:—–\]-]|$)/i.test(t.task);
    const active=t=>t.thematic&&epicType(t.type)&&!milestone(t)&&t.category!=='done'&&!/cancel|отмен|отклон|rejected/i.test(t.status);
    const list=await pages(api+'search',{jql:'project = FCRM AND labels = fcrm_umb_epic ORDER BY key ASC',fields:issueFields},'issues');
    if(revision!==token)return;
    const index=new Map(),components=new Set((data.fields.components||[]).map(x=>x.name));
    for(const x of list){
      const t=normalize(x,planning.sprint,planning.epic);
      if(!t.thematic||!/^FCRM-\d+$/.test(t.key))continue;
      t.match=!components.size||x.fields.components?.some(c=>components.has(c.name));
      index.set(t.key,t);
    }
    const direct=relations(data.fields).filter(l=>index.has(l.key));
    const graph=new Map([...epics,...rows.map(x=>[x.key,x]),...index,[k,r]]);
    resolveThemes(graph,[r]);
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
    const current=direct.map(l=>'<div class="fc-association"><span>Задача проекта · '+esc(l.key+' · '+index.get(l.key).task)+'</span>'+btn('unlink','Удалить','data-id="'+esc(l.id)+'" '+(new Set(direct.map(x=>x.key)).size<2||!/^\d+$/.test(l.id)?'disabled title="Нельзя удалить последнюю тематику"':''))+'</div>');
    for(const p of r.parents){
      const parent=graph.get(p);
      for(const id of parent?.themeKeys||[]){
        if(id===p&&p!==r.epic)continue;
        current.push('<p>'+esc((p===r.epic?'Epic Link':'Контекст')+' · '+(p===id?'':p+' → ')+id+' · '+(graph.get(id)?.task||''))+'</p>');
      }
    }
    if(r.thematic)current.unshift('<p>Тематика · '+esc(k)+'</p>');
    main().innerHTML=section('Текущие связи',current.join('')||'Нет тематик')+
      '<input type="search" placeholder="Ключ или название тематики" aria-label="Поиск тематики">'+
      (components.size?'<label><input type="checkbox" data-scope-theme checked> Только мои компоненты · '+esc([...components].join(', '))+'</label>':'')+
      '<p class="fc-selection"></p><div class="fc-branches"></div>';
    let chosen=null;
    function draw(){
      const text=q('input[type=search]').value.trim().toLowerCase(),seen=new Set();
      function branch(t){
        if(seen.has(t.key))return '';
        seen.add(t.key);
        const inner=(children.get(t.key)||[]).map(branch).join('');
        const match=(!q('[data-scope-theme]')?.checked||t.match)&&(t.key+' '+t.task).toLowerCase().includes(text);
        if(!inner&&!match)return '';
        const allowed=match&&active(t)&&!direct.some(l=>l.key===t.key)&&!reaches(t,k);
        const choice=btn('link',inner?'Выбрать эту тематику':t.key+' · '+t.task,'data-id="'+t.key+'" '+(allowed?'':'disabled')+' aria-pressed="'+(chosen?.key===t.key&&!chosen.remove)+'"');
        return inner?'<details open><summary>'+esc(t.key+' · '+t.task)+'</summary>'+(allowed?choice:'')+'<div class="fc-nested">'+inner+'</div></details>':choice;
      }
      q('.fc-branches').innerHTML=[...roots,...index.values()].map(branch).join('')||'<p>Нет подходящих тематик</p>';
    }
    q('input[type=search]').oninput=draw;
    if(q('[data-scope-theme]'))q('[data-scope-theme]').onchange=draw;
    main().onclick=e=>{
      const b=e.target.closest('[data-op=link],[data-op=unlink]');if(!b)return;
      const remove=b.dataset.op==='unlink';
      chosen=remove?{...direct.find(x=>x.id===b.dataset.id),remove:true}:{key:b.dataset.id};
      dirty=true;
      q('.fc-selection').textContent=(remove?'Удалить связь с ':'Добавить связь с ')+chosen.key+' · '+index.get(chosen.key).task;
      q('[data-op=save]').disabled=false;q('[data-op=save]').textContent=remove?'Удалить связь':'Добавить связь';draw();
    };
    write=async()=>{
      if(!chosen)throw Error('Выберите тематику');
      const [source,target]=await Promise.all([read(),read(chosen.key)]);
      if(!Array.isArray(source.fields.issuelinks))throw Error('Не удалось проверить существующие связи в Jira');
      const links=relations(source.fields);
      if(chosen.remove){
        if(!normalize(target,planning.sprint,planning.epic).thematic)throw Error('Целевая задача больше не является тематикой');
        if(!links.some(x=>x.key===chosen.key&&x.id===chosen.id))throw Error('Связь уже изменилась. Обновите карточку.');
        const alternatives=links.filter(x=>x.key!==chosen.key&&index.has(x.key));
        let confirmed=false;
        for(const x of alternatives){
          const a=normalize(await read(x.key),planning.sprint,planning.epic);
          if(a.thematic&&epicType(a.type)){confirmed=true;break}
        }
        if(!confirmed)throw Error('Нельзя удалить последнюю тематику');
        checkLink=f=>Array.isArray(f.issuelinks)&&!relations(f).some(l=>l.id===chosen.id);
        return request(api+'issueLink/'+chosen.id,'DELETE');
      }
      const t=normalize(target,planning.sprint,planning.epic);
      if(!active(t)||reaches(t,k)||links.some(x=>x.key===t.key))throw Error('Тематика недоступна или уже связана с задачей');
      const types=(await request(api+'issueLinkType')).issueLinkTypes.filter(t=>
        project.test(t.inward)&&reverse.test(t.outward)||project.test(t.outward)&&reverse.test(t.inward));
      if(types.length!==1)throw Error('Не удалось однозначно определить тип связи «Задача проекта»');
      const type=types[0],inward=project.test(type.inward);
      checkLink=f=>relations(f).some(l=>l.key===t.key);
      await request(api+'issueLink','POST',{type:{name:type.name},inwardIssue:{key:inward?t.key:k},outwardIssue:{key:inward?k:t.key}});
      if(!rows.some(x=>x.key===t.key))epics.set(t.key,t);
    };
    draw();footer();q('[data-op=save]').disabled=true;
  }
}
