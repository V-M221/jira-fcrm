function createFcrmTab() {
  const names={sprint:'Спринт',component:'Компонент',status:'Статус',priority:'Приоритет',type:'Тип',epic:'Эпик',theme:'Тематика',owner:'Исполнитель',customer:'Заказчик / Owner',author:'Автор',labels:'Метки',created:'Создана',ob:'Эпик OBPROJECT',points:'Стори-пойнты',tree:'Дерево подчинённых задач'};
  const epicParts={key:'Ключ',title:'Название',label:'Метка эпика',status:'Статус'};
  const epicColorPalette = {
    'ghx-label-0':'#6b778c', 'ghx-label-1':'#8d542e', 'ghx-label-2':'#ff8b00',
    'ghx-label-3':'#ffc400', 'ghx-label-4':'#0747a6', 'ghx-label-5':'#253858',
    'ghx-label-6':'#57d9a3', 'ghx-label-7':'#b93d9e', 'ghx-label-8':'#5243aa',
    'ghx-label-9':'#ff8f73', 'ghx-label-10':'#0065ff', 'ghx-label-11':'#008299',
    'ghx-label-12':'#5e6c84', 'ghx-label-13':'#00875a', 'ghx-label-14':'#de350b'
  };
  function normalizeEpicColor(value) {
    const raw = typeof value === 'string' ? value.trim().toLowerCase() : value && typeof value === 'object' ? String(value.key || value.value || value.name || '').trim().toLowerCase() : '';
    return Object.hasOwn(epicColorPalette,raw) || /^#[0-9a-f]{6}$/.test(raw) ? raw : '';
  }
  function readableEpicText(background) {
    const hex = /^#([0-9a-f]{6})$/i.exec(background);
    const rgb = hex ? [0,2,4].map(i => parseInt(hex[1].slice(i,i+2),16)) : (background.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i) || []).slice(1,4).map(Number);
    if (rgb.length !== 3) return '#ffffff';
    const lum = values => values.map(c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }).reduce((a,c,i) => a + c * [0.2126,0.7152,0.0722][i],0);
    const value = lum(rgb), dark = lum([23,43,77]);
    return (value + .05) / (dark + .05) >= 1.05 / (value + .05) ? '#172b4d' : '#ffffff';
  }
  function epicBadge(e){
    if(!e?.epicName)return '';
    const color=normalizeEpicColor(e.epicColor),bg=epicColorPalette[color]||color;
    const style=bg?' style="background-color:'+bg+';color:'+readableEpicText(bg)+'"':'';
    return '<span class="fc-epic-label" title="'+esc(e.epicName)+'"'+style+'>'+esc(e.epicName)+'</span>';
  }
  const scopes=[['active','Активные спринты'],['current','Активные, будущие и бэклог'],['all','Весь проект']];
  let scope=null;
  const views=['Спринты','Бэклог по тематикам','По эпикам','Все задачи','Продуктовый'];
  const defaults=i=>({
    groups:[['sprint','component','theme'],['component','tree'],['epic'],[],['sprint','component']][i],
    fields:i===0?['status','points','sprint','epic','priority']:['status','priority',i===4?'epic':'sprint','owner','points'],
    ...(i===0?{showType:true,showPriority:true,showAvatar:true,epicParts:['key','label']}:{}),
    sumPoints:true,pointSource:'dev',sort:'priority',direction:'desc',mode:'fit',widths:{}
  });
  const sprintWidths={task:1006,status:104,points:105,sprint:173,epic:239,priority:247};
  const key='fcrm.views.preview.1';
  let prefs={i:0,items:views.map((_,i)=>defaults(i)),filters:{}};
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(saved?.items?.length===4){
      // Keep the old product view and its column settings in the last slot.
      saved.items.push(saved.items[0]);saved.items[0]=defaults(0);
      saved.items[1].groups=defaults(1).groups;
      saved.filters={};saved.i=0;
    }
    if(saved?.items?.length===views.length&&views[saved.i])prefs=saved;
  }catch{}
  delete prefs.scope;
  prefs.filters??={};
  for(const item of prefs.items){
    if(item.epicParts?.includes('link'))item.epicParts=item.epicParts.map(x=>x==='link'?'label':x);
    delete item.scope;delete item.filters;
    // Earlier builds persisted FCRM even for users who never chose a source.
    if(prefs.spVersion!==2||!['dev','fcrm'].includes(item.pointSource))item.pointSource='dev';
    if(item.sumPoints===undefined){item.fields.push('points');item.sumPoints=true;item.pointSource='dev'}
  }
  prefs.spVersion=2;
  const save=()=>{try{localStorage.setItem(key,JSON.stringify(prefs))}catch{}};
  const cfg=()=>prefs.items[prefs.i];
  const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const cmp=new Intl.Collator('ru',{numeric:true}).compare;
  let epics=new Map();
  let host,controller,rows=[],matches=[],open=new Map(),depth=0,stage=-1,error='',progress='',timer,paths=[],levels=[],draft;
  const $=s=>host.querySelector(s);
  const fields=()=>['task',...cfg().fields];
  const pointNumber=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:4});
  const formatPoints=x=>x==null?'—':pointNumber.format(x);
  function pointsOf(f){
    for(const id of planning.points||[]){
      const raw=f[id];
      if(raw==null||!['number','string'].includes(typeof raw)||String(raw).trim()==='')continue;
      const n=Number(String(raw).replace(',','.'));
      if(Number.isFinite(n))return n;
    }
    return null;
  }
  function aggregate(items,source){
    const unique=new Map();
    for(const r of items){
      if(source==='dev'){for(const l of development(r))if(teams[l.key.split('-')[0]])unique.set(l.key,l.points)}
      else unique.set(r.key,r.points);
    }
    const numbers=[...unique.values()].filter(Number.isFinite);
    return {sum:numbers.length?numbers.reduce((a,b)=>a+b,0):null,rated:numbers.length,total:unique.size};
  }
  let planning={sprint:CONFIG.sprintFieldId,epic:CONFIG.epicFieldId};
  const teams={FTD:'Дизайн',OB:'Бэкенд',OBFRONT:'Фронтенд'};
  let related=new Map(),showDev=false,extra=new Map(),steps=[],partial=0,detailRequest;
  const cancelled=s=>/cancel|отмен|отклон|rejected/i.test(s||'');
  const done=r=>r.category==='done'||/^(done|closed|resolved|готово|выполнено|закрыт[ао]?|завершено)$/i.test(r.status);
  function statusTone({status,category}){
    const value=String(status||'').trim().toLowerCase().replace(/[\s/‐‑–—_-]+/g,' ');
    if(cancelled(value))return 'cancelled';
    if(['product design review','user testing','продуктовое дизайн ревью','пользовательское тестирование'].includes(value))return 'review';
    return done({status:value,category})?'done':category==='indeterminate'?'doing':'new';
  }
  function connections(f){
    const unique=new Map();
    for(const l of f.issuelinks||[]){
      const issue=l.inwardIssue||l.outwardIssue;
      if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(issue?.key))continue;
      const direction=(l.inwardIssue?l.type?.inward:l.type?.outward)||l.type?.name||'Связь';
      const team=issue.key.split('-')[0];
      const dev=/^(в проекте|in project)$/i.test(direction);
      if(!unique.has(issue.key)||dev)unique.set(issue.key,{key:issue.key,team,dev,direction,task:issue.fields?.summary||issue.key,status:issue.fields?.status?.name||'',category:issue.fields?.status?.statusCategory?.key});
    }
    return [...unique.values()];
  }
  function development(r){
    return (r?.links||[]).filter(l=>l.dev).map(l=>related.get(l.key)||l).filter(l=>!cancelled(l.status));
  }
  function indicators(list,idx,on){
    const extraTeams=[...new Set(list.map(l=>l.key.split('-')[0]))].filter(t=>!teams[t]);
    return '<span class="fc-teams">'+[...Object.entries(teams),...extraTeams.map(t=>[t,t])].map(([id,name])=>{
      const items=list.filter(l=>l.key.startsWith(id+'-')),count=items.filter(done).length;
      const state=!items.length?'absent':count===items.length?'done':items.some(l=>!l.status)?'unknown':'active';
      const label=name+' · '+(!items.length?'нет задач':count+' из '+items.length+' выполнено · '+items.map(l=>l.key+' — '+(l.status||'статус недоступен')).join(', '));
      const icon=teams[id]&&typeof getLinkedProjectGroupMeta==='function'?getLinkedProjectGroupMeta(id+'-1',false).iconSvg:id;
      return '<button class="ozon-ext-delivery-indicator '+state+'" data-dev="'+idx+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" '+(items.length?'aria-expanded="'+on+'"':'disabled')+'>'+icon+(items.length?'<b>'+count+'/'+items.length+'</b>':'')+'</button>';
    }).join('')+'</span>';
  }
  const stepText={
    'Поля Jira':'Проверяем, в каких полях Jira хранит спринт, эпик и Story Points. Если поле оценки неоднозначно, сверяемся с настройками доски.',
    'Задачи FCRM':'Загружаем задачи из выбранной области вместе со статусами, исполнителями и связями. Jira отдаёт список частями, поэтому счётчик растёт по мере получения страниц.',
    'Бэклог доски':'Получаем задачи из бэклога доски FCRM. Объединяем их с уже загруженными задачами и убираем повторы по ключу.',
    'Эпики':'Загружаем эпики и родительские задачи за пределами выборки. По метке fcrm_umb_epic определяем тематики.',
    'Разработка':'Загружаем связанные задачи разработки. Их статусы и оценки нужны для индикаторов выполнения и подсчёта Story Points.',
    'Таблица':'Применяем поиск и фильтры к загруженным задачам. Строим группы и рассчитываем итоги для выбранного представления.'
  };
  function meter(current,total){
    const known=Number.isFinite(total)&&total>0;
    const percent=known?Math.min(100,Math.floor(current*100/total)):0;
    const units=known?current+' из '+total+' · '+percent+'%':current?'Получено '+current:'Запрос к Jira…';
    return '<div class="fc-meter"><div><strong>Этап '+(stage+1)+' из '+steps.length+' · '+steps[stage]+'</strong><span>'+units+'</span></div><p style="margin:0;line-height:1.45">'+stepText[steps[stage]]+'</p><progress aria-label="'+steps[stage]+'" max="100" '+(known?'value="'+percent+'"':'')+'></progress><div>'+steps.map((s,i)=>'<span '+(i===stage?'aria-current="step"':'')+'>'+(i<stage?'✓ ':i+1+'. ')+s+'</span>').join('')+'</div></div>';
  }
  function report(i,current=0,total=null){
    stage=i;progress=meter(current,total);
    $('.fc-message').innerHTML=progress;
  }
  function updateIssue(data){
      const k=data.key;
      const fresh=normalize(data,planning.sprint,planning.epic);
      const current=rows.find(x=>x.key===k);
      if(current)Object.assign(current,fresh);
      if(epics.has(k)||/^(эпик|epic)$/i.test(fresh.type))epics.set(k,current||fresh);
      if(!current&&!epics.has(k)||related.has(k))related.set(k,fresh);
      for(const l of fresh.links.filter(l=>l.dev&&!related.has(l.key))){
        const snapshot=controller;
        fetch('/rest/api/2/issue/'+l.key+'?fields='+issueFields,{signal:snapshot.signal,cache:'no-store'}).then(res=>res.ok?res.json():null).then(x=>{
          if(x?.key===l.key&&snapshot===controller&&stage<0&&!related.has(l.key)){related.set(l.key,normalize(x,planning.sprint,planning.epic));paint()}
        }).catch(()=>{});
      }
      resolveThemes(new Map([...epics,...rows.map(r=>[r.key,r])]));
      for(const field of host.querySelectorAll('select[data-filter]')){
        const id=field.dataset.filter;
        field.innerHTML=filterOptions(id,prefs.filters);
      }
      paint();
  }
  function details(k,field='',anchor){
    if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(k))return;
    return openFcrmEditor({typeIcon:getJiraIssueTypeIconSvg,related,quickAction,epicBadge,avatar,host,k,field,anchor,planning,issueFields,names,esc,options,normalize,
      sprintCell,statusTone,updateIssue,notice,epics,rows,resolveThemes});
  }
  function getJiraIssueTypeIconSvg(issueTypeName) {
    const t = String(issueTypeName || 'Задача').trim();
    const low = t.toLowerCase();
    if (low === 'epic' || low === 'эпик' || low.includes('epic') || low.includes('эпик')) {
      return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" title="Тип задачи: ' + esc(t) + '"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#9333EA"/><path d="M8.8 3.5L4.8 8.7H7.7L7.2 12.5L11.2 7.3H8.3L8.8 3.5Z" fill="#FFFFFF"/></svg>';
    }
    if (low.includes('bug') || low.includes('ошибк') || low.includes('дефект') || low.includes('инцидент')) {
      return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" title="Тип задачи: ' + esc(t) + '"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#DC2626"/><circle cx="8" cy="8" r="2.8" fill="#FFFFFF"/></svg>';
    }
    if (low.includes('story') || low.includes('истори') || low.includes('feature') || low.includes('фича')) {
      return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" title="Тип задачи: ' + esc(t) + '"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#16A34A"/><path d="M5 4.2H11V12L8 9.8L5 12V4.2Z" fill="#FFFFFF"/></svg>';
    }
    if (low.includes('аналит') || low.includes('analysis') || low.includes('research') || low.includes('исслед')) {
      return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" title="Тип задачи: ' + esc(t) + '"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#0284C7"/><circle cx="7.5" cy="7.5" r="2.5" stroke="#FFFFFF" stroke-width="1.6"/><path d="M9.5 9.5L11.8 11.8" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/></svg>';
    }
    // Задача / Task / Разработка (стандартный синий чекбокс Jira Task)
    return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" title="Тип задачи: ' + esc(t) + '"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#2563EB"/><path d="M4.8 8.2L7 10.4L11.3 5.8" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  function avatar(r){
    const initials=r.owner.trim().split(/\s+/).slice(0,2).map(p=>p[0]).join('').toUpperCase();
    let img='';
    if(r.avatar)try{
      const url=new URL(r.avatar,'https://jit.o3.ru');
      if(url.origin==='https://jit.o3.ru')img='<img loading="lazy" alt="" src="'+esc(url.href)+'">';
    }catch{}
    return '<span class="fc-avatar" role="img" aria-label="'+esc(r.owner)+'" title="'+esc(r.owner)+'">'+esc(initials)+img+'</span>';
  }
  function taskIcons(r,c){
    const badge=(kind,title,svg)=>'<span class="fc-task-icon" data-icon="'+kind+'" role="img" aria-label="'+esc(title)+'" title="'+esc(title)+'">'+svg+'</span>';
    return (c.showType&&r.type?badge('type',r.type,getJiraIssueTypeIconSvg(r.type)):'')+
      (c.showPriority&&r.priority?badge('priority',r.priority,jiraPriorityService.icon(r.priority)):'')+(c.showAvatar&&r.owner?avatar(r):'');
  }
  function sprintStateIcon(state) {
    const key = String(state || '').toLowerCase();
    const icons = {
      active: ['Активный спринт', '<path d="M4 3.4Q4 1.4 5.8 2.4L21 11Q22.7 12 21 13L5.8 21.6Q4 22.6 4 20.6Z" fill="currentColor" stroke="none"/>'],
      future: ['Будущий спринт', '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3.2 2"/>'],
      closed: ['Завершённый спринт', '<circle cx="12" cy="12" r="8"/><path d="m8.3 12 2.5 2.5 4.9-5"/>'],
      backlog: ['Бэклог · задача без спринта', '<path d="M9 5h12M9 12h12M9 19h12" stroke-width="2.3"/><path d="M3 5h1M3 12h1M3 19h1" stroke-width="3"/>']
    };
    const entry = Object.hasOwn(icons,key)?icons[key]:null;
    return entry ? '<span class="ozon-sprint-state-icon" data-sprint-state="' + key + '" role="img" title="' + entry[0] + '" aria-label="' + entry[0] + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + entry[1] + '</svg></span>' : '';
  }
  function sprintCell(r){
    return '<span class="fc-sprint">'+sprintStateIcon(r.sprintState)+'<span>'+esc(r.sprint||'—')+'</span></span>';
  }
  function normalize({key,fields:f},sprint,epic){
    const val=x=>Array.isArray(x)?x.map(val).join(', '):typeof x==='object'&&x?x.displayName||x.key||x.value||x.name||'':String(x||'');
    const past=[f.closedSprints].flat().map(strategicDashboard.parseSprint).filter(x=>x?.name).map(x=>({...x,state:'closed'}));
    const history=[f[sprint],f.sprint].flat().map(strategicDashboard.parseSprint).filter(x=>x?.name).concat(past);
    const rank=x=>({active:3,future:2,closed:1}[x.state]||0);
    const sp=history.sort((a,b)=>rank(b)-rank(a)||Number(b.id)-Number(a.id))[0];
    const parents=new Set();
    for(const l of f.issuelinks||[]){
      const target=l.inwardIssue||l.outwardIssue;
      if(/задача проекта|project task/i.test(l.inwardIssue?l.type?.inward:l.type?.outward))parents.add(target?.key);
    }
    const directParents=[...parents];
    const e=val(Object.hasOwn(f,epic)?f[epic]:f.epic);
    if(e)parents.add(e);
    const themeRefs=(f.issuelinks||[]).filter(l=>/^(задача проекта|project task)$/i.test(l.inwardIssue?l.type?.inward:l.type?.outward))
      .map(l=>({key:(l.inwardIssue||l.outwardIssue)?.key,id:String(l.id||'')}));
    const customerField=planning.customers?.find(id=>[f[id]].flat().some(x=>x&&val(x).trim()))||planning.customer;
    return {key,epicName:val(f[planning.epicName]),epicColor:f[planning.epicColor],parentLabel:f.epic?.name,parentColor:f.epic?.color,directParents,themeRefs,componentNames:(f.components||[]).map(x=>x.name),thematic:(f.labels||[]).some(x=>String(x).toLowerCase()==='fcrm_umb_epic'),points:pointsOf(f),links:connections(f),task:f.summary||key,parents,epic:e,component:val(f.components)||'Без компонента',
      sprintId:String(sp?.id??''),sprintState:sp?String(sp.state||'').trim().toLowerCase():'backlog',sprint:sp?.name||(key.startsWith('FCRM-')?'Бэклог FCRM':'Без спринта'),status:val(f.status),category:f.status?.statusCategory?.key,
      priority:val(f.priority),type:val(f.issuetype),owner:val(f.assignee),ownerLogin:f.assignee?.name,avatar:f.assignee?.avatarUrls?.['24x24']||f.assignee?.avatarUrls?.['48x48']||f.assignee?.avatarUrls?.['32x32']||f.assignee?.avatarUrls?.['16x16'],author:val(f.reporter),
      customerField,customer:val(f[customerField]),labelNames:f.labels||[],created:(f.created||'').slice(0,10),labels:val(f.labels),ob:val(f.customfield_20100)||f.customfield_20100?.url||f.customfield_20100?.[0]?.url||''};
  }
  async function load(){
    controller?.abort();
    const {signal}=controller=new AbortController();
    const current=scope==='current';
    steps=['Поля Jira','Задачи FCRM',...(current?['Бэклог доски']:[]),'Эпики','Разработка','Таблица'];
    related=new Map();partial=0;
    rows=[];matches=[];error='';stage=0;progress=meter(0);clearTimeout(timer);reset();shell();
    async function get(url){
      const r=await fetch(url,{signal,cache:'no-store',headers:{Accept:'application/json'}});
      if(!r.ok)throw Error(r.status===401?'Jira не подтвердила вход (401). Обновите открытую доску Jira и повторите загрузку.':r.status===403?'Jira отклонила запрос (403) · '+url.split('?')[0]+'. Обновите доску Jira и проверьте доступ.':'Ошибка Jira · HTTP '+r.status);
      return r.json();
    }
    try{
      const meta=await get('/rest/api/2/field');
      if(signal.aborted)return;
      const field=(id,re,fallback)=>meta.find(x=>x.schema?.custom?.endsWith(':'+id))?.id||meta.find(x=>re.test(x.name))?.id||fallback;
      const sprint=field('gh-sprint',/^(sprint|спринт)$/i,CONFIG.sprintFieldId);
      const epic=field('gh-epic-link',/^(epic link|ссылка на эпик)$/i,CONFIG.epicFieldId);
      const epicName=field('gh-epic-label',/^(epic name|epic label|epic метка|эпик метка|метка эпика|название эпика|имя эпика)$/i);
      const epicColor=field('gh-epic-color',/^(epic colou?r|epic цвет|цвет эпика|цвет эпик метки|цвет метки эпика)$/i);
      const pointsName=/^(story[ _-]?points?( estimate)?|стори[ -]?(пойнты|поинты)|sp)$/i;
      const candidates=meta.filter(x=>/^customfield_\d+$/.test(x.id)&&[x.name,x.untranslatedName].some(n=>pointsName.test(String(n||'').trim()))).map(x=>x.id);
      if(candidates.length!==1){
        try{
          const config=await get('/rest/agile/1.0/board/'+CONFIG.rapidViewId+'/configuration');
          const est=config.estimation?.field;
          if(/^customfield_\d+$/.test(est?.fieldId)&&(pointsName.test(est.displayName)||candidates.includes(est.fieldId)))candidates.unshift(est.fieldId);
        }catch(e){if(signal.aborted)return}
      }
      if(signal.aborted)return;
      const users=meta.filter(f=>/^customfield_\d+$/.test(f.id));
      const owners=users.filter(x=>/заказчик|^owner$|^customer$/i.test((x.name||'').trim()));
      const customers=[...new Set([...owners.filter(x=>/заказчик/i.test(x.name)&&/owner/i.test(x.name)),...owners].map(x=>x.id).concat(CONFIG.customerFieldId).filter(Boolean))];
      const customer=customers[0];
      planning={epicName,epicColor,fullProject:scope==='all',sprint,epic,customer,customers,meta:users,points:[...new Set(candidates)]};
      const list=['summary','issuetype','status','priority','labels','components','issuelinks','assignee','reporter','created','customfield_20100',...customers,'sprint','closedSprints','epic',sprint,epic,epicName,epicColor,...planning.points].filter(Boolean).join(',');
      issueFields=list;
      const map=new Map();
      async function pages(path,jql){
        let start=0;
        for(;;){
          const data=await get(path+'?'+new URLSearchParams({jql,fields:list,maxResults:100,startAt:start}));
          if(signal.aborted)return;
          if(!Array.isArray(data.issues))throw Error('Jira не вернула список задач.');
          for(const issue of data.issues)if(/^FCRM-\d+$/.test(issue.key))map.set(issue.key,issue);
          start+=data.issues.length;report(stage,start,data.total);
          if(start>=data.total||data.isLast||!data.issues.length||data.total==null&&data.isLast==null)break;
        }
      }
      report(1);
      await pages('/rest/api/2/search','project = FCRM'+(scope==='active'?' AND sprint in openSprints()':current?' AND (sprint in openSprints() OR sprint in futureSprints() OR sprint is EMPTY)':'')+' ORDER BY key ASC');
      if(current&&!signal.aborted)report(2);
      if(current&&!signal.aborted)await pages('/rest/agile/1.0/board/'+CONFIG.rapidViewId+'/backlog','project = FCRM ORDER BY key ASC');
      if(signal.aborted)return;
      report(steps.length-3);
      const nextEpics=new Map();
      const missing=new Set();
      for(const issue of map.values()){
        const f=issue.fields;
        const id=f[epic]?.key||f[epic]?.value||f[epic]||f.epic?.key;
        if(typeof id==='string'&&/^[A-Z][A-Z0-9_]*-\d+$/.test(id)&&!map.has(id))missing.add(id);
      }
      const keys=[...missing];report(stage,0,keys.length);
      for(let i=0;i<keys.length;i+=40){
        const batch=keys.slice(i,i+40);
        try{
          const data=await get('/rest/api/2/search?'+new URLSearchParams({jql:'key in ('+batch.join(',')+')',fields:list,maxResults:40}));
          for(const issue of data.issues||[])if(batch.includes(issue.key))nextEpics.set(issue.key,normalize(issue,sprint,epic));
        }catch(e){if(signal.aborted)return}
        if(signal.aborted)return;report(stage,Math.min(i+40,keys.length),keys.length);
      }
      if(signal.aborted)return;
      epics=nextEpics;

      if(signal.aborted)return;
      rows=Array.from(map.values(),x=>normalize(x,sprint,epic));
      for(const r of rows)if(/^(эпик|epic)$/i.test(r.type))epics.set(r.key,r);
      // Fetch missing ancestors once per key, including parents outside the selected sprints.
      const graph=new Map([...epics,...rows.map(r=>[r.key,r])]);
      const seen=new Set([...graph.keys(),...keys]);
      let frontier=[...graph.values()];
      while(frontier.length){
        const ids=[];
        for(const r of frontier)for(const id of r.parents){
          if(!seen.has(id)&&/^FCRM-\d+$/.test(id)){ids.push(id);seen.add(id)}
        }
        frontier=[];
        for(let i=0;i<ids.length;i+=40){
          const batch=ids.slice(i,i+40);
          try{
            const data=await get('/rest/api/2/search?'+new URLSearchParams({jql:'key in ('+batch.join(',')+')',fields:list,maxResults:40}));
            if(signal.aborted)return;
            for(const issue of data.issues||[])if(batch.includes(issue.key)){
              const r=normalize(issue,sprint,epic);
              graph.set(r.key,r);epics.set(r.key,r);frontier.push(r);
            }
          }catch(e){if(signal.aborted)return}
        }
      }
      resolveThemes(graph);
      const devKeys=[...new Set([...rows,...nextEpics.values()].flatMap(r=>r.links.filter(l=>l.dev).map(l=>l.key)))];
      report(steps.length-2,0,devKeys.length);
      let cursor=0,processed=0;
      const devFields=list.split(',').filter(k=>k!=='issuelinks').join(',');
      async function worker(){
        while(cursor<devKeys.length&&!signal.aborted){
          const batch=devKeys.slice(cursor,cursor+40);cursor+=40;
          try{
            const data=await get('/rest/api/2/search?'+new URLSearchParams({jql:'key in ('+batch.join(',')+')',fields:devFields,maxResults:40}));
            if(signal.aborted)return;
            for(const issue of data.issues||[])if(batch.includes(issue.key))related.set(issue.key,normalize(issue,sprint,epic));
          }catch(e){if(signal.aborted)return}
          processed+=batch.length;report(stage,processed,devKeys.length);
        }
      }
      await Promise.all([worker(),worker(),worker()]);
      if(signal.aborted)return;
      partial=devKeys.length-related.size;
      // Linked tasks arrive after the initial FCRM epic pass.
      const parents=[...new Set([...related.values()].map(x=>x.epic).filter(k=>/^[A-Z][A-Z0-9_]*-\d+$/.test(k)&&!epics.has(k)))];
      planning.epicFields=['summary','issuetype','status',epicName,epicColor].filter(Boolean).join(',');
      let nextParent=0,loadedParents=0;
      async function loadParents(){
        while(nextParent<parents.length&&!signal.aborted){
          const batch=parents.slice(nextParent,nextParent+40);nextParent+=40;
          try{
            const data=await get('/rest/api/2/search?'+new URLSearchParams({jql:'key in ('+batch.join(',')+')',fields:planning.epicFields,maxResults:40}));
            if(signal.aborted)return;
            for(const issue of data.issues||[])if(batch.includes(issue.key))nextEpics.set(issue.key,normalize(issue,sprint,epic));
          }catch(e){if(signal.aborted)return}
          loadedParents+=batch.length;report(stage,processed+loadedParents,devKeys.length+parents.length);
        }
      }
      await Promise.all([loadParents(),loadParents(),loadParents()]);
      if(signal.aborted)return;
      report(steps.length-1,rows.length,rows.length);
      await new Promise(resolve=>setTimeout(resolve,20));
      if(signal.aborted)return;
    }catch(e){if(signal.aborted)return;error=e.message||'Нет подключения к Jira'}
    stage=-1;if(draft)paint();else shell();
  }
  function reset(){open.clear();extra.clear();showDev=false;depth=0}
  const options=(pairs,v)=>pairs.map(([k,n])=>'<option value="'+esc(k)+'" '+(k===v?'selected':'')+'>'+esc(n)+'</option>').join('');
  const pending=new Set();
  let noticeTimer,issueFields;
  function notice(text){
    const box=$('.fc-notice');
    if(!box)return;
    clearTimeout(noticeTimer);box.textContent=text;
    noticeTimer=setTimeout(()=>box.textContent='',2600);
  }
  function quickActions(r){
    const button=(action,label,path)=>'<button data-quick="'+action+'" data-issue="'+esc(r.key)+'" title="'+label+'" aria-label="'+label+' · '+esc(r.key)+'" '+(action==='refresh'&&pending.has(r.key)?'disabled aria-busy="true"':'')+'><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg></button>';
    return '<section class="fc-quick">'+button('key','Скопировать ключ','M8 8h12v13H8z M15 5V3H3v13h2')+
      button('link','Скопировать ссылку и название','M10 14l4-4 M8 11l-3 3a4 4 0 0 0 6 6l3-3 M16 13l3-3a4 4 0 0 0-6-6l-3 3')+
      button('refresh','Обновить задачу','M20 5v6h-6 M20 11a8 8 0 1 0-2 7')+'</section>';
  }
  async function quickAction(el){
    const {quick,issue:k}=el.dataset;
    if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(k))return;
    if(quick!=='refresh'){
      const title=el.dataset.summary||el.closest('td')?.querySelector('div>span[title]:last-of-type')?.title||'';
      const url='https://jit.o3.ru/browse/'+k;
      const text=quick==='key'?k:'['+k+']('+url+') '+title;
      try{
        if(quick==='link'&&window.ClipboardItem&&navigator.clipboard.write){
          const rich='<a href="'+url+'">'+k+'</a> '+esc(title);
          try{await navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([text],{type:'text/plain'}),'text/html':new Blob([rich],{type:'text/html'})})])}
          catch{await navigator.clipboard.writeText(text)}
        }else await navigator.clipboard.writeText(text);
        const message=quick==='key'?'Ключ скопирован':'Ссылка и название скопированы';
        if(el.closest('dialog'))return message;
        notice(message);
      }catch{if(el.closest('dialog'))return 'Нет доступа к буферу обмена';notice('Не удалось скопировать. Проверьте доступ к буферу обмена.')}
      return;
    }
    if(pending.has(k))return;
    const {signal}=controller;
    pending.add(k);el.disabled=true;el.setAttribute('aria-busy','true');
    try{
      const response=await fetch('/rest/api/2/issue/'+k+'?fields='+issueFields,{signal,cache:'no-store'});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(signal.aborted)return;
      if(data.key!==k||!data.fields)throw Error();
      pending.delete(k);updateIssue(data);notice(k+' обновлена');
    }catch{if(!signal.aborted)notice('Не удалось обновить '+k+'. Сохранены прежние данные.')}
    finally{pending.delete(k);el.disabled=false;el.removeAttribute('aria-busy')}
  }
  function resolveThemes(graph,targets=graph.values(),trace=false){
      for(const r of targets){
        delete r.themeKeys;delete r.theme;
        const paths=trace?new Map([[r.key,[r.key]]]):null;
        let level=[r];
        const visited=new Set([r.key]);
        while(level.length){
          const found=level.filter(x=>x.thematic).sort((a,b)=>cmp(a.key,b.key));
          if(found.length){if(paths)r.themePaths=found.map(x=>paths.get(x.key));r.themeKeys=found.map(x=>x.key);r.theme=found.map(x=>x.key+' · '+x.task).join(', ');break}
          const next=[];
          for(const node of level){
            const direct=node.directParents?.filter(id=>graph.get(id)?.thematic)||[];
            for(const id of direct.length?direct:node.parents)if(graph.has(id)&&!visited.has(id)){
              if(paths)paths.set(id,[...paths.get(node.key),id]);visited.add(id);next.push(graph.get(id));
            }
          }
          level=next;
        }
        r.theme||='Без тематики';
      }
  }
  function filterOptions(k,f){
        const values=[...new Set([...rows.map(r=>r[k]),f[k]].filter(v=>v&&!(k==='status'&&v==='__open__')))].sort(cmp);
        const choices=[['',names[k]+' · Все']];
        if(k==='status')choices.push(['__open__','Не закрытые']);
        const categories=new Map(rows.map(r=>[r.status,r.category]));
        return options(choices,f[k])+values.map(v=>'<option value="'+esc(v)+'" '+(v===f[k]?'selected ':'')+(k==='status'?'data-tone="'+statusTone({status:v,category:categories.get(v)})+'"':'')+'>'+esc(v)+'</option>').join('');
  }
  function shell(){
    const c=cfg(),f=prefs.filters;
    host.innerHTML='<div class="fc-bar fc-presets"><span>Представление</span><select data-preset aria-label="Представление">'+options(views.map((v,i)=>[String(i),v]),String(prefs.i))+'</select><span>Данные</span><select aria-label="Область загрузки" data-scope>'+options(scopes,scope)+'</select><button data-create class="fc-primary">+ Задача FCRM</button><button data-load>Обновить</button></div>'+
      '<div class="fc-bar"><input type="search" aria-label="Поиск задач" placeholder="Ключ, название или метка" value="'+esc(f.q)+'">'+['component','status','type'].map(k=>{
        return '<select aria-label="'+names[k]+'" data-filter="'+k+'">'+filterOptions(k,f)+'</select>';
      }).join('')+'<button data-clear>Сбросить</button></div>'+
      '<div class="fc-bar fc-head"><strong>Задачи <span data-count></span></strong><span>Группировка</span><div class="fc-levels"></div><button data-settings>Настроить</button><button data-csv>Скачать CSV</button></div>'+
      '<div class="fc-notice" role="status"></div><div class="fc-message" role="status"></div><div class="fc-scroll"><table><colgroup></colgroup><thead></thead><tbody></tbody></table></div><dialog aria-label="Настройки"></dialog>';
    if(stage>=0){
      for(const field of host.querySelectorAll('.fc-bar select')){
        field.disabled=true;
        field.setAttribute('aria-busy','true');
      }
      for(const control of host.querySelectorAll('.fc-bar input,[data-clear],[data-load],[data-settings],[data-create]'))control.disabled=true;
    }
    paint();
  }
  function paint(){
    const c=cfg(),cols=fields(),busy=stage>=0;
    $('.fc-scroll').setAttribute('aria-busy',busy);
    const pointsVisible=cols.includes('points'),sumEnabled=pointsVisible&&c.sumPoints;
    const sourceLabel=c.pointSource==='dev'?'Разработка':'FCRM';
    const header=cols.map(k=>'<th>'+ (k==='points'?'<abbr title="Стори-пойнты'+(sumEnabled?' · Сумма по группе · '+sourceLabel:'')+'">SP'+(sumEnabled?' · Σ '+sourceLabel:'')+'</abbr>':esc(names[k]||'Задача'))+'<span tabindex="0" role="separator" aria-orientation="vertical" aria-valuemin="64" aria-valuemax="2400" aria-label="Ширина · '+title(k)+'" data-resize="'+k+'"></span></th>').join('');
    $('thead').innerHTML='<tr>'+header+'</tr>';
    widths();
    const q=(prefs.filters.q||'').toLowerCase().trim();
    matches=rows.filter(r=>(r.key+' '+r.task+' '+r.labels+' '+r.theme+' '+r.epic+' '+(epics.get(r.epic)?.task||'')).toLowerCase().includes(q)&&['component','status','type'].every(k=>!prefs.filters[k]||(k==='status'&&prefs.filters[k]==='__open__'?r.category!=='done':r[k]===prefs.filters[k])));
    const sign=(c.direction||(['priority','created'].includes(c.sort)?'desc':'asc'))==='desc'?-1:1;
    const sort=(a,b)=>sign*(c.sort==='priority'?getPrioritySortWeight(a.priority)-getPrioritySortWeight(b.priority):cmp(a[c.sort],b[c.sort]))||cmp(a.key,b.key);
    matches.sort(c.sort==='points'?(a,b)=>a.points==null||b.points==null?Number(a.points==null)-Number(b.points==null):sign*(a.points-b.points)||cmp(a.key,b.key):sort);
    $('[data-count]').textContent=busy?'':matches.length;
    $('[data-csv]').disabled=!matches.length;
    const message=$('.fc-message');
    message.dataset.state=busy?'loading':error?'error':!matches.length?'empty':partial?'notice':'ok';
    message.innerHTML=busy?progress:error?esc(error)+' <button data-load>Повторить</button>':!matches.length?'Задач не найдено. Измените фильтры или область загрузки.':partial?'Не удалось получить все поля для задач разработки: '+partial+'. Показаны доступные данные связей.':'';
    if(!busy&&!error&&pointsVisible&&!planning.points?.length)message.innerHTML+=' Поле Story Points недоступно в Jira.';
    paths=[];levels=[];
    const out=[];
    const expanded=(p,d)=>{
      if(open.has(p))return open.get(p);
      for(let i=p.lastIndexOf('/');i>0;i=p.lastIndexOf('/',i-1))if(open.has(p.slice(0,i)))return false;
      return d<depth;
    };
    function line(r,title,n,d,path,context=false,child=false,sprintGroup=null,groupItems=null){
      const links=child?[]:development(r),structural=n;
      if(!n)n=links.length;
      const idx=paths.push(path)-1;
      const linked=extra.get(path)??(showDev&&expanded(path,d));
      const on=structural?expanded(path,d):linked;
      const actions=r?'<section class="fc-actions">'+quickActions(r)+(structural?'<small>'+structural+'</small>':'')+(!child&&r.key.startsWith('FCRM-')?indicators(links,idx,linked):'')+'<button data-details="'+esc(r.key)+'" aria-label="Детали '+esc(r.key)+'" aria-haspopup="dialog"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" fill="none" stroke-width="1.5"><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="2"/><path d="M9.5 2.5v11"/></svg>Детали</button></section>':n?'<small>'+n+'</small>':'';
      const toggle=n?'<button data-toggle="'+idx+'" aria-label="'+esc(title)+'" aria-expanded="'+!!on+'"></button>':'<i></i>';
      const label=r?taskIcons(r,c)+'<a target="_blank" rel="noopener" href="https://jit.o3.ru/browse/'+encodeURIComponent(r.key)+'">'+esc(r.key)+'</a> ':'';
      out.push('<tr data-state="'+(r?statusTone(r):'')+'" class="'+(r?context?'fc-context':n?'fc-epic':'':'fc-group')+'" '+(n?'data-path="'+idx+'"':'')+'><td><div style="padding-left:'+d*24+'px">'+toggle+label+(sprintGroup?sprintCell(sprintGroup):'<span title="'+esc(title)+'">'+esc(title)+'</span>')+actions+'</div></td>'+cols.slice(1).map(k=>{
        if(k==='points'){
          const members=groupItems||(c.pointSource==='dev'&&links.length?[r]:null);
          const stats=sumEnabled&&members?aggregate(members,c.pointSource):null;
          const summary=stats?.total?'<span class="fc-sum" title="'+sourceLabel+' · оценено '+stats.rated+' из '+stats.total+'">Σ '+formatPoints(stats.sum)+'</span>':'';
          const own=r?.task&&planning.points.length?'<button class="fc-cell" data-cell="points" data-issue="'+esc(r.key)+'" title="Оценка задачи" aria-label="Стори-пойнты · '+esc(r.key)+'">'+(r.points!=null?formatPoints(r.points):'—')+'</button>':'';
          return '<td class="fc-points">'+(own||summary?own+summary:'—')+'</td>';
        }
        if(k==='epic'&&r?.task&&!r.epic&&r.epicName&&c.epicParts?.includes('label'))return '<td><div class="fc-epic-parts">'+epicBadge(r)+'</div></td>';
        if(k==='epic'&&r?.task&&r.epic){
          const e=all.get(r.epic)||epics.get(r.epic),parts=c.epicParts||['key'];
          const badge=epicBadge({epicName:e?.epicName||r.parentLabel,epicColor:e?.epicColor||r.parentColor});
          const title=esc([r.epic,e?.task,e?.epicName||r.parentLabel,e?.status].filter(Boolean).join(' · '));
          let text=parts.includes('key')?'<span class="fc-epic-key">'+esc(r.epic)+'</span>':'';
          if(parts.includes('title'))text+='<span class="fc-epic-name">'+esc(e?.task||'Название недоступно')+'</span>';
          if(parts.includes('status'))text+='<em class="'+(e?statusTone(e):'new')+'">'+esc(e?.status||'Статус недоступен')+'</em>';
          if(parts.includes('label'))text+=badge||(!text?'—':'');
          const edit=/^(эпик|epic)$/i.test(r.type)?text:'<button class="fc-cell" data-cell="epic" data-issue="'+esc(r.key)+'" aria-label="Изменить эпик · '+esc(r.key)+'">'+(text||'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4"/></svg>')+'</button>';
          return '<td title="'+title+'"><div class="fc-epic-parts">'+edit+'</div></td>';
        }
        const v=esc(r?.[k]);
        let content=!r||!r.task?'':k==='sprint'?sprintCell(r):k==='status'?'<em class="'+statusTone(r)+'">'+v+'</em>':k==='priority'?'<button data-priority="'+r.key+'">'+jiraPriorityService.icon(r.priority)+v+'</button>':v||'—';
        if(k==='owner'&&r?.task&&r.owner)content=avatar(r)+'<span class="fc-owner-name">'+v+'</span>';
        if(r?.task&&['status','type','owner','customer','component','sprint','labels','theme','epic'].includes(k)&&
           !(k==='theme'&&!r.key.startsWith('FCRM-'))&& !(['epic','sprint'].includes(k)&&/^(эпик|epic)$/i.test(r.type))){
          content='<button class="fc-cell" data-cell="' + k + '" data-issue="'+esc(r.key)+'" aria-label="Изменить · '+esc(names[k])+' · '+esc(r.key)+'">'+content+'</button>';
        }
        return '<td title="'+v+'">'+content+'</td>';
      }).join('')+'</tr>');
      if(linked)for(const l of links)line(l,l.task,0,d+1,path+'/dev/'+l.key,false,true);
      return on;
    }
    const tree=c.groups.includes('tree'),groups=c.groups.filter(k=>k!=='tree');
    const all=new Map(rows.map(r=>[r.key,r]));
    let max=0;
    function hierarchy(items,d,path){
      const own=new Set(items.map(r=>r.key)),nodes=new Set(own),children=new Map(),roots=[];
      for(const k of nodes){
        let parent=false;
        for(const p of all.get(k).parents)if(all.has(p)&&p!==k&&(!groups.includes('theme')||own.has(p))){
          nodes.add(p);parent=true;
          if(!children.has(p))children.set(p,[]);
          children.get(p).push(k);
        }
        if(!parent)roots.push(k);
      }
      const order=(x,y)=>sort(all.get(x),all.get(y));
      const seen=new Set(),queue=roots.sort(order).map(k=>[k,0]);
      function scan(){
        for(let i=0;i<queue.length;i++){
          const [k,h]=queue[i];if(seen.has(k))continue;
          seen.add(k);max=Math.max(max,h);
          for(const child of children.get(k)||[])queue.push([child,h+1]);
        }
        queue.length=0;
      }
      scan();
      for(const k of nodes)if(!seen.has(k)){roots.push(k);queue.push([k,0]);scan()}
      function descendants(key){
        const visited=new Set([key]),stack=[...(children.get(key)||[])],result=[];
        while(stack.length){
          const id=stack.pop();if(visited.has(id))continue;
          visited.add(id);if(own.has(id))result.push(all.get(id));
          for(const id2 of children.get(id)||[])stack.push(id2);
        }
        if(c.pointSource==='dev'&&own.has(key))result.push(all.get(key));
        return result;
      }
      function visit(k,h,p,anc){
        if(out.length>=20000){message.textContent='Показаны первые 20 000 строк. Уточните фильтр.';return}
        const r=all.get(k),loop=anc.has(k),next=loop||h>=80?[]:children.get(k)||[];
        if(line(r,r.task+(loop?' · Цикл':h>=80?' · Ограничение глубины':''),next.length,h,p,!own.has(k),false,null,sumEnabled&&next.length?descendants(k):null)){
          anc.add(k);for(const child of next.sort(order))visit(child,h+1,p+'/'+child,anc);anc.delete(k);
        }
      }
      for(const k of roots)visit(k,d,path+'/'+k,new Set());
    }
    function collect(items,d,path){
      if(d===groups.length){
        if(tree)hierarchy(items,d,path);
        else for(const r of items)line(r,r.task,0,d,path+'/'+r.key);
        return;
      }
      const k=groups[d],buckets=new Map();
      for(const r of items){
        const value=k==='sprint'?JSON.stringify([r.sprint,r.sprintState]):k==='epic'?(/^эпик$|^epic$/i.test(r.type)?r.key:r.epic||'Без эпика'):r[k]||'Не указано';
        for(const group of k==='theme'&&r.themeKeys?r.themeKeys:[value]){
          if(!buckets.has(group))buckets.set(group,[]);
          buckets.get(group).push(r);
        }
      }
      const compareGroups=(a,b)=>{
        if(k==='sprint'){
          const phases=['active','future','closed','backlog',''];
          const x=buckets.get(a)[0],y=buckets.get(b)[0];
          const order=r=>phases.includes(r.sprintState)?phases.indexOf(r.sprintState):4;
          return order(x)-order(y)||cmp(x.sprint,y.sprint);
        }
        if(k!=='epic')return cmp(a,b);
        if(a==='Без эпика'||b==='Без эпика')return Number(a==='Без эпика')-Number(b==='Без эпика');
        const x=all.get(a)||epics.get(a),y=all.get(b)||epics.get(b);
        return x&&y?sort(x,y):Number(!!y)-Number(!!x)||cmp(a,b);
      };
      for(const v of [...buckets.keys()].sort(compareGroups)){
        const p=path+'/'+encodeURIComponent(v),list=buckets.get(v);
        if((k==='epic'&&v!=='Без эпика')||(k==='theme'&&v!=='Без тематики')){
          const epic=all.get(v)||epics.get(v);
          const children=list.filter(r=>r.key!==v);
          if(line(epic||{key:v},epic?.task||'Данные эпика недоступны',children.length,d,p,false,false,null,c.pointSource==='dev'?list:children))collect(children,d+1,p);
        }else if(line(null,k==='sprint'?list[0].sprint:v,list.length,d,p,false,false,k==='sprint'?list[0]:null,list))collect(list,d+1,p);
      }
    }
    if(matches.length)collect(matches,0,'');
    levels=groups.map(k=>names[k]);
    if(tree)levels.push('Связи',...Array.from({length:Math.min(8,Math.max(0,max-1))},(_,i)=>'Уровень '+(i+2)));
    if(levels.length||matches.some(r=>development(r).length))levels.push('Все задачи');
    const hasDev=matches.some(r=>development(r).length)||groups.includes('epic')&&matches.some(r=>development(epics.get(r.epic)).length);
    if(hasDev&&!levels.length)levels.push('Все задачи');
    $('.fc-levels').innerHTML=levels.map((x,i)=>'<button data-depth="'+i+'" '+(!matches.length?'disabled':'')+' aria-pressed="'+(depth===(i===levels.length-1?Infinity:i)&&!open.size&&!showDev&&!extra.size)+'">'+x+'</button>').join('<span>›</span>')||'Без группировки';
    if(hasDev)$('.fc-levels').innerHTML+='<span>›</span><button data-development aria-pressed="'+showDev+'">Разработка</button>';
    $('tbody').innerHTML=busy?('<tr>'+cols.map((_,i)=>'<td><div class="fc-skeleton" style="width:'+(i?63:80)+'%"></div></td>').join('')+'</tr>').repeat(12):out.join('');
  }
function settingsGrip(key, enabled = true) {
  return '<span aria-hidden="true" class="settings-grip"' +
    (enabled ? ' data-grip="' + key + '" title="Перетащить для изменения порядка">⠿' : '>') + '</span>';
}
function rowPositions(host) {
  return new Map([...host.querySelectorAll('[data-grip]')].map(grip =>
    [grip.dataset.grip, grip.parentElement.getBoundingClientRect().top]));
}
function animateSettingsRows(host, before) {
  if (!before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const grip of host.querySelectorAll('[data-grip]')) {
    const row = grip.parentElement;
    const dy = before.get(grip.dataset.grip) - row.getBoundingClientRect().top;
    if (dy) row.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], {duration:180, easing:'ease-out'});
  }
}
function bindSettingsDrag(host, getOrder, render) {
  host.addEventListener('pointerdown', event => {
    const grip = event.target.closest('[data-grip]');
    if (!grip || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    const row = grip.parentElement;
    const rows = [...row.parentElement.querySelectorAll('.fc-row:not([hidden]) [data-grip]')].map(g => g.parentElement);
    const start = rows.indexOf(row);
    const scroller = row.closest('.fc-list');
    const initialScroll = scroller.scrollTop;
    const boxes = rows.map(r => r.getBoundingClientRect());
    let target = start, y = event.clientY, frame;
    grip.setPointerCapture(event.pointerId);
    row.classList.add('settings-dragging');
    function update() {
      if (!grip.isConnected) return;
      const area = scroller.getBoundingClientRect();
      const last = scroller.scrollTop;
      scroller.scrollTop += y < area.top + 24 ? -7 : y > area.bottom - 24 ? 7 : 0;
      const delta = y - event.clientY + scroller.scrollTop - initialScroll;
      const top = Math.max(boxes[0].top, Math.min(boxes.at(-1).top, boxes[start].top + delta));
      target = boxes.reduce((best, box, i) => Math.abs(top-box.top) < Math.abs(top-boxes[best].top) ? i : best, 0);
      rows.forEach((r, i) => {
        const shift = i === start ? top-boxes[start].top :
          i > start && i <= target ? -boxes[start].height :
          i < start && i >= target ? boxes[start].height : 0;
        r.style.transform = 'translateY(' + shift + 'px)';
      });
      if (last !== scroller.scrollTop) frame = requestAnimationFrame(update);
    }
    function move(e) {
      if (e.pointerId !== event.pointerId) return;
      y = e.clientY;
      cancelAnimationFrame(frame);
      update();
    }
    function finish(e) {
      if (e.pointerId !== event.pointerId) return;
      cancelAnimationFrame(frame);
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', finish);
      grip.removeEventListener('lostpointercapture', finish);
      const before = rowPositions(host);
      rows.forEach(r => r.style.removeProperty('transform'));
      row.classList.remove('settings-dragging');
      if (e.type !== 'pointerup' || start === target || !grip.isConnected) return;
      const order = getOrder();
      const from = order.indexOf(grip.dataset.grip);
      const to = order.indexOf(rows[target].querySelector('[data-grip]').dataset.grip);
      if (from < 0 || to < 0) return;
      order.splice(to, 0, order.splice(from, 1)[0]);
      render();
      animateSettingsRows(host, before);
    }
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', finish);
    grip.addEventListener('lostpointercapture', finish);
  });
}
  let activeTab='groups',fieldSearch='',conflict=null;
  const motion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches;
  const title=k=>({task:'Задача',key:'Ключ',points:'SP · Стори-пойнты'})[k]||names[k];
  function filterFields(){
    for(const row of host.querySelectorAll('[data-field-row]'))
      row.hidden=!(['task','epic'].includes(row.dataset.fieldRow)?row.textContent:row.dataset.fieldRow==='points'?'SP '+row.textContent:title(row.dataset.fieldRow)).toLowerCase().includes(fieldSearch.trim().toLowerCase());
  }
  function settings(tab=activeTab,dragRender=false){
    const dlg=$('dialog'),first=!dlg.open,change=tab!==activeTab;
    const top=change?0:$('.fc-list')?.scrollTop||0;
    const before=first||change?null:rowPositions(dlg);
    activeTab=tab;
    const groups=tab==='groups',order=draft[tab];
    function row(k){
      const i=order.indexOf(k),fixed=k==='tree'||k==='task',enabled=i>=0&&!fixed;
      const arrows=enabled?[-1,1].map(n=>'<button data-move="'+n+'" data-key="'+k+'" aria-label="'+title(k)+(n<0?' выше':' ниже')+'" '+(!order[i+n]||order[i+n]==='tree'?'disabled':'')+'>'+(n<0?'↑':'↓')+'</button>').join(''):'';
      let text=groups?'<span>'+(i+1)+'. '+title(k)+(fixed?' · последний уровень':'')+'</span>':
        '<label><input type="checkbox" data-list="fields" value="'+k+'" '+(i>=0||fixed?'checked ':'')+(fixed?'disabled':'')+'> '+title(k)+'</label>';
      if(!groups&&k==='task'){
        const controls=[['showType','Иконка типа задачи'],['showPriority','Иконка приоритета'],['showAvatar','Аватар исполнителя']];
        text='<fieldset class="fc-task-settings" aria-label="Задача">'+text+controls.map(([id,label])=>'<label><input type="checkbox" data-badge="'+id+'" '+(draft[id]?'checked':'')+'> '+label+'</label>').join('')+'</fieldset>';
      }
      if(!groups&&k==='epic'&&enabled){
        const selected=draft.epicParts||['key'];
        text='<fieldset class="fc-task-settings" aria-label="Эпик">'+text+Object.entries(epicParts).map(([id,label])=>
          '<label><input type="checkbox" data-epic-part="'+id+'" '+(selected.includes(id)?'checked':'')+'> '+label+'</label>').join('')+'</fieldset>';
      }
      if(!groups&&k==='points'&&enabled){
        const source='<label>Источник суммы<select data-source title="Каждая задача учитывается один раз. Без оценки — прочерк.">'+options([['dev','Задачи разработки'],['fcrm','Задачи FCRM']],draft.pointSource)+'</select></label>';
        text='<fieldset class="fc-sp-settings" aria-label="Стори-пойнты">'+text+
          '<label><input type="checkbox" data-sum '+(draft.sumPoints?'checked':'')+'> Суммировать в группах</label>'+
          (draft.sumPoints?source:'')+'</fieldset>';
      }
      return '<div class="fc-row" '+(groups?'':'data-field-row="'+k+'"')+'>'+settingsGrip(k,enabled)+text+arrows+(groups?'<button data-remove="'+k+'" aria-label="Удалить '+title(k)+'">×</button>':'')+'</div>';
    }
    let body;
    if(groups){
      body='<p>Порядок определяет вложенность групп. Сортировка действует внутри последней группы.</p>'+
        (order.map(row).join('')||'<p>Группировка не выбрана.</p>')+
        '<label>Добавить группировку<select data-add>'+options([['','Выберите поле'],...Object.entries(names).filter(([k])=>k!=='points'&&!order.includes(k))],'')+'</select></label>';
    }else if(tab==='fields'){
      body='<fieldset><legend>Ширина таблицы</legend>'+[['fit','Вместить в экран'],['scroll','Горизонтальная прокрутка']].map(([k,v])=>'<label><input type="radio" name="fc-mode" data-mode value="'+k+'" '+((draft.mode||'fit')===k?'checked':'')+'> '+v+'</label>').join('')+'</fieldset>'+

        '<label>Поиск поля<input data-find type="search" value="'+esc(fieldSearch)+'" placeholder="Название поля"></label><p>Задача всегда в первом столбце. Отмеченные поля показаны в указанном порядке.</p>'+
        [...new Set(['task',...order,...Object.keys(names)])].filter(k=>k!=='tree').map(row).join('');
    }else{
      body='<label>Поле сортировки<select data-sort>'+options(['priority','created','key','task','status','owner','type','sprint','component','epic','customer','author','labels','ob','points'].map(k=>[k,title(k)]),draft.sort)+'</select></label>'+
        '<label>Направление<select data-dir>'+options([['asc','По возрастанию'],['desc','По убыванию']],draft.direction)+'</select></label>';
    }
    dlg.className='fc-panel';dlg.setAttribute('aria-label','Настройки таблицы');
    dlg.innerHTML='<div class="fc-bar"><strong>Настройки таблицы</strong><button data-close aria-label="Закрыть">×</button></div><div class="fc-seg">'+Object.entries({fields:'Поля',groups:'Группировка',sort:'Сортировка'}).map(([k,v])=>'<button aria-pressed="'+(k===tab)+'" data-tab="'+k+'">'+v+'</button>').join('')+'</div><div class="fc-list">'+
      (conflict?'<p role="status">Настройки изменились в другом окне. <button data-reload>Загрузить сохранённые</button> или применить свой вариант.</p>':'')+body+'</div>'+
      '<div class="fc-foot"><button class="fc-primary" data-apply>Применить</button><button data-close>Отмена</button><button data-default>Вернуть по умолчанию</button></div>';
    if(first){
      dlg.showModal();
      if(!dlg.dataset.bound){dlg.dataset.bound='1';bindSettingsDrag(dlg,()=>draft[activeTab],()=>settings(activeTab,true))}
      dlg.oncancel=e=>{e.preventDefault();closePanel(false)};
      if(motion())dlg.animate([{translate:'100% 0'},{translate:'0 0'}],{duration:200,easing:'ease-out'});
    }
    if(tab==='fields')filterFields();
    $('.fc-list').scrollTop=top;
    if(change&&!first&&motion())$('.fc-list').animate([{opacity:.3,translate:'0 5px'},{opacity:1,translate:'0 0'}],{duration:160});
    if(before&&!dragRender)animateSettingsRows(dlg,before);
    if(change)$('[data-tab="'+tab+'"]').focus({preventScroll:true});
  }
  function beginDraft(){
    draft=structuredClone(cfg());draft.direction??=['priority','created'].includes(draft.sort)?'desc':'asc';
    fieldSearch='';conflict=null;
  }
  async function closePanel(apply){
    const dlg=$('dialog');if(dlg.inert)return;
    dlg.inert=true;
    if(motion())await dlg.animate([{translate:'0 0'},{translate:'100% 0'}],{duration:150,easing:'ease-in'}).finished.catch(()=>{});
    if(!dlg.isConnected)return;
    dlg.close();dlg.inert=false;
    if(apply){
      if(draft.groups.join()!==cfg().groups.join())reset();
      prefs.items[prefs.i]=draft;save();
    }
    draft=null;conflict=null;
    const scroller=$('.fc-scroll'),top=scroller.scrollTop,left=scroller.scrollLeft;
    shell();$('.fc-scroll').scrollTop=top;$('.fc-scroll').scrollLeft=left;$('[data-settings]').focus({preventScroll:true});
  }
  function size(k){return cfg().widths[k]||(prefs.i===0&&sprintWidths[k])||(k==='task'?490:k==='points'?138:k==='sprint'?200:k==='epic'?Math.max(120,(cfg().epicParts||['key']).reduce((n,id)=>n+({key:102,title:200,status:130,label:148}[id]||0),26)):150)}
  function widths(){
    const cols=fields(),sum=cols.reduce((a,k)=>a+size(k),0),fit=cfg().mode!=='scroll';
    $('table').style.width=fit?'100%':sum+'px';
    $('colgroup').innerHTML=cols.map(k=>'<col style="width:'+(fit?size(k)*100/sum+'%':size(k)+'px')+'">').join('');
    for(const k of cols)$('[data-resize="'+k+'"]').setAttribute('aria-valuenow',Math.round(size(k)));
  }
  function resize(k,w,delta){
    const total=fields().reduce((s,id)=>s+size(id),0)-size(k);
    const next=cfg().mode==='scroll'||!total?w+delta:(w+total)*total/Math.max(1,total-delta)-total;
    cfg().widths[k]=Math.max(64,Math.min(2400,Math.round(next)));widths();
  }
  function csv(){
    const cell=x=>'"'+String(x??'').replace(/^(?=[=+@\-\t\r])/,"'").replaceAll('"','""')+'"';
    const cols=['key',...fields()];
    const body=[cols.map(k=>names[k]||(k==='task'?'Название':'Ключ')),...matches.map(r=>cols.map(k=>r[k]))].map(row=>row.map(cell).join(';')).join('\r\n');
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff',body],{type:'text/csv;charset=utf-8'}));a.download='FCRM.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  }
  function click(e){
    if(e.target.closest('a,select,input,label,.obi-compact-select'))return;
    const el=e.target.closest('button,tr[data-path]');if(!el)return;
    const a=el.dataset,c=cfg();

    if('startScope'in a){
      if(!scope&&scopes.some(([id])=>id===a.startScope)){scope=a.startScope;return load()}
      return;
    }
    if(a.cell)return details(a.issue,a.cell,el);
    if('create'in a)return createFcrmIssue({host,esc,options,notice,details,onCreated:async key=>{
      const response=await fetch('/rest/api/2/issue/'+key+'?fields='+issueFields,{cache:'no-store'});
      if(!response.ok)throw Error('Не удалось обновить таблицу');
      const issue=await response.json();
      if(issue.key!==key||!issue.fields)throw Error('Jira не вернула задачу');
      if(!rows.some(x=>x.key===key))rows.unshift(normalize(issue,planning.sprint,planning.epic));
      updateIssue(issue);
    }});
    if(a.quick)return quickAction(el);
    if('load'in a)return load();
    if('clear'in a){clearTimeout(timer);prefs.filters={};reset();save();shell();return}
    if('settings'in a){beginDraft();return settings('groups')}
    if('close'in a)return draft?closePanel(false):$('dialog').close();
    if('tab'in a)return settings(a.tab);
    if('reload'in a){beginDraft();return settings()}
    if('default'in a){draft=defaults(prefs.i);fieldSearch='';return settings()}
    if('remove'in a){draft.groups=draft.groups.filter(k=>k!==a.remove);return settings()}
    if('move'in a){
      const arr=draft[activeTab],i=arr.indexOf(a.key),j=i+Number(a.move);
      [arr[i],arr[j]]=[arr[j],arr[i]];settings();
      $('[data-key="'+a.key+'"]:not(:disabled)')?.focus({preventScroll:true});return;
    }
    if('apply'in a)return closePanel(true);
    if('csv'in a)return csv();
    if('priority'in a)return details(a.priority,'priority',el);
    if('details'in a)return details(a.details);
    if('development'in a){reset();depth=Infinity;showDev=true;paint();$('[data-development]').focus({preventScroll:true});return}
    if('dev'in a){
      const p=paths[a.dev],buttons=[...el.parentElement.children],i=buttons.indexOf(el);
      extra.set(p,el.getAttribute('aria-expanded')!=='true');paint();
      if(!e.detail)host.querySelectorAll('[data-dev="'+a.dev+'"]')[i]?.focus({preventScroll:true});
      return;
    }
    if('depth'in a){reset();depth=+a.depth===levels.length-1?Infinity:+a.depth;paint();$('[data-depth="'+a.depth+'"]')?.focus({preventScroll:true});return}
    if('toggle'in a||'path'in a){
      const i=a.toggle??a.path,p=paths[i],on=$('[data-toggle="'+i+'"]').getAttribute('aria-expanded')==='true';
      for(const path of [...open.keys()])if(path.startsWith(p+'/'))open.delete(path);

      for(const path of extra.keys())if(path.startsWith(p+'/'))extra.delete(path);
      const row=el.closest('tr');
      if(!row.querySelector('.fc-actions small')&&row.querySelector('.fc-actions'))extra.set(p,!on);
      else {open.set(p,!on);extra.set(p,false)}
      const scroll=$('.fc-scroll'),top=scroll.scrollTop;
      const before=new Map([...$('tbody').rows].map((row,j)=>[paths[j],row.offsetTop]));
      paint();scroll.scrollTop=top;
      if(!e.detail)$('[data-toggle="'+i+'"]')?.focus({preventScroll:true});
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
        [...$('tbody').rows].forEach((row,j)=>{
          const dy=before.get(paths[j])-row.offsetTop;
          if(dy)row.animate([{translate:'0 '+dy+'px'},{translate:'0 0'}],{duration:160});
        });
    }
  }
  function mount(el){
    host=el;host.onclick=click;
    host.addEventListener?.('error',event=>{if(event.target.matches?.('.fc-avatar img'))event.target.remove()},true);
    host.oninput=e=>{
      if(e.target.closest?.('.obi-compact-select'))return;
      if(e.target.dataset?.find!==undefined){fieldSearch=e.target.value;filterFields();return}
      if(e.target.type!=='search')return;
      prefs.filters.q=e.target.value;save();reset();clearTimeout(timer);
      timer=setTimeout(()=>{if(treeSearch())depth=Infinity;paint()},150);
    };
    function treeSearch(){return cfg().groups.includes('tree')&&prefs.filters.q?.trim()}
    host.onchange=e=>{
      const t=e.target,a=t.dataset;
      if('preset'in a){
        if(prefs.i===+t.value||!views[+t.value])return;
        clearTimeout(timer);prefs.i=+t.value;reset();save();
        if(treeSearch())depth=Infinity;
        $('.fc-scroll').scrollTo?.(0,0);
        paint();return;
      }
      if('scope'in a&&scopes.some(([id])=>id===t.value)){scope=t.value;load()}
      if(a.filter){prefs.filters[a.filter]=t.value;save();reset();if(treeSearch())depth=Infinity;paint()}
      if('sort'in a)draft.sort=t.value;
      if('dir'in a)draft.direction=t.value;
      if('mode'in a)draft.mode=t.value;
      if(a.epicPart){
        const selected=[...host.querySelectorAll('[data-epic-part]:checked')].map(x=>x.dataset.epicPart);
        if(!selected.length){t.checked=true;return}
        draft.epicParts=selected;
      }
      if(a.badge)draft[a.badge]=t.checked;
      if('sum'in a){draft.sumPoints=t.checked;settings('fields');$('[data-sum]').focus({preventScroll:true})}
      if('source'in a)draft.pointSource=t.value;
      if('add'in a&&t.value){
        const arr=draft.groups;
        arr.splice(arr.includes('tree')?arr.length-1:arr.length,0,t.value);settings();$('[data-add]').focus();
      }
      if(a.list){
        const arr=draft[a.list],k=t.value;
        if(t.checked)arr.splice(arr.includes('tree')?arr.length-1:arr.length,0,k);
        else arr.splice(arr.indexOf(k),1);
        const y=$('.fc-list').scrollTop;settings(a.list);$('.fc-list').scrollTop=y;
        $('input[value="'+k+'"]')?.focus({preventScroll:true});
      }
    };
    host.onpointerdown=e=>{
      const grip=e.target,k=grip.dataset.resize;if(!k||e.button!==0)return;
      const x=e.clientX,w=size(k),scale=cfg().mode==='scroll'?1:fields().reduce((s,id)=>s+size(id),0)/$('table').offsetWidth;
      grip.setPointerCapture(e.pointerId);
      grip.onpointermove=ev=>resize(k,w,(ev.clientX-x)*scale);
      grip.onlostpointercapture=()=>{grip.onpointermove=null;save()};
    };
    host.onkeydown=host.ondblclick=e=>{
      const k=e.target.dataset.resize;if(!k)return;
      if(e.type==='dblclick'||e.key==='Home'){delete cfg().widths[k];widths()}
      else if(['ArrowRight','ArrowLeft'].includes(e.key))resize(k,size(k),e.key==='ArrowRight'?8:-8);
      else return;
      e.preventDefault();e.stopPropagation();save();
    };
    scope=null;
    const icons=['<path d="M6 4v16l13-8Z" fill="currentColor" stroke="none"/>','<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"/>','<path d="M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v5H3zM14 15h7v5h-7z"/>'];
    const notes=['Только задачи из текущих спринтов','Текущая работа и планы команды','Все задачи FCRM, включая завершённые спринты'];
    host.innerHTML='<section class="fc-start" aria-labelledby="fc-start-title"><h2 id="fc-start-title">Какие задачи загрузить?</h2>'+
      scopes.map(([id,label],i)=>'<button data-start-scope="'+id+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" aria-hidden="true">'+icons[i]+'</svg><span><strong>'+label+'</strong><small>'+notes[i]+'</small></span><span aria-hidden="true">›</span></button>').join('')+
      '<p>Выбор можно изменить в поле «Данные» над таблицей.</p></section>';
  }
  if(typeof window!=='undefined')window.addEventListener('storage',e=>{
    if(e.key!==key||!e.newValue||!host?.isConnected)return;
    const next=JSON.parse(e.newValue);if(next?.items?.length!==views.length)return;
    prefs.items=next.items;
    if(!scope)return;
    if(draft){conflict=true;settings();return}
    prefs.filters=next.filters||prefs.filters;
    if(stage<0)shell();
  });
  return {mount,leave(){draft=null;clearTimeout(timer);controller?.abort();$('dialog')?.close()}};
}
