import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {CollaborationStore} from './collaboration-store.mjs';

test('slide leases, concurrent edits, expiry and duplication of a locked slide',async()=>{
 const dir=await mkdtemp(join(process.cwd(),'collab-test-'));let now=1000;
 try {
  const store=new CollaborationStore(join(dir,'decks.json'),{now:()=>now,leaseMs:100});
  const deck=await store.createDeck('Команда',[{title:'Один'},{title:'Два'}]),[a,b]=deck.slides;
  await Promise.all([store.acquire(deck.id,a.id,'ivan','one'),store.acquire(deck.id,b.id,'anna','two')]);
  await assert.rejects(store.acquire(deck.id,a.id,'anna','two'),/занят/);
  await Promise.all([store.saveSlide(deck.id,a.id,'one',1,{title:'Новый'}),store.saveSlide(deck.id,b.id,'two',1,{title:'Другой'})]);
  const copy=await store.duplicate(deck.id,a.id);assert.equal(copy.document.title,'Новый');assert.equal(copy.lock,null);assert.notEqual(copy.id,a.id);
  await assert.rejects(store.saveSlide(deck.id,a.id,'one',1,{title:'Старый'}),/изменился/);
  now+=101;await assert.rejects(store.saveSlide(deck.id,a.id,'one',2,{}),/истекла/);
  await store.acquire(deck.id,a.id,'anna','two');assert.equal((await store.snapshot())[0].slides.length,3);
  const reopened=new CollaborationStore(join(dir,'decks.json'),{now:()=>now});assert.equal((await reopened.snapshot())[0].slides[0].document.title,'Новый');
 } finally {await rm(dir,{recursive:true,force:true});}
});
