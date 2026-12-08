// A session represents one browser tab, even when two tabs have the same Jira user.
export class CollaborationClient {
  constructor({baseUrl,user,session=crypto.randomUUID(),fetcher=fetch,storage=localStorage}) {
    this.baseUrl=baseUrl.replace(/\/$/,'');this.user=user;this.session=session;this.fetch=fetcher;this.storage=storage;this.selected=null;this.revision=null;this.queue=Promise.resolve();
  }
  async request(path,body) {
    const response=await (0,this.fetch)(this.baseUrl+path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const result=await response.json();if(!response.ok)throw Error(result.error || 'Сервер недоступен');return result;
  }
  list(){return this.request('/decks');}
  create(name,slides){return this.request('/decks',{name,slides});}
  duplicate(deckId,slideId){return this.request('/duplicate',{deckId,slideId});}
  draftKey(deckId,slideId){return 'fcrm-collaboration-draft:'+encodeURIComponent(this.baseUrl)+':'+deckId+':'+slideId;}
  draft(deckId,slideId){const value=this.storage.getItem(this.draftKey(deckId,slideId));return value?JSON.parse(value):null;}
  async acquire(deckId,slideId){if(this.selected)throw Error('Сначала завершите редактирование текущего слайда');const slide=await this.request('/acquire',{deckId,slideId,owner:this.user,session:this.session});this.selected={deckId,slideId};this.revision=slide.revision;return slide;}
  async renew(){if(!this.selected)return;return this.request('/acquire',{...this.selected,owner:this.user,session:this.session});}
  save(document){
    if(!this.selected)return Promise.reject(Error('Слайд не выбран для редактирования'));
    const target={...this.selected},data=structuredClone(document),key=this.draftKey(target.deckId,target.slideId),id=crypto.randomUUID();
    try{this.storage.setItem(key,JSON.stringify({document:data,revision:this.revision,id}));}catch(e){return Promise.reject(Error('Не удалось сохранить локальную копию: '+e.message));}
    const operation=this.queue.then(async()=>{if(!this.selected || this.selected.deckId!==target.deckId || this.selected.slideId!==target.slideId)throw Error('Слайд больше не редактируется');const slide=await this.request('/save',{...target,session:this.session,revision:this.revision,document:data});this.revision=slide.revision;const stored=this.draft(target.deckId,target.slideId);if(stored?.id===id)this.storage.removeItem(key);return slide;});
    this.queue=operation;return operation;
  }
  async release(){await this.queue;if(!this.selected)return;const selected=this.selected;await this.request('/release',{...selected,session:this.session});this.selected=null;this.revision=null;}
}
