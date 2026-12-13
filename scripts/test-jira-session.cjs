const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const source=file=>fs.readFileSync(__dirname+'/../src/fcrm/'+file+'.js','utf8');
(async()=>{
 for(const status of [401,403,200,0]){
  let direct=0,via=0,listener;
  const runtime={id:'test',getURL:path=>'chrome-extension://test/'+path,onMessage:{addListener:fn=>listener=fn}};
  const common={URL,AbortSignal,Response,location:{origin:'https://jit.o3.ru'},chrome:{runtime}};
  const window={};window.top=window;
  vm.runInNewContext(source('jira-session'),{...common,window,fetch:async(url,init)=>{
    assert.equal(url.origin,'https://jit.o3.ru');assert.equal(init.credentials,'same-origin');via++;
    return new Response('[]',{headers:{'Content-Type':'application/json'}});
  }});
  common.chrome.tabs={query:async()=>[{id:1}],sendMessage:async(id,msg)=>new Promise(resolve=>{
    assert.equal(listener(msg,{id:'test',url:runtime.getURL('popup.html#fcrm')},resolve),true);
  })};
  const get=vm.runInNewContext(source('jira-transport')+';jiraFetch',{...common,fetch:async()=>{
    direct++;if(!status)throw Error('offline');return new Response('login',{status,headers:{'Content-Type':'text/html'}});
  }});
  assert.equal(await (await get('/rest/api/2/field')).text(),'[]');
  await get('/rest/api/2/search');
  await get('/rest/api/2/issue/FCRM-1',{method:'PUT',body:'{}'});
  assert.equal(via,3);assert.equal(direct,1);
  common.chrome.tabs.sendMessage=async()=>{throw Error('lost')};
  await assert.rejects(get('/rest/api/2/issue',{method:'POST',body:'{}'}));
  assert.equal(direct,1);
  await assert.rejects(get('https://example.org/rest/api/2/search'));
  assert.equal(listener({type:'fcrm:session',method:'GET',path:'/rest/api/2/search'},{id:'test',url:'https://jit.o3.ru/'}),undefined);
 }
 for(const viaTab of [false,true]){
  let response,posts=0;
  const chrome={tabs:{query:async()=>[{id:1}],sendMessage:async(id,msg)=>{
   if(msg.method==='GET')return {status:200,text:'{}',type:'application/json'};
   posts++;return {...response,type:'text/html'};
  }}};
  const get=vm.runInNewContext(source('jira-transport')+';jiraFetch',{URL,Response,chrome,fetch:async(url,init)=>{
   if(!init.method)return new Response('{}',{status:viaTab?401:200});
   posts++;return new Response(response.text,{status:response.status,headers:{'Content-Type':'text/html'}});
  }});
  await get('/rest/api/2/field');
  const save=()=>get('/rest/api/2/issueLink',{method:'POST',body:'{}'});
  response={status:201,text:''};
  assert.equal((await save()).status,201);
  response={status:200,text:'<html>Login</html>'};
  await assert.rejects(save(),/HTML/);
  assert.equal(posts,2);
 }
 console.log('Session fallback and link acknowledgements OK');
})();
