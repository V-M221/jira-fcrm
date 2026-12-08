import {randomUUID} from 'node:crypto';
import {readFile, writeFile, rename, mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';

// All changes pass through one queue; persisted snapshots are replaced atomically.
export class CollaborationStore {
  constructor(path, {now=Date.now, leaseMs=90000}={}) {
    this.path=path; this.now=now; this.leaseMs=leaseMs; this.queue=Promise.resolve();
  }
  async read() {
    try {const data=JSON.parse(await readFile(this.path,'utf8')); if(data.schema!==1 || !Array.isArray(data.decks))throw Error('Unsupported collaboration data'); return data;}
    catch(e){if(e.code==='ENOENT')return {schema:1,decks:[]};throw e;}
  }
  mutate(fn) {
    const task=this.queue.then(async()=>{const data=await this.read(), result=fn(data);await mkdir(dirname(this.path),{recursive:true});const tmp=this.path+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(data),{mode:0o600});await rename(tmp,this.path);return structuredClone(result);});
    this.queue=task.catch(()=>{});return task;
  }
  async snapshot(){await this.queue;const data=await this.read();for(const d of data.decks)for(const s of d.slides)if(s.lock?.expires<=this.now())s.lock=null;else if(s.lock)delete s.lock.session;return data.decks;}
  deck(data,id){const d=data.decks.find(d=>d.id===id);if(!d)throw Error('Презентация не найдена');return d;}
  slide(d,id){const s=d.slides.find(s=>s.id===id);if(!s)throw Error('Слайд не найден');return s;}
  active(s){return s.lock && s.lock.expires>this.now()?s.lock:null;}
  async createDeck(name,slides){return this.mutate(data=>{if(typeof name!=='string'||!name.trim()||!Array.isArray(slides)||!slides.length)throw Error('Нужны название и хотя бы один слайд');const d={id:randomUUID(),name:name.trim(),revision:1,slides:slides.map(document=>({id:randomUUID(),document,revision:1,lock:null}))};data.decks.push(d);return d;});}
  async acquire(deckId,slideId,owner,session){return this.mutate(data=>{if(!owner||!session)throw Error('Не указан пользователь или сеанс');const s=this.slide(this.deck(data,deckId),slideId), lock=this.active(s);if(lock && lock.session!==session)throw Error('Слайд занят: '+lock.owner);s.lock={owner,session,expires:this.now()+this.leaseMs};return s;});}
  async release(deckId,slideId,session){return this.mutate(data=>{const s=this.slide(this.deck(data,deckId),slideId),lock=this.active(s);if(lock && lock.session!==session)throw Error('Слайд занят другим пользователем');s.lock=null;return s;});}
  async saveSlide(deckId,slideId,session,expectedRevision,document){return this.mutate(data=>{const d=this.deck(data,deckId),s=this.slide(d,slideId),lock=this.active(s);if(!lock||lock.session!==session)throw Error('Блокировка истекла или принадлежит другому пользователю');if(s.revision!==expectedRevision)throw Error('Слайд изменился; сохраните локальную копию');s.document=document;s.revision++;d.revision++;lock.expires=this.now()+this.leaseMs;return s;});}
  async addSlide(deckId,afterId,document){return this.mutate(data=>{const d=this.deck(data,deckId),index=d.slides.findIndex(s=>s.id===afterId);if(index<0)throw Error('Слайд не найден');const slide={id:randomUUID(),document,revision:1,lock:null};d.slides.splice(index+1,0,slide);d.revision++;return slide;});}
  async removeSlide(deckId,slideId){return this.mutate(data=>{const d=this.deck(data,deckId),index=d.slides.findIndex(s=>s.id===slideId);if(index<0)throw Error('Слайд не найден');if(d.slides.length===1)throw Error('Нельзя удалить последний слайд');if(this.active(d.slides[index]))throw Error('Нельзя удалить занятый слайд');d.slides.splice(index,1);d.revision++;return {revision:d.revision};});}
  async reorder(deckId,slideId,beforeId,expectedRevision){return this.mutate(data=>{const d=this.deck(data,deckId);if(d.revision!==expectedRevision)throw Error('Порядок презентации изменился');const from=d.slides.findIndex(s=>s.id===slideId);if(from<0 || (beforeId!==null && !d.slides.some(s=>s.id===beforeId)))throw Error('Слайд не найден');if(slideId===beforeId)return {revision:d.revision};const [slide]=d.slides.splice(from,1);const to=beforeId===null?d.slides.length:d.slides.findIndex(s=>s.id===beforeId);d.slides.splice(to,0,slide);d.revision++;return {revision:d.revision};});}
  async duplicate(deckId,slideId){return this.mutate(data=>{const d=this.deck(data,deckId),index=d.slides.findIndex(s=>s.id===slideId);if(index<0)throw Error('Слайд не найден');const document=structuredClone(d.slides[index].document),ids=new Map();const assign=node=>{if(!node||typeof node!=='object')return;if(Array.isArray(node)){node.forEach(assign);return;}if(typeof node.id==='string' && node.id){const old=node.id;node.id=randomUUID();ids.set(old,node.id);}Object.values(node).forEach(assign);};const reconnect=node=>{if(!node||typeof node!=='object')return;if(Array.isArray(node)){node.forEach(reconnect);return;}for(const [key,value] of Object.entries(node)){if(key!=='id' && /Id$/i.test(key) && typeof value==='string' && ids.has(value))node[key]=ids.get(value);else if(/Ids$/i.test(key) && Array.isArray(value))node[key]=value.map(v=>ids.get(v)||v);else reconnect(value);}};assign(document);reconnect(document);const copy={id:randomUUID(),document,revision:1,lock:null};d.slides.splice(index+1,0,copy);d.revision++;return copy;});}
}
