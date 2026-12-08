import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createCollaborationServer} from './collaboration-http.mjs';

test('HTTP: two sessions edit separate slides and duplicate a locked slide',async()=>{
 const dir=await mkdtemp(join(process.cwd(),'collab-http-')), server=createCollaborationServer({path:join(dir,'data.json')});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const post=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return [r.status,await r.json()];};
 try{
  const [,deck]=await post('/decks',{name:'Спринт',slides:[{title:'Один'},{title:'Два'}]});const [a,b]=deck.slides;
  assert.equal((await post('/acquire',{deckId:deck.id,slideId:a.id,owner:'ivan',session:'session-a'}))[0],200);
  assert.equal((await post('/acquire',{deckId:deck.id,slideId:b.id,owner:'anna',session:'session-b'}))[0],200);
  assert.equal((await post('/acquire',{deckId:deck.id,slideId:a.id,owner:'anna',session:'session-b'}))[0],400);
  assert.equal((await post('/save',{deckId:deck.id,slideId:a.id,session:'session-a',revision:1,document:{title:'Новый'}}))[0],200);
  const [,copy]=await post('/duplicate',{deckId:deck.id,slideId:a.id});assert.equal(copy.document.title,'Новый');assert.equal(copy.lock,null);
  const listing=await (await fetch(base+'/decks')).json();assert.equal(listing[0].slides[0].lock.owner,'ivan');assert.equal(listing[0].slides[0].lock.session,undefined);
  assert.equal((await post('/remove-slide',{deckId:deck.id,slideId:a.id}))[0],400);
 }finally{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
});
