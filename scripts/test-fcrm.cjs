const fs=require('node:fs'),assert=require('node:assert/strict');
const js=fs.readFileSync('src/fcrm/dashboard.js','utf8');
let stored,fail=false;
const localStorage={getItem:()=>stored,setItem:(k,v)=>stored=v};
const CONFIG={rapidViewId:9349,customerFieldId:'customer',sprintFieldId:'sprint',epicFieldId:'epic'};
const strategicDashboard={parseSprint:x=>x},getPrioritySortWeight=()=>0,jiraPriorityService={icon:()=>''};
const data=[1,2,3,4,5].map(i=>({key:'FCRM-'+i,fields:{labels:i===1?['FCRM_UMB_EPIC']:[],summary:i===3?'<unsafe>':'item '+i,epic:i===1?null:'FCRM-'+[0,0,1,2,5,4][i],components:[{name:'CRM'}]}}));
let calls=[];
async function fetch(url){
  calls.push(url);
  if(url.includes('startAt=2'))assert.match(el('.fc-message').innerHTML,/2 из 5 · 40%/);
  const start=+new URL(url,'https://test').searchParams.get('startAt');
  return {ok:!fail,status:403,json:async()=>url.endsWith('field')?[{id:'customfield_42',name:'Story Points'}]:url.includes('backlog')?{issues:data.slice(0,1),total:1}:{issues:data.slice(start,start+2),total:data.length}};
}
const dom={},el=k=>dom[k]??={dataset:{},style:{},focus(){},setAttribute(){},close(){}};
const host={querySelector:el,querySelectorAll:()=>[]};
const tab=eval('('+js+')')();
function click(dataset){return host.onclick({target:{closest:s=>s.startsWith('button')?{dataset}:null}})}
(async()=>{
 tab.mount(host);
 assert.equal(calls.length,0);
 assert.equal(host.innerHTML.match(/data-start-scope=/g).length,3);
 click({startScope:'current'});
 assert.match(el('tbody').innerHTML,/fc-skeleton/);
 assert.match(el('.fc-message').innerHTML,/Этап 1 из 6/);
 await new Promise(r=>setTimeout(r,80));
 assert.equal(el('[data-count]').textContent,5);
 assert.equal(calls.length,5);
 assert.match(el('tbody').innerHTML,/Бэклог/);
 click({depth:'3'});
 assert.match(el('tbody').innerHTML,/&lt;unsafe&gt;/);
 host.onchange({target:{dataset:{preset:''},value:'1'}});assert.equal(calls.length,5);
 await new Promise(r=>setTimeout(r,80));
 assert.match(el('tbody').innerHTML,/CRM/);
 click({depth:'1'});
 assert.match(el('tbody').innerHTML,/item 1/);
 click({depth:'3'});
 assert.match(el('tbody').innerHTML,/Цикл/);
 host.oninput({target:{type:'search',value:'unsafe'}});
 await new Promise(r=>setTimeout(r,180));
 assert.equal(el('[data-count]').textContent,1);
 assert.equal(el('tbody').innerHTML.match(/<tr/g).length,4);
 click({clear:''});
 fail=true;await click({load:''});
 assert.match(el('.fc-message').innerHTML,/403.*field/);
 fail=false;await click({load:''});
 assert.equal(el('[data-count]').textContent,5);
 tab.leave();
 for(const startScope of ['active','all']){
  calls=[];tab.mount(host);assert.equal(calls.length,0);
  await click({startScope});
  const jql=new URL(calls[1],'https://test').searchParams.get('jql');
  assert.equal(jql,'project = FCRM'+(startScope==='active'?' AND sprint in openSprints()':'')+' ORDER BY key ASC');
  assert(!calls.some(url=>url.includes('/backlog')));
  tab.leave();
 }
 const old=JSON.parse(stored);
 old.items[0]=old.items.pop();old.items[0].widths.task=733;old.items[1].groups=['theme','tree'];old.i=3;old.scope='all';old.filters={status:'__open__'};
 stored=JSON.stringify(old);calls=[];
 const updated=eval('('+js+')')();
 updated.mount(host);assert.equal(calls.length,0);
 await click({startScope:'current'});
 assert.match(host.innerHTML,/selected[^>]*>Спринты/);
 assert.match(calls[1],/futureSprints/);assert(calls.some(url=>url.includes('/backlog')));
 click({clear:''});
 const migrated=JSON.parse(stored);
 assert.equal(migrated.items[4].widths.task,733);
 assert.deepEqual(migrated.items[0].groups,['sprint','component','theme']);
 assert.deepEqual(migrated.items[1].groups,['component','tree']);
 assert.equal(migrated.scope,undefined);
 updated.leave();
 console.log('PASS');
})()
