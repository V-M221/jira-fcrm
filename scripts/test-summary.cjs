const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync(process.argv[2]||'ext/background.js','utf8');
const env={URL,URLSearchParams,AbortSignal,AbortController,TextEncoder,TextDecoder,crypto,Response,Headers,setTimeout,clearTimeout,console,chrome:{runtime:{onMessage:{addListener(){}}}}};
const id='a'.repeat(26),person='b'.repeat(26),link='https://chatzone.o3t.ru/team/pl/'+id;
(async()=>{
 const catalog=await vm.runInNewContext(code+';getPromptCatalog(defaultPrompt)',env);
 for(const id of ['thread-summary','thread-mixed']){
  assert(catalog.entries.find(x=>x.id===id)?.system);
  assert(JSON.stringify(catalog.flows).includes('"'+id+'"'));
 }
 let sentences=['Тема.','Решение.','Следующий шаг.'];
 const stages=[];
 const summarize=vm.runInNewContext(fs.readFileSync(__dirname+'/../src/fcrm/chatzone-source.js','utf8')+'\n'+fs.readFileSync(__dirname+'/../src/fcrm/thread-summary.js','utf8')+';summarizeThread',{
  ...env,fetch:async url=>{
    if(url.endsWith('/users/'+person))return Response.json({id:person,first_name:'Иван',last_name:'Орлов'});
    assert(url.endsWith('/posts/'+id+'/thread'));
    return Response.json({posts:{[id]:{id,user_id:person,message:'Нужен список https://example.org/'},other:{root_id:id,delete_at:1,message:'deleted'}}});
  },completeDeepseekChat:async (key,mode,token,payload)=>{
    assert.equal(mode,'thread_summary');assert(!payload.includes(person));assert(!payload.includes('example.org'));assert(!payload.includes('deleted'));
    return JSON.stringify({sentences,participants:['A1','A2','A1']});
  }
 });
 const result=await summarize(link,'FCRM-1',null,s=>stages.push(s));
 assert.equal(result.people.join(','),'Иван Орлов');
 assert.deepEqual(stages,['source','summary','people']);
 await assert.rejects(summarize(link.replace('o3t.ru','example.org'),'FCRM-1',null,()=>{}));
 const paragraph='Тема. Уточнение. Решение. Следующий шаг.';
 for(sentences of [[paragraph],paragraph])assert.equal((await summarize(link,'FCRM-1',null,()=>{})).summary,paragraph);
 sentences=[' '];
 await assert.rejects(summarize(link,'FCRM-1',null,()=>{}));
 console.log('Summary and catalogue OK');
})();
