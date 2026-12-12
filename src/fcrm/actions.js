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
    if(!(i%2))return esc(part).replace(/\*([^*]+)\*/g,'<b>$1</b>').replace(/(^|\s)_([^_]+)_/g,'$1<i>$2</i>')
      .replace(/(^|\s)-(\S[^-]*?)-(?=\s|$)/g,'$1<del>$2</del>').replace(/\+([^+]+)\+/g,'<u>$1</u>')
      .replace(/\{color:(#[a-f0-9]{6})\}(.+?)\{color\}/gi,'<span style="color:$1">$2</span>');
    if(part.startsWith('{{'))return '<code>'+esc(part.slice(2,-2))+'</code>';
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
    const timer=setTimeout(()=>finish({ok:false,error:'Истекло время ожидания. Проверьте результат перед повтором.'}),180000);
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
    return {components:list.filter(c=>!c.archived).slice(0,120).map(c=>({id:String(c.id),name:c.name})),catalogCoverage:list.length>120?'partial':'checked'};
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
function mountIssueActions({box,issue,r,esc,options,section,btn,statusTone,request,reload,busy,markDraft}){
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
  const channels=fcrmChannels(),history=fcrmAIHistory.get(k)||[];
  fcrmAIHistory.set(k,history);
  function groupRows(list){
    const projects=new Map();
    for(const l of list){const p=l.key.split('-')[0];if(!projects.has(p))projects.set(p,[]);projects.get(p).push(l)}
    return [...projects].map(([p,items])=>'<h4>'+esc(p)+' · '+items.length+'</h4>'+items.map(l=>
      '<div class="fc-rel">'+btn('linked',l.key+' · '+l.task+' · '+l.status,'class="fc-link-row" data-state="'+statusTone(l)+'" data-id="'+l.key+'"')+
      '<small>'+esc(l.relation)+'</small>'+(safeId(l.id)?button('change','Изменить','data-ref="'+l.id+'"')+button('delete','Удалить','data-ref="'+l.id+'"'):'')+'</div>').join('')).join('')||'<p>Нет связей</p>';
  }
  box.innerHTML='<div class="fc-tools">'+button('new','+ Связь')+button('web','+ Веб-ссылка')+button('generate','Генерировать связи')+'</div>'+
    '<div class="fc-operation"></div><div class="fc-feedback" role="status"></div>'+
    [...groups].map(([title,list])=>section(title+' · '+list.length,groupRows(list))).join('')+
    '<details data-web><summary>Веб-ссылки</summary><div class="fc-web"></div></details>'+
    '<details data-ai><summary>DeepSeek · поиск и рекомендации</summary><div class="fc-tools">'+button('ready','Проверить подключение')+
    '<span data-state-ai></span></div><div class="fc-tools">'+button('duplicates','Дубли FCRM')+button('component','Подобрать компонент')+button('theme','Подобрать тематику')+'</div>'+
    '<h4>chatZone</h4><select data-channel aria-label="Канал"></select><div class="fc-tools">'+button('channel','Добавить канал')+button('forget','Убрать канал')+'</div>'+
    '<textarea data-question rows="2" placeholder="Уточнение к поиску в канале"></textarea>'+button('threads','Найти обсуждения')+
    '<div class="fc-ai-status" role="status"></div><div class="fc-history"></div>'+button('clear-history','Очистить историю')+'</details>';
  const form=$('.fc-operation'),feedback=$('.fc-feedback');
  let remotes=[],locked=false,sequence=0;
  const drawChannels=(selected=channels[0])=>{$('[data-channel]').innerHTML=options(channels.map(x=>[x,x.split('/').pop()]),selected)};
  drawChannels();
  const drawHistory=()=>{$('.fc-history').innerHTML=history.slice().reverse().map(x=>'<div class="fc-ai-result"><strong>'+esc(x.title)+'</strong>'+x.html+'</div>').join('')};
  drawHistory();
  async function ready(){
    const node=$('[data-state-ai]');node.textContent='Проверяем…';
    try{const x=await fcrmMessage({type:'o3ds:readiness',refresh:true});node.textContent=x.canRun?'Доступен':x.reason==='sign-in'?'Требуется вход в DeepSeek':'Недоступен'}
    catch(e){node.textContent=e.message}
  }
  $('[data-ai]').ontoggle=()=>{if($('[data-ai]').open)ready()};
  async function webList(){
    const node=$('.fc-web');node.textContent='Загружаем…';
    try{
      remotes=await request(path+'/remotelink');
      node.innerHTML=remotes.map(x=>{
        const url=fcrmUrl(x.object?.url);if(!url||!safeId(x.id))return '';
        return '<div class="fc-rel"><a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(x.object.title||url)+'</a>'+
          (x.application?.type?'':button('web','Изменить','data-ref="'+x.id+'"')+button('dropweb','Удалить','data-ref="'+x.id+'"'))+'</div>';
      }).join('')||'Нет веб-ссылок';
    }catch(e){node.textContent=e.message}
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
        if(result==='channel')return;else if(result==='web'){$('[data-web]').open=true;await webList()}
        else if(result?.generated){
          feedback.textContent=result.generated;feedback.scrollIntoView({block:'center'});
          show(button('refresh','Обновить связи'));
        }else await reload();
      }finally{locked=false;busy(false);form.inert=false;trigger.textContent='Применить'}
      return;
    }
    if(op==='refresh')return reload();
    if(op==='ready')return ready();
    if(op==='clear-history'){history.length=0;drawHistory();return}
    if(['duplicates','component','theme','threads'].includes(op)){
      const node=$('.fc-ai-status'),channel=$('[data-channel]').value,reply=$('[data-question]').value.trim();
      node.textContent='Идёт проверка…';trigger.disabled=true;
      try{
        let result,title=trigger.textContent;
        const summary=r.task,description=String(issue.fields.description||'');
        if(op==='threads'){
          if(!channel)throw Error('Добавьте канал');
          result=await fcrmMessage({type:'o3ds:related-discussions',requestId:crypto.randomUUID(),summary,description,channel,reply,historyChannel:channel,conversation:history.filter(x=>x.channel===channel).slice(-4).map(x=>({reply:x.reply}))});
          title=channel.split('/').pop()+' · '+(reply||summary);
        }else if(op==='duplicates'){
          const response=await fcrmMessage({type:'o3ds:chat',mode:'search_fcrm',issueKey:k,approvedDescription:'{}'});
          result=JSON.parse(response.text);
        }else{
          const catalog=await fcrmCatalog(request,op);
          result=await fcrmMessage({type:'o3ds:draft-advice',operation:op,summary,description,componentName:r.componentNames[0]||'',themeKey:r.themeKeys?.[0]||'',...catalog});
        }
        history.push({title,html:fcrmAIResults(result,esc),...(op==='threads'?{channel,reply}:{})});
        if(history.length>50)history.shift();drawHistory();node.textContent='';
      }catch(e){node.textContent=e.message}
      finally{trigger.disabled=false}
      return;
    }
    if(op==='channel'||op==='forget'){
      const input=$('[data-channel]'),value=input.value;
      if(op==='forget'&&!value)return;
      show((op==='channel'?'<input type="url" aria-label="Ссылка на канал" placeholder="Ссылка на канал chatZone">':'Убрать '+esc(value)+' из списка?')+actions(op==='channel'?'Добавить':'Убрать'));
      submit=async()=>{
        let url;
        if(op==='channel'){
          url=fcrmUrl($('.fc-operation input').value.trim()).replace(/\/$/,'');
          if(!/^https:\/\/chatzone\.o3t?\.ru\/[^/?#]+\/channels\/[^/?#]+$/.test(url))throw Error('Проверьте ссылку на канал');
          if(!channels.includes(url))channels.push(url);
        }else if(channels.includes(value))channels.splice(channels.indexOf(value),1);
        localStorage.setItem('fcrm.channels',JSON.stringify(channels));drawChannels(url);return 'channel';
      };
      return;
    }
    if(op==='generate'){
      show('DeepSeek проверит задачу '+k+' и сможет создать связи в Jira.'+actions('Запустить генерацию'));
      submit=async()=>({generated:(await fcrmMessage({type:'o3ds:chat',mode:'links',issueKey:k})).text||'Проверка завершена'});
      return;
    }
    if(op==='web'||op==='dropweb'){
      if(id&&(!web||!safeId(id)))return;
      const url=path+'/remotelink'+(web?'/'+id:'');
      show((op==='web'?'<input type="url" placeholder="https://" value="'+esc(web?.object?.url||'')+'"><input placeholder="Подпись" value="'+esc(web?.object?.title||'')+'">':'Удалить ссылку '+esc(web.object.title)+'?')+actions(op==='web'?'Сохранить':'Удалить'));
      submit=async()=>{
        if(op==='dropweb')await request(url,'DELETE');
        else{
          const href=fcrmUrl($('.fc-operation input').value);if(!href)throw Error('Введите полный адрес http или https');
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
async function createFcrmIssue({host,esc,options,notice,onCreated}){
  const dlg=document.createElement('dialog'),api='/rest/api/2/',q=s=>dlg.querySelector(s);
  dlg.className='fc-panel fc-editor fc-create';dlg.setAttribute('aria-label','Создать задачу FCRM');
  dlg.innerHTML='<div class="fc-bar"><strong>Новая задача FCRM</strong><button data-do="close" aria-label="Закрыть">×</button></div><div class="fc-list"><div class="fc-skeleton"></div></div><div role="alert"></div><div class="fc-foot"></div>';
  host.append(dlg);dlg.showModal();
  let dirty=false,locked=false,created='',attempted=false,lastDraft;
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
  function edit(){
    title.textContent=mode==='manual'?'Новая задача · Вручную':'Проверка черновика DeepSeek';
    q('.fc-auto').hidden=true;q('.fc-fields').hidden=false;
    q('[data-do=create]').hidden=false;list.scrollTop=0;
  }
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
    if(!mode&&(op==='manual'||op==='auto')){
      mode=op;title.textContent=mode==='manual'?'Новая задача · Вручную':'Новая задача · DeepSeek';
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
      }else if(op==='draft'){
        if(!type.value||!component.value)throw Error('Укажите тип и компонент');
        const sources=[...new Set(q('[data-sources]').value.trim().split(/[\s,;]+/).filter(Boolean).map(x=>x.replace(/^https:\/\/jit\.o3\.ru\/browse\//i,'')))];
        if(!sources.length)throw Error('Добавьте задачи разработки или ссылки на треды chatZone');
        const source=sources.every(x=>/^(OB|OBFRONT|FTD)-\d+$/i.test(x))?{sourceIssueKeys:sources.map(x=>x.toUpperCase())}:{urls:sources};
        const {themes}=await fcrmCatalog(get,'theme').catch(()=>({themes:[]}));
        const clarification=q('[data-context]').value;
        const response=await fcrmMessage({type:'o3ds:chat',mode:'thread',issueKey:'FCRM',requestId:crypto.randomUUID(),
          approvedDescription:JSON.stringify({...source,componentName,issueTypeName,additionalInfo:clarification,clarification,continuation:!!lastDraft,previousDraft:lastDraft,themes})});
        const draft=JSON.parse(response.text);lastDraft=draft;
        q('.fc-draft-history').insertAdjacentHTML('beforeend','<p>'+esc([clarification,draft.message,draft.themeKey,draft.themeReason].filter(Boolean).join(' · '))+'</p>');
        if(draft.status==='draft'){
          q('.fc-proposal').innerHTML='<strong>'+esc(draft.summary)+'</strong><div class="fc-description">'+fcrmPreview(draft.description,esc)+'</div><button data-do="use">Перенести в форму</button>';
        }
      }else if(op==='use'){
        if(lastDraft?.status!=='draft')throw Error('Обновите черновик');
        q('[data-summary]').value=lastDraft.summary;area().value=lastDraft.description;
        q('[data-format]').selectedIndex=0;q('[data-format]').dispatchEvent(new Event('change',{bubbles:true}));
        edit();dirty=true;render();q('.fc-proposal').replaceChildren();q('[data-summary]').scrollIntoView();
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
        q('.fc-list').innerHTML='<h3>Создана <a href="https://jit.o3.ru/browse/'+created+'" target="_blank" rel="noopener">'+created+' ↗</a></h3><p>'+esc(summary)+'</p>';
        q('.fc-foot').innerHTML='<button data-do="close">Готово</button>';
        try{await onCreated(created)}catch{message('Задача создана. Обновите таблицу, чтобы увидеть её.')}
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
    q('.fc-list').innerHTML=select('data-kind','Тип задачи',items)+select('data-part','Компонент',list.filter(x=>!x.archived))+
      '<div class="fc-fields" hidden><label>Название<input data-summary maxlength="255"></label><label>Описание<select data-format><option>Jira Wiki</option><option>Markdown</option></select></label><textarea rows="7" data-body aria-label="Описание"></textarea><details><summary>Предпросмотр</summary><div class="fc-description"></div></details>'+
      '<details><summary>Проверить с DeepSeek</summary><div class="fc-tools"><button data-do="duplicates">Дубли FCRM</button><button data-do="component">Подобрать компонент</button><button data-do="theme">Подобрать тематику</button></div><div class="fc-review" role="status"></div></details></div>'+
      '<div class="fc-auto"><p>До 10 задач OB, OBFRONT, FTD или ссылок на треды chatZone. Данные выбранных источников будут переданы DeepSeek.</p><textarea data-sources placeholder="Ключи Jira или ссылки на треды"></textarea><textarea data-context placeholder="Контекст и ответы на уточнения"></textarea><button data-do="draft">Подготовить черновик</button><div class="fc-draft-history"></div><div class="fc-proposal"></div></div>';
    fcrmFormatting(area(),q('[data-format]'));render();
    q('.fc-foot').innerHTML='<a href="https://jit.o3.ru/secure/CreateIssue!default.jspa" target="_blank" rel="noopener">Открыть Jira ↗</a><button data-do="close">Отмена</button><button class="fc-primary" data-do="create" hidden>Создать</button>';
    if(mode==='manual')edit();
  }catch(e){message(e.message);q('.fc-list').replaceChildren()}
}
}
