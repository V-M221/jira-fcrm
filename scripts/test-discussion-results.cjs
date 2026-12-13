const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync(process.argv[2]||'ext/background.js','utf8');
const env={URL,URLSearchParams,AbortSignal,AbortController,TextEncoder,TextDecoder,crypto,Response,Headers,setTimeout,clearTimeout,console,chrome:{runtime:{onMessage:{addListener(){}}}}};
const {parseDiscussionResult:parse,makeDiscussionContext:context}=vm.runInNewContext(code+';({parseDiscussionResult,makeDiscussionContext})',env);
const base='https://chatzone.o3t.ru/ozon/',now=Date.parse('2026-12-13T10:00:00Z');
const scope=context({summary:'QR',channel:base+'channels/bank-crm-dev'},now);
function thread(n,ch='bank-crm-dev',date='2026-12-12T10:30:00Z'){
 const id=String(n).padStart(26,'a'),url=base+'pl/'+id;
 return {id,url,channelUrl:base+'channels/'+ch,title:'QR '+n,reason:'Сценарий совпадает.',summary:'Ошибка отображения.',confidence:'high',matchType:'same_problem',evidence:date?[{id,url,date}]:[]};
}
const response=items=>JSON.stringify({coverage:'checked',items});
const first=thread(1,'crmcs',null),second=thread(2,'case-study',null),third=thread(3);
const partial=response([first,second,third]).replaceAll('","title":"','&quot;,&quot;title&quot;:&quot;').replaceAll('","reason":"','&quot;,&quot;reason&quot;:&quot;');
let r=parse(partial,scope);
assert.equal(r.items.length,1);assert.equal(r.additional.length,2);
assert.equal(r.additional[0].flags.length,2);
assert.equal(r.additional[0].date,null);
r=parse(response([thread(1,'crmcs','2026-11-11T12:00:00Z'),thread(2,'crm-vs-srm'),thread(3,'rassrochka_bank')]),scope);
assert.equal(r.state,'partial');assert.equal(r.items.length,0);assert.equal(r.additional.length,3);
assert(r.additional[0].flags.includes('Старше 30 дней'));
assert.equal(r.additional[1].evidence.length,1);
r=parse(response([first,thread(1),second,{...thread(4),url:'https://example.org/'},{...thread(5),id:'bad'},thread(6,'bank-crm-dev',null)]),scope);
assert.equal(r.items.length,1);assert.equal(r.additional.length,2);
assert.equal(r.additional[1].flags.length,1);
r=parse(response([first,second]),context({summary:'QR',hours:24},now));
assert.equal(r.state,'unavailable');assert.equal(r.additional,undefined);
assert.equal(parse(response([third]),scope).state,'checked');
assert.equal(parse(response(Array.from({length:8},(_,i)=>thread(i))),scope).items.length,8);
console.log('Discussion scope, dates, escaped JSON, duplicates and invalid URLs OK');
