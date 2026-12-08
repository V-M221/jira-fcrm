import {createServer} from 'node:http';
import {CollaborationStore} from './collaboration-store.mjs';

// Development-only endpoint. Bind to loopback until transport, access policy,
// size limits and deployment have been reviewed.
export function createCollaborationServer({path,store=new CollaborationStore(path),allowedOrigin=null}={}) {
 return createServer(async(req,res)=>{
  const origin=req.headers.origin, cors=allowedOrigin && origin===allowedOrigin?{'access-control-allow-origin':allowedOrigin,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type','vary':'Origin'}:{};
  const send=(status,body)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...cors});res.end(JSON.stringify(body));};
  if(origin && origin!==allowedOrigin)return send(403,{error:'Источник не разрешён'});
  if(req.method==='OPTIONS'){res.writeHead(204,cors);return res.end();}
  try {
   const url=new URL(req.url,'http://localhost');
   if(req.method==='GET' && url.pathname==='/decks')return send(200,await store.snapshot());
   if(req.method!=='POST')return send(404,{error:'Не найдено'});
   let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>5_000_000)throw Error('Слишком большой запрос');}const v=JSON.parse(body||'{}');let result;
   if(url.pathname==='/decks')result=await store.createDeck(v.name,v.slides);
   else if(url.pathname==='/acquire')result=await store.acquire(v.deckId,v.slideId,v.owner,v.session);
   else if(url.pathname==='/release')result=await store.release(v.deckId,v.slideId,v.session);
   else if(url.pathname==='/save')result=await store.saveSlide(v.deckId,v.slideId,v.session,v.revision,v.document);
   else if(url.pathname==='/add-slide')result=await store.addSlide(v.deckId,v.afterId,v.document);
   else if(url.pathname==='/remove-slide')result=await store.removeSlide(v.deckId,v.slideId);
   else if(url.pathname==='/reorder')result=await store.reorder(v.deckId,v.slideId,v.beforeId,v.revision);
   else if(url.pathname==='/duplicate')result=await store.duplicate(v.deckId,v.slideId);
   else return send(404,{error:'Не найдено'});
   return send(200,result);
  }catch(error){return send(400,{error:error.message});}
 });
}
