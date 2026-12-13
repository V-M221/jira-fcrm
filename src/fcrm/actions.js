// Render text through escaped tokens. Never insert HTML returned by Jira or a model.
function fcrmWiki(source){
  const blocks=[];
  let text=source.replace(/\r\n/g,'\n').replace(/^\x60{3}([^\n]*)\n([\s\S]*?)^\x60{3}\s*$/gm,(_,lang,code)=>{
    const syntax=/^[\w+-]{1,24}$/.test(lang)?':'+lang:'';
    return '\u0001'+(blocks.push('{code'+syntax+'}\n'+code+'{code}')-1)+'\u0002';
  });
  const lines=text.split('\n');
  return lines.map((line,i)=>{
    const divider=x=>/^\s*\|?[\s:|-]+\|?\s*$/.test(x||'')&&/---/.test(x);
    if(divider(line)&&lines[i-1]?.includes('|'))return null;
    if(line.includes('|')&&divider(lines[i+1]))line='||'+line.trim().replace(/^\||\|$/g,'').split('|').join('||')+'||';
    return line.replace(/^(#{1,6})\s+/,(_,s)=>'h'+s.length+'. ')
      .replace(/^(\s*)[-+*]\s+/,(_,s)=>'*'.repeat(1+Math.floor(s.length/2))+' ')
      .replace(/^(\s*)\d+\.\s+/,(_,s)=>'#'.repeat(1+Math.floor(s.length/2))+' ')
      .replace(/^> /,'bq. ').replace(/!\[([^\]]*)\]\((https?:\/\/[^)]+)\)/g,'!$2!')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,'[$1|$2]')
      .replace(/\x60([^\x60]+)\x60|\*\*(.+?)\*\*|__(.+?)__|\*([^*\s][^*]*?)\*|~~(.+?)~~/g,
        (_,code,bold,alt,italic,strike)=>code?'{{'+code+'}}':italic?'_'+italic+'_':strike?'-'+strike+'-':'*'+(bold||alt)+'*');
  }).filter(x=>x!==null).join('\n').replace(/\u0001(\d+)\u0002/g,(_,i)=>blocks[i]||'');
}
function fcrmPreview(value,esc){
  if(!value)return 'Нет описания';
  if(typeof value!=='string')return 'Формат описания доступен в Jira';
  const inline=s=>s.split(/(\{\{[^}\n]+\}\}|\[[^\]\n]+\]|!https?:\/\/[^!\s]+!|https?:\/\/[^\s<>]+)/g).map((part,i)=>{
    if(!(i%2))return esc(part).replace(/\*([^*]+)\*/g,'<b>$1</b>').replace(/(^|[\s(])_(\S(?:.*?\S)?)_(?=$|[\s.,;:!?)])/g,'$1<i>$2</i>')
      .replace(/(^|\s)-(\S[^-]*?)-(?=\s|$)/g,'$1<del>$2</del>').replace(/\+([^+]+)\+/g,'<u>$1</u>')
      .replace(/\{color:(#[a-f0-9]{6})\}/gi,'<span class="fc-wiki-color" style="--wiki-color:$1">').replace(/\{color\}/gi,'</span>');
    if(part.startsWith('{{'))return '<code>'+esc(part.slice(2,-2))+'</code>';
    const mention=part.match(/^\[~([^\s\]|]+)\]$/);
    if(mention)return '<span class="fc-mention">@'+esc(mention[1])+'</span>';
    const pieces=part.startsWith('http')?[part]:part.slice(1,-1).split('|'),url=pieces.at(-1);
    if(!/^https?:\/\/[^\s]+$/i.test(url))return esc(part);
    return '<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(pieces[0])+'</a>';
  }).join('');
  return value.replace(/\r\n/g,'\n').split(/\{(?:code|noformat)(?::[^}\n]*)?\}/i).map((chunk,i)=>{
    if(i%2)return '<pre><code>'+esc(chunk)+'</code></pre>';
    const out=[];let table=false,quote=false,n=0;
    for(const l of chunk.split('\n')){
      if(/^\|.*\|\s*$/.test(l)){
        if(!table)out.push('<div class="fc-doc-grid"><table>');table=true;
        const head=l.startsWith('||'),tag=head?'th':'td',sep=head?'||':'|';
        out.push('<tr>'+l.trim().slice(sep.length,-sep.length).split(sep).map(x=>'<'+tag+'>'+inline(x.trim())+'</'+tag+'>').join('')+'</tr>');continue;
      }
      if(table){out.push('</table></div>');table=false}
      if(l.trim()==='{quote}'){out.push(quote?'</blockquote>':'<blockquote>');quote=!quote;continue}
      const h=l.match(/^h([1-6])\. (.*)/),list=l.match(/^([*#]+) (.*)/);
      if(!list)n=0;
      if(h)out.push('<h'+h[1]+'>'+inline(h[2])+'</h'+h[1]+'>');
      else if(list)out.push('<div style="padding-left:'+Math.min(96,(list[1].length-1)*16)+'px">'+(list[1].endsWith('#')?++n+'. ':'• ')+inline(list[2])+'</div>');
      else if(l.startsWith('bq. '))out.push('<blockquote>'+inline(l.slice(4))+'</blockquote>');
      else if(/^---+$/.test(l))out.push('<hr>');
      else out.push('<div>'+(inline(l)||'<br>')+'</div>');
    }
    return out.join('')+(table?'</table></div>':'')+(quote?'</blockquote>':'');
  }).join('');
}
function fcrmFormatting(area,format){
  const bar=document.createElement('div');bar.className='fc-format';area.before(bar);
  for(const [caption,title,jira,md] of [
    ['H','Заголовок',['h2. ',''],['## ','']],['Ж','Жирный',['*','*'],['**','**']],['К','Курсив',['_','_']],
    ['•','Список',['* ',''],['- ','']],['1.','Нумерация',['# ',''],['1. ','']],['❯','Цитата',['bq. ',''],['> ','']],
    ['<>','Код',['{code}\n','\n{code}'],['\x60\x60\x60\n','\n\x60\x60\x60']],
    ['↗','Ссылка',['[','|https://]'],['[','](https://)']],['▦','Таблица',['||А||Б||\n|','| |'],['| А | Б |\n|---|---|\n|','| |']]
  ]){
    const b=document.createElement('button');b.type='button';b.textContent=caption;b.title=title;b.setAttribute('aria-label',title);
    b.onclick=()=>{const [start,end]=format.selectedIndex&&md?md:jira;
      const a=area.selectionStart,z=area.selectionEnd;
      area.setRangeText(start+area.value.slice(a,z)+end,a,z,'end');area.focus();
      area.setSelectionRange(a+start.length,z+start.length);area.dispatchEvent(new Event('input',{bubbles:true}))};
    bar.append(b);
  }
}
function fcrmUrl(raw){
  try{const u=new URL(raw);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:''}catch{return ''}
}
function fcrmMessage(message){
  return new Promise((resolve,reject)=>{
    if(!globalThis.chrome?.runtime?.sendMessage)return reject(Error('Доступно в расширении FCRM'));
    let ended=false;
    const finish=res=>{
      if(ended)return;ended=true;clearTimeout(timer);
      if(!res||res.ok===false)reject(Error(res?.error||'Расширение не ответило. Перезапустите его.'));else resolve(res);
    };
    const timer=setTimeout(()=>finish({ok:false,error:'Истекло время ожидания. Проверьте результат перед повтором.'}),message.channel||message.mode==='search_fcrm'?285000:180000);
    try{
      const answer=chrome.runtime.sendMessage(message,res=>finish(chrome.runtime.lastError?null:res));
      answer?.then?.(finish,()=>finish(null));
    }catch{finish(null)}
  });
}
const fcrmAIHistory=new Map();
function fcrmChannels(){
  const defaults=['bank-crm-dev','cs_incident_techsup','crmcs','quality_cs','bank_cs_team','bank_cs_team_public','crm_bo_team_public','crm_bo_team_dev','crm_dev_team','bank_crm_core_team','trs','ob_trs_public','cs_fcrm_changes','crm-vs-srm','tmp_db2c','case-study','case-study-b2b','suppproduct_b2c','bi-weekly--support'].map(x=>'https://chatzone.o3t.ru/ozon/channels/'+x);
  try{return JSON.parse(localStorage.getItem('fcrm.channels'))||defaults}catch{return defaults}
}
async function fcrmCatalog(get,kind){
  if(kind==='component'){
    const list=await get('/rest/api/2/project/FCRM/components');
    return {components:list.filter(fcVisibleComponent).slice(0,120).map(c=>({id:String(c.id),name:c.name})),catalogCoverage:list.length>120?'partial':'checked'};
  }
  const jql='project = FCRM AND labels = fcrm_umb_epic AND statusCategory != Done ORDER BY updated DESC';
  const data=await get('/rest/api/2/search?'+new URLSearchParams({jql,fields:'summary,components,description',maxResults:40}));
  return {themes:data.issues.filter(x=>!/(^|\s)веха\b/i.test(x.fields.summary)).map(x=>({key:x.key,title:x.fields.summary,description:String(x.fields.description||'').slice(0,1300)})),catalogCoverage:data.total>40?'partial':'checked'};
}
function fcrmAIResults(data,esc){
  const items=data.items||[];
  const state=data.state||data.coverage;
  const note=[state==='partial'?'Проверена часть данных':state==='unavailable'?'Проверка недоступна':'',data.reason,data.message,...(data.errors||[])].filter(Boolean).join(' · ');
  return (note?'<p>'+esc(note)+'</p>':'')+items.map(x=>{
    const url=/^[A-Z][A-Z0-9_]*-\d+$/.test(x.key)?'https://jit.o3.ru/browse/'+x.key:fcrmUrl(x.url);
    const label=[x.key,x.title||x.summary||x.text].filter(Boolean).join(' · ');
    return '<article>'+(url?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(label)+'</a>':esc(label))+'<p>'+esc(x.reason||x.matchReason||'')+'</p></article>';
  }).join('')+(!items.length&&!note?'Совпадений нет':'');
}
function mountIssueActions({avatar,typeIcon,loginControl,lookup,linkFields,normalizeLink,box,issue,r,esc,options,section,btn,statusTone,request,reload,busy,markDraft}){
  const k=issue.key,api='/rest/api/2/',path=api+'issue/'+k;
  const $=s=>box.querySelector(s),button=(op,label,attrs='')=>'<button data-action="'+op+'" '+attrs+'>'+esc(label)+'</button>';
  const safeId=x=>/^\d+$/.test(String(x||''));
  const parse=f=>(f.issuelinks||[]).flatMap(l=>{
    const ref=l.inwardIssue||l.outwardIssue;
    if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(ref?.key))return [];
    const direction=l.inwardIssue?'inward':'outward';
    return [{id:String(l.id||''),key:ref.key,task:ref.fields?.summary||'',direction,relation:l.type?.[direction]||l.type?.name||'Связь',name:l.type?.name,typeId:l.type?.id,status:ref.fields?.status?.name||'',category:ref.fields?.status?.statusCategory?.key}];
  });
  const links=parse(issue.fields),groups=new Map([['Задача проекта',[]],['В проекте',[]],['Другие связи',[]]]);
  for(const l of links)groups.get(/^(задача проекта|project task)$/i.test(l.relation)?'Задача проекта':/^(в проекте|in project)$/i.test(l.relation)?'В проекте':'Другие связи').push(l);
  const channels=fcrmChannels(),histories=fcrmAIHistory.get(k)||{jira:[],chat:[]};
  fcrmAIHistory.set(k,histories);
  const searchResults='<div class="fc-ai-status" role="status"></div><div class="fc-history"></div>'+button('clear-history','Очистить историю','hidden')+'</details>';
  function relationButtons(l,web=false){
    if(!safeId(l.id))return '';
    const icon=(action,label,path)=>'<button type="button" data-action="'+action+'" data-ref="'+l.id+'" title="'+label+'" aria-label="'+label+' · '+esc(web?l.object.title||l.object.url:l.key)+'"><svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg></button>';
    return '<span class="fc-link-tools">'+icon(web?'web':'change',web?'Изменить веб-ссылку':'Изменить связь','M4 16L17 3Q18 2 19 3L21 5Q22 6 21 7L8 20L3 21Z M15 5L19 9')+
      icon(web?'dropweb':'delete',web?'Удалить веб-ссылку':'Удалить связь','M3 6H21M9 6V3H15V6M5 6L6 21H18L19 6M10 10V17M14 10V17')+'</span>';
  }
  function peer(l,t,finished){
    const status=t?.status||l.status;
    const edit=(field,label,value)=>{
      const icon=field==='priority'&&value?jiraPriorityService.icon(value):'';
      return '<button data-op="linked" class="fc-linked-edit" data-id="'+esc(l.key)+'" data-field="'+field+'" title="'+label+' · '+esc(l.key)+'">'+icon+esc(value||label)+'</button>';
    };
    const fallback=finished?'Недоступно':'Загрузка…';
    const meta='<div class="fc-related-fields">'+
      '<span>Компонент</span>'+edit('component','Компонент',t?.component||fallback)+
      '<span>Спринт</span>'+edit('sprint','Спринт',t?.sprint||fallback)+'</div>';
    return '<div class="fc-peer-head">'+btn('linked',l.key+' · '+(t?.task||l.task||''),'class="fc-link-row" data-state="'+statusTone(t||l)+'" data-id="'+l.key+'"')+
      (status?'<em class="'+statusTone(t||l)+'">'+esc(status)+'</em>':'')+relationButtons(l)+'</div>'+
      '<div class="fc-peer-info">'+(t?.type?typeIcon(t.type)+esc(t.type):'')+edit('priority','Приоритет',t?.priority)+edit('points','Стори-пойнты',t?.points!=null?t.points+' SP':'—')+
      (t?.epic?btn('linked',t.epic,'data-id="'+esc(t.epic)+'" title="Открыть эпик"'):'')+(t?.owner?'<span class="fc-user"><span title="Исполнитель">'+esc(t.owner===t.ownerLogin?'Исполнитель':t.owner)+'</span>'+loginControl(t.ownerLogin)+'</span>':'')+'</div>'+meta;
  }
  async function loadPeers(){
    const keys=[...new Set(links.map(l=>l.key))];
    for(let i=0;i<keys.length&&box.isConnected;i+=40){
      const batch=keys.slice(i,i+40),found=new Map();
      try{
        const result=await request(api+'search?'+new URLSearchParams({jql:'key in ('+batch.join(',')+')',fields:linkFields,maxResults:40}));
        for(const x of result.issues||[])if(batch.includes(x.key)&&x.fields)found.set(x.key,normalizeLink(x));
      }catch{}
      if(!box.isConnected)return;
      for(const key of batch){
        
        for(const node of box.querySelectorAll('[data-peer="'+key+'"] .fc-peer')){
          node.innerHTML=peer(links[Number(node.dataset.linkIndex)],found.get(key)||lookup(key),true);
        }
      }
    }
  }
  function groupRows(list){
    const projects=new Map();
    for(const l of list){const p=l.key.split('-')[0];if(!projects.has(p))projects.set(p,[]);projects.get(p).push(l)}
    return [...projects].map(([p,items])=>'<h4>'+btn('project',p+' · '+items.length,'aria-expanded="true"')+'</h4><div>'+items.map(l=>{
      const t=lookup(l.key);
      const relation=groups.get('Другие связи').includes(l)?'<small>'+esc(l.relation)+'</small>':'';
      return '<div class="fc-rel" data-peer="'+l.key+'"><div class="fc-peer" data-link-index="'+links.indexOf(l)+'">'+peer(l,t,false)+'</div>'+relation+'</div>';
    }).join('')+'</div>').join('')||'<p>Нет связей</p>';
  }
  const creation=/^FCRM-\d+$/.test(k)?'<div class="fc-tools fc-create-dev">'+
    [['OB','Бэкенд'],['OBFRONT','Фронтенд'],['FTD','Дизайн']].map(([project,label])=>
      btn('development','+ '+label,'data-id="'+project+'" title="Создать задачу '+project+'"')).join('')+'</div>':'';
  box.innerHTML='<details data-comments><summary>Комментарии</summary><div class="fc-comments"></div></details>'+
    '<section class="fc-links" aria-label="Связи"><header><h3>Связи</h3><div class="fc-tools">'+button('new','+ Связь')+button('web','+ Веб-ссылка')+'</div></header>'+
    '<div class="fc-operation"></div><div class="fc-feedback" role="status"></div>'+
    [...groups].map(([title,list])=>section(title+' · '+list.length,(title==='В проекте'?creation:'')+groupRows(list))).join('')+
    '<details data-web><summary>Веб-ссылки</summary><div class="fc-web"></div></details></section>'+
    '<details data-ai="jira"><summary>Дубли FCRM</summary><div class="fc-tools">'+button('duplicates','Проверить дубли')+button('clear-history','Очистить историю','hidden')+'</div><div class="fc-ai-status" role="status"></div><div class="fc-history"></div></details>'+
    '<details data-ai="chat"><summary>Поиск в chatZone</summary><div class="fc-choose"><p>Последние 30 дней. Выберите каналы и расположите их в порядке поиска. Поиск пройдёт автоматически по очереди.</p>'+
    '<div class="fc-channels"></div><textarea data-extra rows="2" placeholder="Дополнительные ссылки на каналы, каждая с новой строки"></textarea></div><div class="fc-steps"></div>'+
    searchResults;
  void loadPeers();
  const form=$('.fc-operation'),feedback=$('.fc-feedback');
  let remotes=[],locked=false,sequence=0;
  const comments=$('[data-comments]'),commentRows=new Map();
  let offset=0,version=0,loading=false;
  async function loadComments(countOnly=false){
    if(loading&&!countOnly)return;
    const token=++version,node=$('.fc-comments');
    if(!countOnly){loading=true;node.querySelector('button')?.remove();node.insertAdjacentHTML('beforeend','<div class="fc-skeleton"></div>')}
    let more='',error=false;
    try{
      const data=await request(path+'/comment?startAt='+offset+'&maxResults='+(countOnly?1:20)+'&orderBy=-created');
      if(token!==version||!box.isConnected)return;
      if(!Array.isArray(data.comments)||!Number.isInteger(data.total)||(data.startAt??offset)!==offset||(!data.comments.length&&offset<data.total))throw Error();
      comments.querySelector('summary').textContent='Комментарии · '+data.total;
      if(countOnly)return;
      for(const row of data.comments)commentRows.set(row.id,row);
      offset+=data.comments.length;
      more=offset<data.total?'Показать ещё':'';
    }catch{error=true;more='Повторить'}
    if(countOnly||token!==version||!box.isConnected)return;
    loading=false;
    node.innerHTML=[...commentRows.values()].map(row=>{
      const a=row.author||{},owner=a.displayName||a.name||'Нет автора';
      const date=new Date(row.created);
      return '<article><div class="fc-tools">'+avatar({owner,avatar:a.avatarUrls?.['24x24']||a.avatarUrls?.['48x48']})+esc(owner)+'<small>'+esc(isNaN(date)?'':date.toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}))+'</small></div><div class="fc-comment-body">'+(row.body?fcrmPreview(row.body,esc):'')+'</div></article>';
    }).join('')+(error?'<p role="alert">Не удалось загрузить комментарии Jira.</p>':offset?'':'Комментариев пока нет.')+(more?'<button type="button">'+more+'</button>':'');
    if(more)node.querySelector('button').onclick=()=>loadComments();
  }
  comments.ontoggle=()=>{if(comments.open&&!offset)loadComments()};
  void loadComments(true);
  const state=histories.chat.search??={selected:new Set(),queue:[],index:0};
  const list=$('.fc-channels'),controls=$('.fc-steps'),channelName=url=>url.split('/').pop();
  let drag=-1;
  function move(from,to){
    if(state.queue.length||from<0||to<0||to>=channels.length)return;
    channels.splice(to,0,channels.splice(from,1)[0]);
    localStorage.setItem('fcrm.channels',JSON.stringify(channels));drawChannels();
  }
  function drawChannels(){
    const y=list.scrollTop;
    list.innerHTML=channels.map((url,i)=>'<div draggable="true" data-row="'+i+'">⠿<label><input type="checkbox" '+(state.selected.has(url)?'checked':'')+'>'+esc(channelName(url))+'</label>'+
      '<button aria-label="Канал выше" '+(!i?'disabled':'')+'>↑</button><button aria-label="Канал ниже" '+(i===channels.length-1?'disabled':'')+'>↓</button><button aria-label="Убрать канал">×</button></div>').join('');
    list.scrollTop=y;
    [...list.children].forEach((row,i)=>{
      row.querySelector('input').onchange=e=>{state.selected[e.target.checked?'add':'delete'](channels[i]);steps()};
      row.ondragstart=()=>drag=i;row.ondragend=()=>drag=-1;
      row.ondragover=e=>e.preventDefault();row.ondrop=e=>{e.preventDefault();move(drag,i);drag=-1};
      const [up,down,del]=row.querySelectorAll('button');
      up.onclick=()=>move(i,i-1);down.onclick=()=>move(i,i+1);
      del.onclick=()=>{state.selected.delete(channels[i]);channels.splice(i,1);localStorage.setItem('fcrm.channels',JSON.stringify(channels));drawChannels()};
    });
    steps();
  }
  function steps(){
    const n=state.queue.length,i=state.index;
    $('.fc-choose').hidden=!!n;
    const draft=$('[data-question]')?.value;
    controls.innerHTML=n?'<strong>Канал '+(i+1)+' из '+n+' · '+esc(channelName(state.queue[i]))+'</strong>'+
      '<textarea data-question rows="2" placeholder="Уточнение по текущему каналу"></textarea><div class="fc-tools">'+button('refine','Уточнить')+
      button('reset','Изменить каналы')+'</div>':
      button('threads','Найти обсуждения · '+channels.filter(c=>state.selected.has(c)).length);
    if(draft&&n)$('[data-question]').value=draft;
    controls.inert=!!histories.chat.pending;
  }
  function outcome(x){
    const sentences=(v,n)=>Array.from(new Intl.Segmenter('ru',{granularity:'sentence'}).segment(v||'')).slice(0,n).map(s=>s.segment).join('').trim();
    const jira=!!x.key,href=jira?'https://jit.o3.ru/browse/'+x.key:fcrmUrl(x.url);
    const title=(jira?x.key+' · ':'')+(x.title||'Обсуждение в chatZone');
    const confidence=({high:'высокая',medium:'средняя',low:'низкая',confirmed:'подтверждено Jira'})[x.confidence]||'нет оценки';
    const linked=jira?links.some(l=>l.key===x.key)||x.confirmed:remotes.some(l=>l.object?.url===href);
    const evidence=fcrmUrl(x.evidence?.[0]?.url||'');
    const meta=jira?[x.kind==='duplicate'?'Возможный дубль':'Связанная задача',x.status]:[x.matchType==='same_problem'?'Та же проблема':'Связанное обсуждение',x.channel,x.date?new Date(x.date).toLocaleString('ru-RU'):null];
    const svg=path=>'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
    const open=evidence?'<a class="fc-hit-action" target="_blank" rel="noopener noreferrer" title="Открыть сообщение" aria-label="Открыть сообщение" href="'+esc(evidence)+'">'+svg('M14 3h7v7M21 3L10 14M10 5H4v15h15v-6')+'</a>':'';
    const link=linked?'<span>Уже связано</span>':'<button class="fc-hit-action" title="Связать" aria-label="Связать" data-action="'+(jira?'new':'web')+'" data-target="'+esc(x.key||href)+'" data-caption="'+esc(title)+'">'+svg('M10 13a5 5 0 0 0 7 .5l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-4 4a5 5 0 0 0 7 7l2-2')+'</button>';
    return '<article><div class="fc-hit"><a target="_blank" rel="noopener noreferrer" href="'+esc(href)+'">'+esc(title)+'</a><div>'+open+link+'</div></div>'+
      '<div class="fc-hit-meta"><strong data-confidence="'+esc(x.confidence||'')+'">Уверенность · '+esc(confidence)+'</strong><small>'+esc(meta.filter(Boolean).join(' · '))+'</small></div>'+
      (x.flags?.length?'<div class="fc-search-flags">'+esc(x.flags.join(' · '))+'</div>':'')+
      '<div>'+esc(sentences(x.summary,3)||'Резюме недоступно')+'</div><p><b>Почему подходит</b> · '+esc(sentences(x.reason,2)||'Нет объяснения')+'</p></article>';
  }
  function duplicateResult(result,index){
    const state=result.coverage||result.state,search=result.candidateSearch;
    const items=result.items||[],previous=result.previous||[];
    const stats=[];
    if(Number.isInteger(search?.loaded))stats.push('Кандидатов Jira · '+search.loaded);
    if(Number.isInteger(result.checked))stats.push('Проверено · '+result.checked);
    stats.push('Совпадений · '+items.length);
    const link=/^https:\/\/jit\.o3\.ru\/issues\/\?jql=/.test(search?.url)?
      '<a target="_blank" rel="noopener" href="'+esc(search.url)+'">Уточнить запрос в Jira ↗</a>':'';
    const reason=[result.reason,...(result.errors||[])].filter(Boolean).join(' ');
    const note=state==='unavailable'?'Проверка не завершена.':
      state==='partial'?(items.length?'Проверены не все кандидаты.':'В проверенной части совпадений нет. Проверены не все кандидаты.'):
      !items.length?'Среди проверенных задач совпадений нет.':'';
    const html='<div class="fc-ai-result"><div class="fc-tools"><small>'+stats.join('　')+'</small>'+link+'</div>'+
      (result.repeated?'<small>Выполнена повторная проверка</small>':'')+
      (note||reason?'<p>'+esc([note,reason].filter(Boolean).join(' '))+'</p>':'')+items.map(outcome).join('')+
      (previous.length?'<h4>Найдены ранее · '+previous.length+'</h4>'+previous.map(outcome).join(''):'')+'</div>';
    return index?'<details><summary>Предыдущая проверка · '+items.length+'</summary>'+html+'</details>':html;
  }
  async function checkDuplicates(history,refresh){
    const run=async()=>{
      try{
        const response=await fcrmMessage({type:'o3ds:chat',mode:'search_fcrm',issueKey:k,approvedDescription:'{}'});
        const data=JSON.parse(response.text);
        if(!Array.isArray(data?.items))throw Error('Не удалось прочитать список совпадений.');
        return data;
      }catch(e){return {coverage:'unavailable',reason:e.message,items:[]}}
    };
    const first=await run();
    let result=first;
    if((first.coverage||first.state)==='partial'&&!first.restarted){
      history.loading='Проверены не все кандидаты. Повторяем поиск…';refresh();
      result=await run();
      result.repeated=true;
      result.candidateSearch??=first.candidateSearch;
    }
    const seen=new Set(result.items.map(x=>x.key));
    const earlier=result===first?[]:[...first.items];
    if(['partial','unavailable'].includes(result.coverage||result.state)){
      const last=history.at(-1)?.result;
      earlier.push(...(last?.items||[]),...(last?.previous||[]));
    }
    result.previous=earlier.filter(x=>!seen.has(x.key)&&seen.add(x.key));
    return result;
  }
  function drawHistory(kind){
    if(!kind){drawHistory('jira');drawHistory('chat');return}
    const panel=$('[data-ai='+kind+']'),history=histories[kind];
    const status=panel.querySelector('.fc-ai-status');
    status.replaceChildren();
    if(history.pending){
      const bar=document.createElement('progress');
      bar.setAttribute('aria-label',history.loading);
      status.append(history.loading,bar);
    }
    panel.querySelector('[data-action=clear-history]').disabled=!!history.pending;
    panel.querySelector('[data-action=clear-history]').hidden=!history.length;
    if(kind==='jira'){
      const run=panel.querySelector('[data-action=duplicates]');
      run.textContent=history.length?'Повторить проверку':'Проверить дубли';
      run.disabled=!!history.pending;
      panel.querySelector('.fc-history').innerHTML=history.slice().reverse().map((h,i)=>duplicateResult(h.result,i)).join('');
      return;
    }
    panel.querySelector('.fc-history').innerHTML=history.slice().reverse().map((h,i)=>{
      const result=h.result,items=result.items||[],extra=result.additional||[];
      const note=fcrmAIResults({...result,items:[],state:extra.length?'checked':result.state},esc)
        .replace(/^Совпадений нет$/,items.length||extra.length?'':'Совпадений нет');
      const tally=extra.length?'<p>В канале за 30 дней · '+items.length+' &nbsp; Дополнительно · '+extra.length+'</p>':'';
      const more=extra.length?'<section class="fc-extra-threads"><strong>Другие треды из ответа DeepSeek</strong>'+extra.map(outcome).join('')+'</section>':'';
      const retry=h.channel&&['partial','unavailable'].includes(result.state)?button('retry-channel','Повторить поиск','data-index="'+(history.length-i-1)+'"'):'';
      return '<div class="fc-ai-result"><strong>'+esc(h.title)+'</strong>'+tally+note+items.map(outcome).join('')+more+retry+'</div>';
    }).join('');
  }
  drawChannels();drawHistory();
  histories.view=new WeakRef(box);
  box.addEventListener('fcrm-search-ready',({detail:kind})=>{
    if(!box.isConnected)return;
    if(kind==='chat')drawChannels();
    drawHistory(kind);

  });
  // Deduplicate repeated web links while this card is open.
  const summaries=new Map();
  async function summarize(node,url){
    let job=summaries.get(url);
    if(!job){
      const requestId=crypto.randomUUID();
      job={requestId,promise:fcrmMessage({type:'fcrm:summarize',url,issueKey:k,requestId})};
      summaries.set(url,job);
    }
    node.innerHTML='<div class="fc-summary-stage" role="status">Читаем тред chatZone…</div><progress aria-label="Подготовка резюме" max="3" value="0.35"></progress><div class="fc-skeleton"></div><div class="fc-skeleton"></div><div class="fc-skeleton"></div>';
    node.setAttribute('aria-busy','true');
    const timer=setInterval(async()=>{
      if(!node.isConnected){clearInterval(timer);return}
      try{
        const {phase}=await fcrmMessage({type:'o3ds:thread-status',requestId:job.requestId});
        const progress=node.querySelector('progress');
        if(!progress||!phase)return;
        progress.value=phase==='people'?2:phase==='summary'?1:0.35;
        node.firstElementChild.textContent=phase==='people'?'Уточняем имена участников…':phase==='summary'?'DeepSeek готовит резюме…':'Читаем тред chatZone…';
      }catch{}
    },1000);
    try{
      const data=await job.promise;
      if(!data.summary||!Array.isArray(data.people))throw Error('Не удалось получить резюме.');
      node.innerHTML='<strong>Кратко · DeepSeek</strong><p>'+esc(data.summary)+'</p><div class="fc-authors">Основные участники · '+esc(data.people.join(', ')||'Нет данных')+(data.people.length&&data.missing?' · Часть имён недоступна':'')+'</div>';
    }catch(error){
      if(summaries.get(url)===job)summaries.delete(url);
      node.innerHTML='<span>'+esc(error.message)+'</span> <button type="button">Повторить</button>';
      node.querySelector('button').onclick=()=>summarize(node,url);
    }finally{clearInterval(timer);node.removeAttribute('aria-busy')}
  }
  let webRevision=0;
  async function webList(){
    const token=++webRevision;
    const node=$('.fc-web');node.innerHTML='<div class="fc-skeleton" aria-label="Загружаем веб-ссылки"></div>';
    try{
      const links=await request(path+'/remotelink');
      if(!node.isConnected||webRevision!==token)return;
      remotes=links;drawHistory();
      node.innerHTML=remotes.map(x=>{
        const url=fcrmUrl(x.object?.url);if(!url||!safeId(x.id))return '';
        const u=new URL(url);
        const thread=u.origin==='https://chatzone.o3t.ru'&&/^\/(?:[^/]+\/)*pl\/[a-z0-9]{26}\/?$/.test(u.pathname);
        return '<div class="fc-rel"><div class="fc-peer-head"><a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(x.object.title||url)+'</a>'+
          (x.application?.type?'':relationButtons(x,true))+'</div>'+
          (thread?'<div class="fc-thread-summary" data-thread-url="'+esc(u.origin+u.pathname.replace(/\/$/,''))+'"></div>':'')+'</div>';
      }).join('')||'Нет веб-ссылок';
      const queue=[...node.querySelectorAll('[data-thread-url]')];
      for(const row of queue)row.innerHTML='<div class="fc-skeleton" aria-label="Ожидает загрузки"></div>';
      async function run(){
        while(queue.length&&token===webRevision&&node.isConnected&&$('[data-web]').open){
          const row=queue.shift();await summarize(row,row.dataset.threadUrl);
        }
      }
      void run();void run();
    }catch(e){if(token===webRevision)node.textContent=e.message}
  }
  $('[data-web]').ontoggle=()=>{if($('[data-web]').open)webList()};
  function show(html){
    form.innerHTML=html;form.hidden=!html;markDraft(false);
    if(html)form.scrollIntoView({block:'nearest'});
  }
  show('');
  const actions=label=>'<div class="fc-tools">'+button('cancel','Отмена')+button('submit',label,'class="fc-primary"')+'</div>';
  let submit;
  const same=(a,b)=>a.key===b.key&&a.direction===b.direction&&a.name===b.name;
  async function freshLinks(){
    const x=await request(path+'?fields=issuelinks');
    if(x.key!==k||!Array.isArray(x.fields?.issuelinks))throw Error('Не удалось проверить текущие связи');
    return parse(x.fields);
  }
  async function guardTheme(l){
    if(!l||!/^(задача проекта|project task)$/i.test(l.relation)||!l.key.startsWith('FCRM-'))return;
    const target=await request(api+'issue/'+l.key+'?fields=labels');
    if(!Array.isArray(target.fields?.labels)||target.fields.labels.some(x=>x.toLowerCase()==='fcrm_umb_epic'))
      throw Error('Этой связью управляйте в поле «Тематика».');
  }
  async function modify(old,next){
    const snapshot=await freshLinks();
    if(old&&!snapshot.some(l=>l.id===old.id&&same(l,old)))throw Error('Связь изменилась. Обновите карточку.');
    await guardTheme(old);
    if(next){
      if(next.key===k||!(/^[A-Z][A-Z0-9_]*-\d+$/).test(next.key))throw Error('Введите ключ другой задачи');
      await guardTheme(next);
      if(snapshot.some(l=>same(l,next)))throw Error('Такая связь уже существует');
      const inward=next.direction==='inward';
      await request(api+'issueLink','POST',{type:{name:next.name},inwardIssue:{key:inward?next.key:k},outwardIssue:{key:inward?k:next.key}});
      submit=null;
      const verified=await freshLinks();
      if(!verified.some(l=>same(l,next)))throw Error('Обновите карточку. Jira пока не подтвердила добавление.');
      if(old&&!verified.some(l=>l.id===old.id&&same(l,old)))return;
    }
    if(old){
      try{await request(api+'issueLink/'+old.id,'DELETE')}
      catch(e){throw Error((next?'Новая связь создана, прежнюю удалить не удалось. Обновите карточку. ':'')+e.message)}
    }
  }
  async function action(op,id,trigger){
    if(locked)return;
    const old=links.find(x=>x.id===id),web=remotes.find(x=>String(x.id)===id);
    feedback.textContent='';
    sequence++;
    if(op==='cancel'){show('');submit=null;return}
    if(op==='submit'){
      if(!submit)return;
      locked=true;busy(true);form.inert=true;trigger.textContent='Выполняем…';
      try{
        const result=await submit();submit=null;markDraft(false);show('');
        if(result==='web'){$('[data-web]').open=true;await webList()}
        else await reload();
      }finally{locked=false;busy(false);form.inert=false;trigger.textContent='Применить'}
      return;
    }
    if(op==='refresh')return reload();
    const panel=trigger.closest('[data-ai]'),kind=panel?.dataset.ai,history=histories[kind];
    if(op==='clear-history'){if(!history.pending){history.length=0;drawHistory(kind)}return}
    if(op==='reset'){if(!histories.chat.pending){state.queue=[];state.index=0;drawChannels()}return}
    if(['duplicates','threads','refine','retry-channel'].includes(op)){
      if(history.pending)return;
      const node=panel.querySelector('.fc-ai-status'),summary=r.task,description=String(issue.fields.description||'');
      const retry=op==='retry-channel'?history[Number(trigger.dataset.index)]:null;
      const reply=retry?.reply||(op==='refine'?$('[data-question]').value.trim():'');
      if(op==='refine'&&!reply){node.textContent='Введите уточнение';return}
      if(op==='threads'){
        const extra=$('[data-extra]'),urls=extra.value.split(/\s+/).filter(Boolean).map(x=>x.replace(/\/$/,''));
        if(urls.some(x=>!/^https:\/\/chatzone\.o3t?\.ru\/[a-z0-9][a-z0-9_-]{0,63}\/channels\/[a-z0-9][a-z0-9_-]{0,63}$/.test(x))){node.textContent='Проверьте ссылки на каналы chatZone';return}
        for(const url of urls){if(!channels.includes(url))channels.push(url);state.selected.add(url)}
        if(urls.length){localStorage.setItem('fcrm.channels',JSON.stringify(channels));extra.value=''}
        state.queue=channels.filter(x=>state.selected.has(x));state.index=0;
        if(!state.queue.length){node.textContent='Выберите хотя бы один канал';return}
      }
      const refresh=()=>histories.view.deref()?.dispatchEvent(new CustomEvent('fcrm-search-ready',{detail:kind}));
      history.pending=true;
      try{
        do {
          const channel=op==='duplicates'?null:retry?.channel||state.queue[state.index];
          const title=channel?channelName(channel)+(reply?' · '+reply:''):'Дубли FCRM';
          if(channel&&!retry&&$('[data-question]'))$('[data-question]').value='';
          history.loading='Ищем · '+title+'…';
          refresh();
          let result;
          try{
            if(channel){
              result=await fcrmMessage({type:'o3ds:related-discussions',requestId:crypto.randomUUID(),summary,description,channel,reply,historyChannel:channel,
                conversation:history.slice(0,retry?history.indexOf(retry):history.length).filter(x=>x.channel===channel&&x.reply).slice(-4).map(x=>({reply:x.reply}))});
            }else result=await checkDuplicates(history,refresh);
          }catch(e){result={state:'unavailable',reason:e.message,items:[]}}
          const entry={title,result,channel,reply};
          if(retry)history.splice(history.indexOf(retry),1,entry);else history.push(entry);
          if(history.length>50)history.shift();
          if(op!=='threads'||state.index+1>=state.queue.length)break;
          state.index++;
        }while(true);
      }finally{history.pending=false;history.loading='';refresh()}
      return;
    }
    if(op==='web'||op==='dropweb'){
      if(id&&(!web||!safeId(id)))return;
      const url=path+'/remotelink'+(web?'/'+id:'');
      show((op==='web'?'<input type="url" placeholder="https://" value="'+esc(web?.object?.url||'')+'"><input placeholder="Подпись" value="'+esc(web?.object?.title||'')+'">':'Удалить ссылку '+esc(web.object.title)+'?')+actions(op==='web'?'Сохранить':'Удалить'));
      if(trigger.dataset.target){
        $('.fc-operation input').value=trigger.dataset.target;
        $('.fc-operation input:last-of-type').value=trigger.dataset.caption;
      }
      submit=async()=>{
        if(op==='dropweb')await request(url,'DELETE');
        else{
          const href=fcrmUrl($('.fc-operation input').value);if(!href)throw Error('Введите полный адрес http или https');
          if(!web&&trigger.dataset.target&&(await request(url)).some(l=>l.object?.url===href))throw Error('Тред уже связан с задачей');
          await request(url,web?'PUT':'POST',{object:{url:href,title:$('.fc-operation input:last-of-type').value.trim()||href}});
        }
        return 'web';
      };return;
    }
    if(id&&(!old||!safeId(id)))return;
    if(op==='delete'){
      show('Удалить связь «'+esc(old.relation)+'» с '+old.key+'?'+actions('Удалить связь'));
      submit=()=>modify(old,null);return;
    }
    const rev=sequence;
    show('Загружаем типы связей…');submit=null;
    const result=await request(api+'issueLinkType');
    if(rev!==sequence||!box.isConnected)return;
    const types=result.issueLinkTypes.flatMap(t=>['inward','outward'].map(direction=>({direction,name:t.name,relation:t[direction]})));
    const chosen=old?types.findIndex(t=>t.name===old.name&&t.direction===old.direction):-1;
    show((old?'<strong>'+old.key+'</strong>':'<input aria-label="Задача" placeholder="Ключ или ссылка Jira">')+
      '<select aria-label="Тип и направление связи">'+options([['','Выберите направление'],...types.map((x,i)=>[String(i),x.relation+' · '+x.name])],String(chosen))+'</select>'+
      '<p>Смена направления переносит задачу в другой раздел.</p>'+actions(old?'Изменить связь':'Добавить связь'));
    if(!old&&trigger.dataset.target)$('.fc-operation input').value=trigger.dataset.target;
    submit=()=>{
      const v=$('.fc-operation select').value;
      if(!v||!types[v])throw Error('Выберите тип и направление связи');
      const target=old?.key||$('.fc-operation input').value.trim().toUpperCase().replace(/^HTTPS:\/\/JIT\.O3\.RU\/BROWSE\//,'').split(/[?#]/)[0];
      return modify(old,{...types[v],key:target});
    };
  }
  form.oninput=form.onchange=()=>markDraft(true);
  box.addEventListener('click',e=>{
    const b=e.target.closest('button[data-action]');if(!b)return;
    e.stopPropagation();
    action(b.dataset.action,b.dataset.ref,b).catch(e=>{feedback.textContent=e.message;if(!submit)show(button('refresh','Обновить карточку'))});
  });
}
async function createFcrmIssue({host,esc,options,notice,details,onCreated}){
  const dlg=document.createElement('dialog'),api='/rest/api/2/',q=s=>dlg.querySelector(s);
  dlg.className='fc-panel fc-editor fc-create';dlg.setAttribute('aria-label','Создать задачу FCRM');
  dlg.innerHTML='<div class="fc-bar"><strong>Новая задача FCRM</strong><button data-do="close" aria-label="Закрыть">×</button></div><div class="fc-list"><div class="fc-skeleton"></div></div><div role="alert"></div><div class="fc-foot"></div>';
  host.append(dlg);dlg.showModal();
  let dirty=false,locked=false,created='',attempted=false;
  const message=text=>q('[role=alert]').textContent=text;
  function guard(e){if(dirty||locked){e.preventDefault();e.returnValue=''}}
  window.addEventListener('beforeunload',guard);
  dlg.onclose=()=>{window.removeEventListener('beforeunload',guard);dlg.remove()};
  let mode='',confirming=false,previousFocus;
  const list=q('.fc-list'),foot=q('.fc-foot'),title=q('.fc-bar strong');
  list.innerHTML='<h3>Как создать задачу?</h3>'+
    '<button class="fc-mode" data-do="manual"><strong>Вручную</strong><span>Самостоятельно заполнить поля задачи.</span></button>'+
    '<button class="fc-mode" data-do="auto"><strong>Автоматически с DeepSeek</strong><span>Подготовить черновик по задачам Jira или обсуждениям chatZone. Перед созданием вы сможете проверить и изменить текст.</span></button>';
  foot.innerHTML='<button data-do="close">Отмена</button>';
  q('[data-do=manual]').focus();
  dlg.insertAdjacentHTML('beforeend','<div class="fc-discard" role="group" aria-labelledby="fc-delete-title" hidden><strong id="fc-delete-title">Удалить черновик?</strong><p>Введённые данные будут потеряны.</p><button data-do="resume">Продолжить редактирование</button><button data-do="discard">Удалить черновик</button></div>');
  function confirmDiscard(value){
    confirming=value;
    if(value)previousFocus=document.activeElement;
    list.inert=value;foot.hidden=value;q('.fc-bar button').hidden=value;
    q('[role=alert]').hidden=value;q('.fc-discard').hidden=!value;
    if(value)q('[data-do=resume]').focus();
    else previousFocus?.focus();
  }
  function close(){
    if(locked)return;
    if(confirming)return confirmDiscard(false);
    if(!dirty)return dlg.close();
    confirmDiscard(true);
  }
  dlg.oncancel=e=>{e.preventDefault();close()};
  async function get(url){
    const res=await fetch(url,{cache:'no-store',headers:{Accept:'application/json'}});
    if(!res.ok)throw Error('Jira · HTTP '+res.status);return res.json();
  }
  const area=()=>q('[data-body]'),text=()=>q('[data-format]').selectedIndex?fcrmWiki(area().value):area().value;
  const render=()=>q('.fc-description').innerHTML=fcrmPreview(text(),esc);
  dlg.oninput=dlg.onchange=e=>{e.stopPropagation();if(!created){dirty=true;if(area()){render();q('.fc-review').replaceChildren()}}};
  dlg.onclick=async e=>{
    e.stopPropagation();
    const b=e.target.closest('[data-do]');if(!b||locked)return;
    const op=b.dataset.do;
    if(op==='close')return close();
    if(confirming){
      if(op==='discard'){dirty=false;return dlg.close()}
      if(op==='resume')confirmDiscard(false);
      return;
    }
    if(!mode&&op==='auto'){
      if(typeof openFcrmWizard!=='function')return message('Автоматическое создание доступно в расширении FCRM.');
      dlg.close();
      return openFcrmWizard({host,esc,notice,details,onCreated}).catch(e=>notice(e.message));
    }
    if(!mode&&op==='manual'){
      mode=op;title.textContent='Новая задача · Вручную';
      list.innerHTML='<div class="fc-skeleton"></div>';
      return loadForm();
    }
    if(created)return;
    locked=true;message('');q('.fc-list').inert=true;q('.fc-foot').inert=true;
    const caption=b.textContent;b.textContent='Подождите…';
    try{
      const type=q('[data-kind]'),component=q('[data-part]'),summary=q('[data-summary]').value.trim(),description=text().trim();
      const componentName=component.selectedOptions[0]?.textContent,issueTypeName=type.selectedOptions[0]?.textContent;
      if(['duplicates','theme','component'].includes(op)){
        if(!summary)throw Error('Заполните название задачи');
        const catalog=op==='duplicates'?{}:await fcrmCatalog(get,op);
        const result=await fcrmMessage({type:'o3ds:draft-advice',operation:op,summary,description,componentName:component.value?componentName:'',...catalog});
        q('.fc-review').innerHTML=fcrmAIResults(result,esc);
      }else if(op==='create'){
        if(attempted)throw Error('Сначала проверьте, появилась ли задача в Jira.');
        if(!summary||!type.value||!component.value)throw Error('Заполните название, тип и компонент');
        const fields={project:{key:'FCRM'},summary,issuetype:{id:type.value},components:[{id:component.value}],description};
        const meta=await get(api+'issue/createmeta/FCRM/issuetypes/'+encodeURIComponent(type.value)+'?maxResults=1000').catch(async()=>{
          const alt=await get(api+'issue/createmeta?projectKeys=FCRM&issuetypeIds='+encodeURIComponent(type.value)+'&expand=projects.issuetypes.fields');
          return {values:Object.entries(alt.projects[0].issuetypes[0].fields).map(([fieldId,f])=>({...f,fieldId}))};
        });
        for(const m of meta.values||meta.fields||[]){
          const id=m.fieldId||m.key;
          if(!m.required||m.hasDefaultValue||m.defaultValue!=null||Object.hasOwn(fields,id))continue;
          if(m.schema?.custom?.endsWith(':gh-epic-label'))fields[id]=summary;
          else if(id==='reporter')fields.reporter={name:(await get(api+'myself')).name};
          else throw Error('Для этого типа в Jira обязательно поле «'+(m.name||id)+'». Откройте полную форму Jira.');
        }
        attempted=true;
        const res=await fetch(api+'issue',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({fields})});
        const receipt=await res.json().catch(()=>({}));
        if(!res.ok){if(res.status<500)attempted=false;throw Error([...(receipt.errorMessages||[]),...Object.values(receipt.errors||{})].join(' · ')||'Jira · HTTP '+res.status)}
        if(!/^FCRM-\d+$/.test(receipt.key))throw Error('Jira не вернула ключ задачи');
        created=receipt.key;dirty=false;
        dlg.close();
        details(created);
        try{await onCreated(created)}catch{notice('Задача '+created+' создана. Обновите таблицу, чтобы увидеть её.')}
      }
    }catch(error){message((attempted&&!created?'Результат не подтверждён. Проверьте Jira перед повтором. ':'')+error.message)}
    finally{locked=false;q('.fc-list').inert=false;q('.fc-foot').inert=false;b.textContent=caption}
  };
  async function loadForm(){
  try{
    const [types,list]=await Promise.all([get(api+'issue/createmeta/FCRM/issuetypes?maxResults=1000').catch(()=>get(api+'project/FCRM/statuses')),get(api+'project/FCRM/components')]);
    if(!dlg.open)return;
    const items=(Array.isArray(types)?types:types.values||types.issueTypes||[]).filter(x=>!x.subtask);
    const select=(key,label,items)=>'<label>'+label+'<select '+key+'>'+options([['','Выберите'],...items.map(x=>[String(x.id),x.name])],'')+'</select></label>';
    q('.fc-list').innerHTML=select('data-kind','Тип задачи',items)+select('data-part','Компонент',list.filter(fcVisibleComponent))+
      '<div class="fc-fields"><label>Название<input data-summary maxlength="255"></label><label>Описание<select data-format><option>Jira Wiki</option><option>Markdown</option></select></label><textarea rows="7" data-body aria-label="Описание"></textarea><details><summary>Предпросмотр</summary><div class="fc-description"></div></details>'+
      '<details><summary>Проверить с DeepSeek</summary><div class="fc-tools"><button data-do="duplicates">Дубли FCRM</button><button data-do="component">Подобрать компонент</button><button data-do="theme">Подобрать тематику</button></div><div class="fc-review" role="status"></div></details></div>';
    fcrmFormatting(area(),q('[data-format]'));render();
    q('.fc-foot').innerHTML='<a href="https://jit.o3.ru/secure/CreateIssue!default.jspa" target="_blank" rel="noopener">Открыть Jira ↗</a><button data-do="close">Отмена</button><button class="fc-primary" data-do="create">Создать</button>';

  }catch(e){message(e.message);q('.fc-list').replaceChildren()}
}
}
