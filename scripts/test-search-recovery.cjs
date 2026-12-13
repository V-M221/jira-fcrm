const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync(process.argv[2]||'ext/background.js','utf8');
async function scenario(mode){
 let clock=Date.now(),started=clock,chat=0,id,stops=[],sessions=[],events=[];
 class FakeDate extends Date{static now(){return clock}}
 const send=data=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
 const fetch=async(url,init)=>{
   const path=new URL(url).pathname;
   if(path==='/api/models'||path==='/api/v1/auths/')return send({});
   if(path.endsWith('/new')){events.push('create');return send({id:'local-'+(++chat)})}
   if(path==='/api/chat/completions'){
     const body=JSON.parse(init.body);id=body.id;sessions.push(body.session_id);
     assert.equal(body.chat_id,'local-'+chat);
     if(chat===2&&mode==='recover')return send({items:[],coverage:'checked'});
     return send({task_id:'task'});
   }
   if(path.endsWith('/stop')){
     assert.equal(init.method,'POST');assert.equal(init.credentials,'include');
     assert.equal(path,'/api/tasks/chat/local-'+chat+'/stop');
     events.push('stop');stops.push(chat);return send({status:mode!=='reject'});
   }
   if(path.startsWith('/api/tasks/chat/'))return send({task_ids:['task']});
   if(init.method==='DELETE'){events.push('delete');return send({})}
   assert.equal(path,'/api/v1/chats/local-'+chat);
   const elapsed=clock-started;
   const done=mode==='progress'&&elapsed>90000;
   const output=[{type:'function_call',status:'completed'},{type:'function_call_output',status:mode==='progress'&&elapsed>45000?'completed':'in_progress'}];
   const message=done?{done:true,content:'{"coverage":"checked","items":[]}'}:{done:false,content:'Preparing…',output};
   return send({chat:{history:{messages:{[id]:message}}}});
 };
 const env={URL,URLSearchParams,AbortSignal,AbortController,TextEncoder,TextDecoder,crypto,Response,Headers,
  setTimeout:(fn,delay)=>{if(delay===1500){clock+=delay;queueMicrotask(fn)}},clearTimeout(){},Date:FakeDate,fetch,console,chrome:{runtime:{onMessage:{addListener(){}}}}};
 const {completeDeepseekChat:run,makeDiscussionContext:context}=vm.runInNewContext(code+';({completeDeepseekChat,makeDiscussionContext})',env);
 const input=context({summary:'QR',channel:'https://chatzone.o3t.ru/ozon/channels/test'},clock);
 const call=run('FCRM','search_threads',null,JSON.stringify(input));
 if(mode==='reject'||mode==='twice')await assert.rejects(call,e=>e.discussionCode===(mode==='reject'?'stop_failed':'stalled'));
 else assert.equal(JSON.parse(await call).state,'checked');
 assert.equal(chat,['progress','reject'].includes(mode)?1:2);
 assert.equal(new Set(sessions).size,chat);
 assert.deepEqual(stops,mode==='progress'?[]:mode==='twice'?[1,2]:[1]);
 if(chat===2)assert.deepEqual(events.slice(0,4),['create','stop','delete','create']);
}
(async()=>{for(const mode of ['progress','recover','reject','twice'])await scenario(mode);console.log('Search recovery OK')})().catch(e=>{console.error(e);process.exitCode=1});
