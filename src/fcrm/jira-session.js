// Runs in the isolated world on Jira pages. Only this extension's dashboard
// and worker can submit REST requests. Never transfer session cookies.
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg?.type!=='fcrm:session' || sender.id!==chrome.runtime.id ||
     !['popup.html','popup.html#fcrm','background.js'].some(p=>sender.url===chrome.runtime.getURL(p)) ||
     location.origin!=='https://jit.o3.ru'||window!==window.top)return;
  const {path,method,body}=msg;
  const url=new URL(path,location.origin);
  if(url.origin!==location.origin||url.username||url.password||!/^\/rest\/(api\/2|api\/1\.0\/labels|greenhopper\/1\.0\/sprint|agile\/1\.0)\//.test(url.pathname)||
     !['GET','POST','PUT','DELETE'].includes(method)||body!=null&&typeof body!=='string')return;
  fetch(url,{method,body,credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),
    headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})}})
    .then(async r=>reply({status:r.status,text:await r.text(),type:r.headers.get('content-type')}))
    .catch(()=>reply({error:true}));
  return true;
});
