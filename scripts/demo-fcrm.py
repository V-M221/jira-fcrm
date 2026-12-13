from pathlib import Path
import zipfile
base=Path(__file__).resolve().parents[1]
src=base/'src/fcrm'
with zipfile.ZipFile(base/'releases/FCRM-Chrome-3.5.329.zip') as archive:
    js=archive.read('content.js').decode()
def extract(start,end):
    a=js.index(start)
    return js[a:js.index(end,a)]
html="""<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FCRM · Демо</title>
<style>body{margin:0;background:#f4f6fa;color:#13203b;font:14px Arial,sans-serif}#ozon-structure-root{display:flex;flex-direction:column;height:100dvh}header{padding:16px 20px;display:flex;align-items:center;gap:16px;color:#516078}header b{color:#005bff;font-size:20px}header span{margin-left:auto}button{font-family:inherit}
"""+(src/'styles.css').read_text()+"""</style>
<div id="ozon-structure-root"><header><b>FCRM</b>Бэклог<span>Демо · Тестовые данные</span></header><section class="fc-work"></section></div>
<script>
const CONFIG={rapidViewId:9349,customerFieldId:'customer',sprintFieldId:'sprint',epicFieldId:'epic'};
const strategicDashboard={parseSprint:x=>x};
const chrome={runtime:{sendMessage:async msg=>msg.mode==='design'?{ok:true,text:'<ftd_summary>Макет формы обращения</ftd_summary><ftd_description>Подготовить макет формы и состояния ошибок. '+(msg.clarification?.reply||'')+'</ftd_description>'}:{ok:false,error:'Доступно в расширении FCRM'}}};
async function fetchDraftAdvice(operation,input){
 const theme=operation==='theme';
 const key=theme?(input.themeKey||data[0].key):input.componentId;
 const title=theme?find(key)?.fields.summary:input.componentName;
 return {state:'checked',items:[{key,title,reason:'Демонстрационные данные'}]};
}
const data=[];
const themes=['Обращения клиентов','Диспуты','Уведомления','Платежи и переводы'];
const titles=['Обновить форму обращения','Проверить срок ответа','Добавить фильтр по статусу','Согласовать текст ошибки','Настроить журнал изменений','Обновить справочник причин','Автоматизировать проверку','Добавить поиск по ID'];
const people=['Анна Соколова','Иван Белов','Ольга Орлова','Денис Ким'];
const priorities=['High','Medium','Low','Highest'];
for(let i=0;i<36;i++){
 const j=i%4;
 data.push({key:'FCRM-'+(2100+i),fields:{customfield_42:i<4?null:i%6,summary:i<4?themes[i]:titles[(i-4)%8]+' · '+themes[Math.floor(i/8)%4],components:[{name:themes[j]}],status:{name:['Анализ','В работе','Готово','Бэклог'][i%4],statusCategory:{key:['indeterminate','indeterminate','done','new'][i%4]}},assignee:{displayName:people[(i+j*2)%4]},priority:{name:priorities[Math.floor(i/3)%4]},issuetype:{name:i<4?'Эпик':'Задача'},epic:i<4?'':'FCRM-'+(2100+j),sprint:i%5?[{name:'Спринт '+(47+i%3),state:i%3===2?'future':'active'}]:[],labels:i<4?['fcrm_umb_epic']:[]}});
}
const dev=['FTD-21','OB-31','OB-32','OBFRONT-43'].map((key,i)=>({key,fields:{customfield_42:i+1,summary:['Макет','Метод API','Проверка данных','Форма'][i],status:{name:i<2?'Готово':'В работе',statusCategory:{key:i<2?'done':'indeterminate'}}}}));
data.slice(4,14).forEach(item=>item.fields.issuelinks=dev.map(outwardIssue=>({outwardIssue,type:{outward:'В проекте'}})));
const db=[...dev,...data],find=key=>db.find(x=>x.key===key);
const components=themes.map((name,i)=>({name,id:String(i+1)}));
const members=people.map((displayName,i)=>({displayName,name:'user'+i}));
const kind={name:'Hierarchy',inward:'Задача проекта',outward:'В проекте'};
const sprints=[{id:1,state:'active',name:'Спринт 47'},{id:2,state:'future',name:'Спринт 48'}];
const statuses=['Анализ','В работе','Готово'];
const issueTypes=[{id:'1',name:'Задача'},{id:'2',name:'Ошибка'}];
const web=new Map();
let linkId=20;
for(const item of db){
 const f=item.fields;
 f.components=components.filter(x=>f.components?.some(c=>c.name===x.name));
 f.issuelinks??=[];
 for(const link of f.issuelinks){link.id??=String(++linkId);link.type=kind}
 f.issuetype??={name:'Задача'};
}
async function fetch(url,init={}){
 await new Promise(r=>setTimeout(r,150));
 const u=new URL(url,'https://example.org'),parts=u.pathname.split('/'),last=parts.at(-1),result=x=>({ok:true,json:async()=>structuredClone(x)});
 const row=find(parts[5]),payload=JSON.parse(init.body||'{}');
 if(parts.includes('createmeta'))return result({values:last==='issuetypes'?issueTypes:[]});
 if(last==='components')return result(parts.at(-2)==='FTD'?[{id:'98',name:'bank crm'}]:components);
 if(parts.includes('remotelink')){
  const bucket=web.get(row.key)||new Map();web.set(row.key,bucket);
  if(init.method==='DELETE')bucket.delete(last);
  else if(payload.object){const id=last==='remotelink'?String(++linkId):last;bucket.set(id,{id,...payload})}
  return result([...bucket.values()]);
 }
 if(payload.fields?.issuetype)payload.fields.issuetype=issueTypes.find(t=>t.id===payload.fields.issuetype.id);
 if(last==='issue'&&payload.fields){
  const created={key:(payload.fields.project?.key||'FCRM')+'-'+(2100+db.length),fields:{...payload.fields,status:{name:'Анализ'},components:payload.fields.project?.key==='FTD'?[{id:'98',name:'bank crm'}]:components.filter(c=>c.id===payload.fields.components[0].id),issuelinks:[]}};
  if(created.key.startsWith('FCRM-'))data.push(created);db.push(created);return result({key:created.key});
 }
 if(init.method&&init.method!=='GET'){
  if(payload.fields){
    Object.assign(row.fields,payload.fields);
    if(payload.fields.components)row.fields.components=components.filter(c=>payload.fields.components.some(x=>x.id===c.id));
    if('customer' in payload.fields)row.fields.customer=members.find(x=>x.name===payload.fields.customer?.name)||null;
  }else if(last==='assignee')row.fields.assignee=members.find(x=>x.name===payload.name)||null;
  else if(last==='transitions')row.fields.status={name:statuses[payload.transition.id],statusCategory:{key:payload.transition.id==='2'?'done':'indeterminate'}};
  else if(payload.issues)find(payload.issues[0]).fields.sprint=sprints.filter(x=>String(x.id)===parts.at(-2));
  else if(last==='issueLink'){
    const a=find(payload.outwardIssue.key),b=find(payload.inwardIssue.key),id=String(++linkId);
    if(!a||!b)throw Error('В демо доступны только задачи из примера');
    a.fields.issuelinks.push({id,type:kind,inwardIssue:payload.inwardIssue});
    b.fields.issuelinks.push({id,type:kind,outwardIssue:payload.outwardIssue});
  }
  else if(init.method==='DELETE')for(const x of db)x.fields.issuelinks=x.fields.issuelinks.filter(l=>l.id!==last);
  return result({});
 }
 if(last==='comment'){
  const comments=[{id:2,author:members[0],created:'2026-12-09T22:32:00+03:00',body:'[~anna] Проверьте *статус* обращения.'},
    {id:1,author:members[1],created:'2026-12-09T22:30:00+03:00',body:'h3. Правила отображения\\n* Показывать {color:#DE350B}причину отказа{color}\\n* Сохранить код {{GROUP_OPERATION_TYPE}}'}];
  return result({comments:comments.slice(0,Number(u.searchParams.get('maxResults'))),total:comments.length,startAt:0});
 }
 if(last==='field')return result([{id:'customfield_42',name:'Story Points'}]);
 if(last==='transitions')return result({transitions:statuses.map((name,i)=>({name,id:String(i)}))});
 if(last==='editmeta')return result({fields:{issuetype:{allowedValues:issueTypes},components:{allowedValues:components}}});
 if(last==='issueLinkType')return result({issueLinkTypes:[kind]});
 if(last==='board'||last==='sprint')return result({values:last==='board'?[{id:1,name:'Разработка'}]:sprints,isLast:true});
 if(url.includes('/user/'))return result(members);
 if(row)return result(row);
 const jql=u.searchParams.get('jql')||'';
 if(jql.startsWith('key in (')){const issues=db.filter(x=>jql.slice(8,-1).split(',').includes(x.key));return result({issues,total:issues.length})}
 const issues=jql.includes('openSprints()')&&!jql.includes('futureSprints()')?data.filter(x=>x.fields.sprint?.some(s=>s.state==='active')):jql.includes('FTD-21')?dev:jql.includes('issuetype = Epic')?data.slice(0,4):data;
 return result({issues,total:issues.length});
}
const jiraPriorityService={options:async()=>priorities.map(label=>({label,value:label})),save:async(k,p)=>data.find(r=>r.key===k).fields.priority={name:p}};
jiraPriorityService.icon=icon;
document.addEventListener('click',e=>{if(e.target.closest('a')){e.preventDefault();alert('В расширении здесь откроется задача Jira.')}});
"""+extract('function icon(name) {','    return { options, save, icon };')+extract('function getLinkedProjectGroupMeta(', 'function getPriorityBadgeClass(')+extract('function getPrioritySortWeight(', 'function parseTaskCreatedTimestamp(')+extract('  const makeLabelSuggestions =','  const bindLabelSuggestions =')+extract('function fcVisibleComponent(', '  async function loadIssueCreateComponents(')+(src/'obi.js').read_text()+(src/'development.js').read_text()+(src/'actions.js').read_text().replace('globalThis.chrome?.runtime','chrome?.runtime')+(src/'editor.js').read_text()+(src/'dashboard.js').read_text()+"""
installFcrmObi();createFcrmTab().mount(document.querySelector('.fc-work'));
</script></html>"""
(base/'FCRM-demo.html').write_text(html)
