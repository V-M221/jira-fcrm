const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync('ext/background.js','utf8');
const rows=Array.from({length:124},(_,i)=>({key:'FCRM-'+(i+2),fields:{summary:'Проверка уведомлений '+i,status:{name:'Open'}}}));
const source={key:'FCRM-1',fields:{summary:'Поломка выгрузки правил уведомлений',issuelinks:rows.slice(0,33).map(row=>({type:{outward:'Дублирует'},outwardIssue:{key:row.key}}))}};
let offsets=[],batches=[];
async function fetch(url,init){
 const u=new URL(url),q=u.searchParams;
 if(u.pathname.includes('/issue/'))return Response.json(source);
 if(u.pathname.endsWith('/search')){
   const startAt=Number(q.get('startAt'));
   offsets.push(startAt);
   const issues=q.get('jql').includes('key in')?rows.filter(r=>q.get('jql').match(/FCRM-\d+/g).includes(r.key)):rows;
   return Response.json({issues:issues.slice(startAt,startAt+37),startAt,total:issues.length});
 }
 if(u.pathname.endsWith('/new'))return Response.json({id:'local'});
 if(u.pathname==='/api/chat/completions'){
   const candidates=JSON.parse(JSON.parse(init.body).messages.at(-1).content).candidates;
   batches.push(candidates.length);
   return Response.json({items:candidates.map(c=>({key:c.key,kind:'related',reason:'Общее правило.'}))});
 }
 return Response.json({});
}
const env={URL,URLSearchParams,AbortSignal,AbortController,TextEncoder,TextDecoder,crypto,Response,Headers,setTimeout,clearTimeout,console,fetch,chrome:{runtime:{onMessage:{addListener(){}}}}};
const {runFcrmPage,completeDeepseekChat,loadDuplicatePages,read}=vm.runInNewContext(code+';({runFcrmPage,completeDeepseekChat,loadDuplicatePages,read:createThreadReferenceRouter(chrome,1,validateThreadReference,true)})',env);
(async()=>{
 const run=part=>completeDeepseekChat(source.key,'search_fcrm',null,'{}','',undefined,'',false,undefined,read,part);
 let cursor,all=[];
 do{
  const result=JSON.parse(await runFcrmPage(1,{issueKey:source.key,cursor},run));
  assert.equal(result.coverage,'checked',JSON.stringify(result.errors));
  assert.equal(result.total,124);
  if(!cursor)assert.equal(result.items.length,33);
  all.push(...result.items);
  cursor=result.next;
  if(cursor)await assert.rejects(runFcrmPage(2,{issueKey:source.key,cursor},run));
 }while(cursor);
 assert(offsets.includes(111));
 assert.equal(new Set(all.map(x=>x.key)).size,124);
 assert.deepEqual(batches,[10,10,10,10,10,10,10,10,10,1]);
 const stuck=await loadDuplicatePages('test',async()=>({data:{total:124,issues:rows.slice(0,10)}}));
 assert(stuck.partial&&stuck.issues.length===10);
 console.log('124 unique candidates, 33 direct matches, 10 batches OK');
})().catch(err=>{console.error(err);process.exit(1)});
