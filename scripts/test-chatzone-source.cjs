const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync(process.argv[2]||'ext/background.js','utf8');
const host='https://chatzone.o3t.ru',id='a'.repeat(26),root='b'.repeat(26),extra='c'.repeat(26);
const link=host+'/ozon/pl/',api=host+'/api/v4/posts/';
const reply={id,root_id:root,message:'Ответ',create_at:2,delete_at:0};
const first={id:root,root_id:'',message:'Начало',create_at:1};
const thread=(...posts)=>Response.json({order:posts.map(p=>p.id),posts:Object.fromEntries(posts.map(p=>[p.id,p]))});
const calls=[];
let response;
const read=async(url,options)=>{
 calls.push(url);assert.equal(options.method,'GET');assert.equal(options.credentials,'include');
 return response(url);
};
const load=vm.runInNewContext(code.slice(code.indexOf('async function chatZoneSource('))+'\n'+
 code.slice(code.indexOf('    async function readThreadSources('),code.indexOf('    function scrubSourceUrls('))+';readThreadSources',
 {URL,readWithRetry:read,fetch:read,AbortSignal});
(async()=>{
 for(const paged of [true,false]){
  calls.length=0;
  response=url=>url===api+id+'/thread'?thread(reply):paged?thread(first):thread(first,reply);
  const items=await load([link+id]);
  assert.deepEqual(calls,[api+id+'/thread',api+root+'/thread']);
  assert.equal(items[0].url,link+root);
  assert.equal(items[0].posts.map(p=>p.message).join('|'),'Начало|Ответ');
 }
 response=()=>thread(first,reply);
 calls.length=0;
 assert.equal((await load([link+root]))[0].posts.length,2);
 assert.equal(calls.length,1);
 assert.equal((await load([link+id,link+root])).length,1);
 response=()=>thread(reply);
 await assert.rejects(load([link+id]),e=>e.threadCode==='CHATZONE_INCOMPLETE'&&!e.message.includes('вход'));
 for(const [status,reason] of [[401,'AUTH'],[403,'FORBIDDEN'],[404,'MISSING'],[503,'HTTP'],[200,'FORMAT']]){
  response=url=>url.includes(extra)?new Response('<html>',{status}):thread(first,reply);
  await assert.rejects(load([link+id,link+extra]),e=>e.threadCode==='CHATZONE_'+reason&&e.message.includes('№2'));
 }
 response=()=>{throw Error('offline')};
 await assert.rejects(load([link+id]),{threadCode:'CHATZONE_NETWORK'});
 console.log('chatZone root, reply-only 200, pagination, deduplication and error mapping OK');
})();
