from pathlib import Path
import zipfile
base=Path(__file__).resolve().parents[1]
src=base/'src/fcrm'
with zipfile.ZipFile(base/'releases/FCRM-Chrome-3.5.295.zip') as archive:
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
const data=[];
const themes=['Обращения клиентов','Диспуты','Уведомления','Платежи и переводы'];
const titles=['Обновить форму обращения','Проверить срок ответа','Добавить фильтр по статусу','Согласовать текст ошибки','Настроить журнал изменений','Обновить справочник причин','Автоматизировать проверку','Добавить поиск по ID'];
const people=['Анна Соколова','Иван Белов','Ольга Орлова','Денис Ким'];
const priorities=['High','Medium','Low','Highest'];
for(let i=0;i<36;i++){
 const j=i%4;
 data.push({key:'FCRM-'+(2100+i),fields:{customfield_42:i<4?null:i%6,summary:i<4?themes[i]:titles[(i-4)%8]+' · '+themes[Math.floor(i/8)%4],components:[{name:themes[j]}],status:{name:['Анализ','В работе','Готово','Бэклог'][i%4],statusCategory:{key:['indeterminate','indeterminate','done','new'][i%4]}},assignee:{displayName:people[(i+j*2)%4]},priority:{name:priorities[Math.floor(i/3)%4]},issuetype:{name:i<4?'Эпик':'Задача'},epic:i<4?'':'FCRM-'+(2100+j),sprint:i%5?[{name:'Спринт '+(47+i%3),state:'active'}]:[],labels:i<4?['fcrm_umb_epic']:[]}});
}
const dev=['FTD-21','OB-31','OB-32','OBFRONT-43'].map((key,i)=>({key,fields:{customfield_42:i+1,summary:['Макет','Метод API','Проверка данных','Форма'][i],status:{name:i<2?'Готово':'В работе',statusCategory:{key:i<2?'done':'indeterminate'}}}}));
data.slice(4,14).forEach(item=>item.fields.issuelinks=dev.map(outwardIssue=>({outwardIssue,type:{outward:'В проекте'}})));
async function fetch(url){
 await new Promise(r=>setTimeout(r,300));
 if(url.includes('/issue/'))return {ok:true,json:async()=>[...dev,...data].find(r=>url.includes('/'+r.key+'?'))};
 if(url.includes('FTD-21'))return {ok:true,json:async()=>({issues:dev})};
 return {ok:true,json:async()=>url.endsWith('field')?[{id:'customfield_42',name:'Story Points'}]:{total:data.length,issues:data}};
}
const jiraPriorityService={options:async()=>priorities.map(label=>({label,value:label})),save:async(k,p)=>data.find(r=>r.key===k).fields.priority={name:p}};
jiraPriorityService.icon=icon;
document.addEventListener('click',e=>{if(e.target.closest('a')){e.preventDefault();alert('В расширении здесь откроется задача Jira.')}});
"""+extract('function icon(name) {','    return { options, save, icon };')+extract('function getLinkedProjectGroupMeta(', 'function getPriorityBadgeClass(')+extract('function getPrioritySortWeight(', 'function parseTaskCreatedTimestamp(')+(src/'obi.js').read_text()+(src/'dashboard.js').read_text()+"""
installFcrmObi();createFcrmTab().mount(document.querySelector('.fc-work'));
</script></html>"""
(base/'FCRM-demo.html').write_text(html)
