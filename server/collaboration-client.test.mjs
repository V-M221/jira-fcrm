import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createCollaborationServer} from './collaboration-http.mjs';
import {CollaborationClient} from '../src/services/collaborationClient.js';
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
test('client saves distinct slides, copies a locked slide and preserves failed writes',async()=>{
 const dir=await mkdtemp(join(process.cwd(),'collab-client-')),server=createCollaborationServer({path:join(dir,'data.json')});await new Promise(r=>server.listen(0,'127.0.0.1',r));const baseUrl='http://127.0.0.1:'+server.address().port;
 try{
  const a=new CollaborationClient({baseUrl,user:'ivan',session:'one',storage:storage()}),b=new CollaborationClient({baseUrl,user:'anna',session:'two',storage:storage()});
  const d=await a.create('Спринт',[{title:'Один'},{title:'Два'}]),[x,y]=d.slides;await a.acquire(d.id,x.id);await b.acquire(d.id,y.id);
  await Promise.all([a.save({title:'Правка Ивана'}),b.save({title:'Правка Анны'})]);
  const copy=await b.duplicate(d.id,x.id);assert.equal(copy.document.title,'Правка Ивана');assert.equal(copy.lock,null);
  await assert.rejects(b.request('/save',{deckId:d.id,slideId:x.id,session:'two',revision:2,document:{title:'Ошибка'}}),/Блокировка/);
  a.fetch=async()=>{throw Error('offline');};await assert.rejects(a.save({title:'Локальная правка'}),/offline/);assert.equal(a.draft(d.id,x.id).document.title,'Локальная правка');
 }finally{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
});
