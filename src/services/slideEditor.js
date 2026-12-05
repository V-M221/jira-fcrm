/** Standalone slide editor packaged into the extension's content script. */
export function createSlideEditor() {
  'use strict';
  const STORAGE_KEY = 'fcrm.slide-editor.v1';
  const DB_NAME = 'fcrm-slide-deck', DB_STORE = 'decks', DB_KEY = 'current';
  const WIDTH = 1280, HEIGHT = 720, MARGIN = 53.44, GAP = 19.62;
  const TEXT_FONT = '"FCRM Slide Text", Arial, sans-serif';
  const DISPLAY_FONT = '"FCRM Slide Display", Arial, sans-serif';
  const WEIGHTS = [300, 400, 700];
  const layouts = {'1':[1], '2':[1,1], '2-asym':[13,17.5], '3':[1,1,1]};
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const uid = () => 's' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const weight = (value, fallback = 400) => WEIGHTS.includes(Number(value)) ? Number(value) : fallback;
  const font = (value, size, family = DISPLAY_FONT, fallback = 400) => weight(value, fallback) + ' ' + size + 'px ' + family;
  const validColor = (color, fallback) => /^#[0-9a-f]{6}$/i.test(color || '') ? color : fallback;
  const newDoc = (template='content') => ({
    schema:1, template, title:template==='cover'?'Заголовок презентации':'ЗАГОЛОВОК СЛАЙДА',
    section:'Технологии CX\nCRM', coverSubtitle:'', coverSpeakers:'', coverDate:'', layout:'3', columns:[[],[],[]]
  });
  const badge = () => ({enabled:false, text:'В работе', color:'#2559F6', due:'', compound:false, position:'top'});
  const createItem = type => ({
    id:uid(), type, title:({group:'Группа', accent:'Акцентная шапка', text:'Текстовый блок', image:'Изображение', island:'Новый остров'})[type] || 'Новая карточка',
    body:'', color:'#AEFF65', badge:badge(), children:type === 'group' ? [] : undefined, innerColumns:1, image:'', imageName:''
  });
  const createTableRow = kind => kind === 'section'
    ? {id:uid(), kind:'section', text:'Новый раздел', weight:700}
    : {id:uid(), kind:'item', number:'', text:'Новый пункт', highlight:'', numberWeight:400, textWeight:400, highlightWeight:700};
  const images = new Map(), mounted = new WeakSet(), imageRequests = new WeakMap();
  let doc = newDoc(), firstSlide = {id:uid(),document:doc}, deck = {schema:1,activeId:firstSlide.id,slides:[firstSlide]};
  let selected = null, container = null, saved = false, corrupt = false, storageError = '', message = '', messageKind = 'info', preview = false, hits = [], problems = [];
  let initialNote = 'Новый слайд', pendingConfirm = null, activeTableRow = null, fontsReady = Promise.resolve(), fontWarning = '', viewportBound = false, fitFrame = 0, canvasZoom = 1, addType = 'group', addColumn = 0, layoutObserver = null;
  const sectionState = new Map();let lastInspectorKey='',confirmReturnFocus='';
  let db = null, ready = false, openPending = null, initializationPending = null, expectedRevision = null, corruptBackup = null, corruptSource = '', localRevision = 0, savedRevision = 0, writing = false, conflict = false, saveFailed = false;
  let committedLegacyDigest = null, desiredLegacyDigest = null, legacyNotice = null, legacyCheckError = '', legacyCheckBlocked = false, legacyChecking = false, legacyRecheckPending = null;

  function validDocument(value) {
    if (!value || typeof value !== 'object' || value.schema !== 1 || typeof value.title !== 'string' || typeof value.section !== 'string' ||
        (value.template !== undefined && !['content','cover'].includes(value.template)) ||
        ['coverSubtitle','coverSpeakers','coverDate'].some(key=>value[key]!==undefined && typeof value[key]!=='string') ||
        !Object.hasOwn(layouts,value.layout) || !Array.isArray(value.columns) || value.columns.length !== layouts[value.layout].length) return false;
    const ids = new Set(), rowIds = new Set(), allowed = new Set(['text','card','accent','group','island','image']);
    const validWeight = v => v === undefined || WEIGHTS.includes(Number(v));
    if (!validWeight(value.titleWeight) || !validWeight(value.sectionWeight) ||
        !validWeight(value.coverSubtitleWeight) || !validWeight(value.coverSpeakersWeight) || !validWeight(value.coverDateWeight)) return false;
    function validTable(table) {
      if (!table || typeof table !== 'object' || !['single','double'].includes(table.layout) || !Array.isArray(table.rows)) return false;
      return table.rows.every(row => {
        if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id || rowIds.has(row.id)) return false;
        rowIds.add(row.id);
        if (row.kind === 'section') return typeof row.text === 'string' && validWeight(row.weight);
        return row.kind === 'item' && typeof row.number === 'string' && typeof row.text === 'string' &&
          (row.highlight === undefined || typeof row.highlight === 'string') &&
          validWeight(row.numberWeight) && validWeight(row.textWeight) && validWeight(row.highlightWeight);
      });
    }
    function validItem(item, inside = false, depth = 0) {
      if (depth > 32 || !item || typeof item !== 'object' || !allowed.has(item.type) ||
          (inside && !['island','accent','group'].includes(item.type)) || (!inside && item.type === 'island') ||
          typeof item.id !== 'string' || !item.id || ids.has(item.id) || typeof item.title !== 'string' ||
          typeof item.body !== 'string' || typeof item.color !== 'string' || !validWeight(item.titleWeight) ||
          !validWeight(item.bodyWeight) || (item.titleColor !== undefined && typeof item.titleColor !== 'string')) return false;
      ids.add(item.id);
      if (item.image !== undefined && (typeof item.image !== 'string' || (item.image && !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(item.image)))) return false;
      if (item.imageName !== undefined && typeof item.imageName !== 'string') return false;
      if (item.imageMode !== undefined && !['inline','contain','cover'].includes(item.imageMode)) return false;
      if (item.imageShade !== undefined && (!Number.isFinite(Number(item.imageShade)) || Number(item.imageShade)<0 || Number(item.imageShade)>80)) return false;
      if (item.badge !== undefined) {
        const b = item.badge;
        if (!b || typeof b !== 'object' || typeof b.enabled !== 'boolean' || typeof b.text !== 'string' ||
            typeof b.color !== 'string' || typeof b.due !== 'string' || typeof b.compound !== 'boolean' ||
            (b.position !== undefined && !['top','bottom'].includes(b.position)) || !validWeight(b.textWeight) || !validWeight(b.dueWeight)) return false;
      }
      if (item.table !== undefined && !validTable(item.table)) return false;
      if (item.type === 'group') return Array.isArray(item.children) && (item.innerColumns === undefined || [1,2,3].includes(Number(item.innerColumns))) && item.children.every(child => validItem(child,true,depth+1));
      return item.children === undefined || (Array.isArray(item.children) && item.children.length === 0);
    }
    return value.columns.every(column => Array.isArray(column) && column.every(item => validItem(item)));
  }
  function validDeck(value) {
    if (!value || value.schema!==1 || !Array.isArray(value.slides) || !value.slides.length || typeof value.activeId!=='string') return false;
    const ids=new Set();
    return value.slides.every(slide=>{
      if(!slide || typeof slide.id!=='string' || !slide.id || ids.has(slide.id) || !validDocument(slide.document))return false;
      ids.add(slide.id);return true;
    }) && ids.has(value.activeId);
  }
  function openDatabase() {
    if (db) return Promise.resolve(db);
    if (openPending) return openPending;
    openPending = new Promise((resolve,reject) => {
      let request;
      try { request = indexedDB.open(DB_NAME,1); } catch(error) { reject(error); return; }
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE); };
      request.onerror = () => reject(request.error || new Error('IndexedDB unavailable'));
      request.onblocked = () => reject(new Error('IndexedDB blocked'));
      request.onsuccess = () => {
        db=request.result;
        db.onversionchange=()=>{db.close();db=null;};
        resolve(db);
      };
    }).finally(()=>{openPending=null;});
    return openPending;
  }
  function readDatabase(database) {
    return new Promise((resolve,reject)=>{
      let tx,record;
      try {
        tx=database.transaction(DB_STORE,'readonly');
        const request=tx.objectStore(DB_STORE).get(DB_KEY);
        request.onsuccess=()=>{record=request.result;};
      } catch(error) {reject(error);return;}
      tx.oncomplete=()=>resolve(record);
      tx.onerror=()=>reject(tx.error || new Error('IndexedDB read failed'));
      tx.onabort=()=>reject(tx.error || new Error('IndexedDB read aborted'));
    });
  }
  async function readLegacySnapshot() {
    const raw=localStorage.getItem(STORAGE_KEY);if(raw===null)return null;
    if(!globalThis.crypto?.subtle)throw new Error('Не удалось проверить старый черновик');
    const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
    const digest=[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');
    let restored=null;try {const candidate=JSON.parse(raw);if(validDocument(candidate))restored=candidate;}catch(error){}
    return {raw,digest,document:restored,state:'available'};
  }
  function restoreLegacy(snapshot) {
    if(!snapshot)return;
    if(!snapshot.document){corruptBackup=snapshot.raw;corruptSource='legacy';throw new Error('Формат черновика не распознан');}
    doc=snapshot.document;firstSlide={id:uid(),document:doc};deck={schema:1,activeId:firstSlide.id,slides:[firstSlide]};
    saved=true;initialNote='Черновик восстановлен в этом браузере';
  }
  async function initialize() {
    try {
      const database=await openDatabase(), record=await readDatabase(database);
      if(record!==undefined) {
        if(!record || !Number.isSafeInteger(record.revision) || record.revision<1 || !validDeck(record.deck)) {
          corrupt=true;corruptSource='database';
          try {corruptBackup=JSON.stringify(record,null,2);}catch(error){corruptBackup=null;}
          if(Number.isSafeInteger(record?.revision) && record.revision>=0)expectedRevision=record.revision;
          else {try {expectedRevision={corrupt:JSON.stringify(record)};}catch(error){expectedRevision=null;}}
          try {legacyNotice=await readLegacySnapshot();legacyCheckBlocked=!!legacyNotice;}
          catch(error){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Исходные данные сохранены; повторите проверку.';}
          throw new Error('Формат презентации не распознан');
        }
        expectedRevision=record.revision;deck=record.deck;doc=deck.slides.find(slide=>slide.id===deck.activeId).document;
        committedLegacyDigest=record.legacyDigest ?? null;desiredLegacyDigest=committedLegacyDigest;
        saved=true;initialNote='Презентация восстановлена в этом браузере';
        try {
          const legacy=await readLegacySnapshot();
          if(legacy && (record.legacyDigest===undefined || legacy.digest!==record.legacyDigest)){legacyNotice=legacy;legacyCheckBlocked=true;storageError='Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.';}
        } catch(error) {legacyCheckBlocked=true;saveFailed=true;storageError='Не удалось проверить старый черновик. Изменения останутся в этом окне до повторной проверки.';legacyCheckError=storageError;}
      } else {
        expectedRevision=0;
        let legacy;
        try {legacy=await readLegacySnapshot();}catch(error){legacyCheckBlocked=true;throw error;}
        desiredLegacyDigest=legacy?.digest ?? null;
        try {restoreLegacy(legacy);} catch(error) {corrupt=true;legacyNotice=legacy;legacyCheckBlocked=!!legacy;throw error;}
      }
    } catch(error) {
      if(!corrupt && expectedRevision===null) {
        try {
          const legacy=await readLegacySnapshot();desiredLegacyDigest=legacy?.digest ?? null;
          try {restoreLegacy(legacy);}catch(legacyError){corrupt=true;legacyNotice=legacy;legacyCheckBlocked=!!legacy;}
        } catch(legacyError) {legacyCheckBlocked=true;}
      }
      saved=false;saveFailed=true;
      storageError=corrupt?'Не удалось прочитать сохранённую презентацию. Исходная запись сохранена.':
        legacyCheckBlocked?'Не удалось проверить старый черновик. Изменения останутся в этом окне; повторите проверку перед сохранением.':
        'Локальное хранилище недоступно. Изменения останутся в этом окне; повторите сохранение.';
      initialNote='Не удалось восстановить презентацию';
    } finally { ready=true;render(); }
  }
  window.addEventListener('beforeunload', event => { if (!saved && localRevision>savedRevision) { event.preventDefault(); event.returnValue = ''; } });
  function save() {
    exportErrors=[];container?.querySelector('[data-se-export-errors]')?.remove();
    const active=deck.slides.find(slide=>slide.id===deck.activeId);if(active)active.document=doc;
    localRevision++;saved=false;saveFailed=false;
    if (!conflict && !corrupt && !legacyCheckBlocked) { storageError='';pumpSave(); }
    else if(legacyCheckBlocked){saveFailed=true;storageError=legacyChecking?'Проверяем старый черновик. Изменения остаются в этом окне.':legacyNotice?.state==='available'?'Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.':'Не удалось проверить старый черновик. Изменения остаются в этом окне; повторите проверку перед сохранением.';}
    updateStatus();
  }
  function pumpSave() {
    if (!ready || writing || conflict || corrupt || saveFailed || legacyCheckBlocked || legacyChecking || localRevision===savedRevision) return;
    if (!db || expectedRevision===null) {saveFailed=true;storageError='Локальное хранилище недоступно. Изменения остаются в этом окне; повторите сохранение.';updateStatus();return;}
    let snapshot;try {snapshot=JSON.parse(JSON.stringify(deck));}catch(error){saveFailed=true;storageError='Не удалось подготовить сохранение. Изменения остаются в этом окне.';updateStatus();return;}
    const thisRevision=localRevision, expected=expectedRevision, snapshotLegacyDigest=desiredLegacyDigest, nextRevision=typeof expected==='number'?expected+1:1;writing=true;updateStatus();
    let tx,wasConflict=false;
    try {
      tx=db.transaction(DB_STORE,'readwrite');
      const store=tx.objectStore(DB_STORE),request=store.get(DB_KEY);
      request.onsuccess=()=>{
        try {
          const old=request.result,actual=old===undefined?0:old?.revision;
          const matches=typeof expected==='object' && expected!==null ? JSON.stringify(old)===expected.corrupt : actual===expected;
          if(!matches){wasConflict=true;tx.abort();return;}
          store.put({revision:nextRevision,deck:snapshot,legacyDigest:snapshotLegacyDigest},DB_KEY);
        } catch(error) {tx.abort();}
      };
    } catch(error) {
      writing=false;saveFailed=true;storageError='Не удалось сохранить презентацию. Изменения остаются в этом окне; повторите сохранение.';updateStatus();return;
    }
    tx.oncomplete=()=>{
      writing=false;expectedRevision=nextRevision;savedRevision=thisRevision;
      committedLegacyDigest=snapshotLegacyDigest;
      if(legacyNotice?.state==='pending' && legacyNotice.digest===committedLegacyDigest) {
        const decision=legacyNotice.decision;legacyNotice=null;
        setMessage(decision==='restored'?'Старый черновик восстановлен.':decision==='added'?'Старый черновик добавлен отдельным слайдом.':'Старый черновик не перенесён; исходная запись сохранена.');
        if(container)render();
      }
      saved=localRevision===savedRevision;storageError='';updateStatus();if(!saved)pumpSave();
    };
    const failed=()=>{
      writing=false;saved=false;saveFailed=true;
      if(wasConflict){conflict=true;storageError='Презентация изменилась в другой вкладке. Ваши изменения не перезаписаны: скачайте свою копию перед загрузкой сохранённой версии.';}
      else storageError='Не удалось сохранить презентацию. Изменения остаются в этом окне; освободите место и повторите сохранение.';
      updateStatus();if(container)render();
    };
    tx.onabort=failed;tx.onerror=()=>{};
  }
  async function retrySave() {
    if(conflict || corrupt)return;
    if(legacyCheckBlocked) {await recheckLegacy();return;}
    try {
      const database=await openDatabase();
      if(expectedRevision===null) {
        const record=await readDatabase(database);
        if(record!==undefined){conflict=true;storageError='В хранилище есть другая версия. Скачайте свою копию перед её загрузкой.';render();return;}
        expectedRevision=0;
      }
      saveFailed=false;storageError='';if(localRevision===savedRevision){localRevision++;saved=false;}
      updateStatus();pumpSave();
    } catch(error) {saveFailed=true;storageError='Хранилище по-прежнему недоступно. Данные остаются в этом окне.';updateStatus();}
  }
  function updateStatus() {
    if (!container) return;
    const el = container.querySelector('[data-se-save]');
    if (el) { el.textContent = storageError || (saved ? 'Сохранено в этом браузере' : writing || localRevision>savedRevision ? 'Сохранение…' : initialNote); el.classList.toggle('se-error',!!storageError); }
    const retry = container.querySelector('[data-se-retry]'); if (retry) {retry.hidden = !storageError || corrupt || conflict;retry.disabled=legacyChecking;}
    const notice = container.querySelector('[data-se-font-notice]'); if (notice) { notice.hidden = !fontWarning; notice.textContent = fontWarning; }
    fitCanvas();scheduleFit();
  }
  function installFonts() {
    if (!document.getElementById('fcrm-slide-fonts')) {
      const style = document.createElement('style'); style.id = 'fcrm-slide-fonts';
      style.textContent =
        '@font-face{font-family:"FCRM Slide Text";src:local("GT Eesti Pro Text Light");font-style:normal;font-weight:300;}' +
        '@font-face{font-family:"FCRM Slide Text";src:local("GT Eesti Pro Text"),local("GT Eesti Pro Text Book");font-style:normal;font-weight:400;}' +
        '@font-face{font-family:"FCRM Slide Text";src:local("GT Eesti Pro Text Bold");font-style:normal;font-weight:700;}' +
        '@font-face{font-family:"FCRM Slide Display";src:local("GT Eesti Pro Display Light");font-style:normal;font-weight:300;}' +
        '@font-face{font-family:"FCRM Slide Display";src:local("GT Eesti Pro Display");font-style:normal;font-weight:400;}' +
        '@font-face{font-family:"FCRM Slide Display";src:local("GT Eesti Pro Display Bold");font-style:normal;font-weight:700;}';
      document.head.appendChild(style);
    }
    if (!document.fonts || !document.fonts.load) return;
    const requests = ['300 40px "FCRM Slide Text"','400 40px "FCRM Slide Text"','700 40px "FCRM Slide Text"',
      '300 16px "FCRM Slide Display"','400 16px "FCRM Slide Display"','700 18px "FCRM Slide Display"'];
    fontsReady = Promise.all(requests.map(request => document.fonts.load(request,'Планы CRM').catch(() => []))).then(results => {
      fontWarning = results.every(found => found.length) ? '' : 'GT Eesti недоступен в браузере: используется системная замена. Предпросмотр и PDF используют одинаковый шрифт.';
      updateStatus(); redraw();
    });
  }
  function find(id) {
    function visit(list,column,parent,depth) {
      for (let index=0; index<list.length; index++) {
        const item=list[index];
        if (item.id === id) return {item,list,index,column,parent,depth};
        if (item.type === 'group') {
          const nested=visit(item.children || [],column,item,depth+1);
          if (nested) return nested;
        }
      }
      return null;
    }
    for (let column=0; column<doc.columns.length; column++) {
      const result=visit(doc.columns[column],column,null,0); if (result) return result;
    }
    return null;
  }
  function containsItem(candidate) {
    function has(list){return list.some(item=>item===candidate || (item.type==='group' && has(item.children || [])));}
    return deck.slides.some(slide=>slide.document.columns.some(has));
  }
  function roundRect(ctx,x,y,w,h,r,fill) {
    if (w <= 0 || h <= 0) return;
    r=Math.max(0,Math.min(r,w/2,h/2)); ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); ctx.fillStyle=fill; ctx.fill();
  }
  function splitLines(ctx,input,maxWidth) {
    maxWidth=Math.max(1,maxWidth);
    const paragraphs=String(input || '').replace(/\r/g,'').split('\n'), result=[];
    for (const paragraph of paragraphs) {
      if (!paragraph) { result.push(''); continue; }
      let line='';
      for (const word of paragraph.split(/\s+/)) {
        if (!word) continue;
        const combined=line ? line+' '+word : word;
        if (ctx.measureText(combined).width <= maxWidth) { line=combined; continue; }
        if (line) { result.push(line); line=''; }
        let chunk='';
        for (const ch of word) {
          if (chunk && ctx.measureText(chunk+ch).width > maxWidth) { result.push(chunk); chunk=ch; } else chunk+=ch;
        }
        line=chunk;
      }
      result.push(line);
    }
    return result;
  }
  function badgeInk(color) {
    const s=validColor(color,'#2559F6');
    const channel=part=>{const n=parseInt(part,16)/255;return n<=0.04045?n/12.92:Math.pow((n+0.055)/1.055,2.4);};
    const luminance=.2126*channel(s.slice(1,3))+.7152*channel(s.slice(3,5))+.0722*channel(s.slice(5,7));
    return (luminance+.05)/.05 >= 1.05/(luminance+.05) ? '#000000' : '#ffffff';
  }
  function loadedImage(url) {
    if (!url) return null;
    if (!images.has(url)) {
      const img=new Image(), entry={img,ready:false,failed:false,promise:null}; images.set(url,entry);
      entry.promise=new Promise(resolve=>{
        img.onload=()=>{entry.ready=true;redraw();resolve(true);};
        img.onerror=()=>{entry.failed=true;redraw();resolve(false);};
      });img.src=url;
    }
    return images.get(url);
  }
  function draw(canvas, documentValue, opts={}) {
    const scale=opts.scale || 1; canvas.width=WIDTH*scale; canvas.height=HEIGHT*scale;
    const cover=documentValue.template==='cover';
    const ctx=canvas.getContext('2d'); ctx.scale(scale,scale); ctx.fillStyle=cover?'#AEFF65':'#0c0e10'; ctx.fillRect(0,0,WIDTH,HEIGHT);
    const bad=[], hit=[];
    const issue=(id,label) => {if (!bad.some(v=>v.id===id && v.label===label)) bad.push({id,label});};
    ctx.textBaseline='top'; ctx.textAlign='left';

    const section=[];
    for(const paragraph of String(documentValue.section || '').replace(/\r/g,'').split('\n')) {
      let remaining=paragraph.replace(/\s+/g,' ').trim();
      if(!remaining){section.push('');continue;}
      while(remaining) {
        ctx.font=font(documentValue.sectionWeight,section.length ? 19 : 21,DISPLAY_FONT,700);
        const line=splitLines(ctx,remaining,165)[0] || '';
        if(!line){section.push(remaining);break;}
        section.push(line);remaining=remaining.slice(line.length).trimStart();
      }
    }
    if (section.length>2) issue('section','Левый заголовок не помещается');
    section.slice(0,2).forEach((line,i)=>{
      ctx.font=font(documentValue.sectionWeight,i ? 19 : 21,DISPLAY_FONT,700);
      ctx.fillStyle=cover?'#111315':i ? '#b9bdc4' : '#ffffff'; ctx.fillText(line,MARGIN+4,35+i*22);
    });
    if(cover) {
      hit.push({id:'section',x:MARGIN,y:30,w:169,h:55});
      ctx.font=font(documentValue.titleWeight,62,TEXT_FONT,700);
      const coverLines=splitLines(ctx,documentValue.title,WIDTH-MARGIN*2-24);
      if(coverLines.length>3)issue('title','Заголовок титульного слайда не помещается');
      let yy=116;
      coverLines.slice(0,3).forEach(line=>{
        const w=Math.min(WIDTH-MARGIN*2,ctx.measureText(line).width+24);
        ctx.fillStyle='#0c0e10';ctx.fillRect(MARGIN,yy,w,70);ctx.fillStyle='#ffffff';ctx.fillText(line,MARGIN+12,yy+3);yy+=74;
      });
      hit.push({id:'title',x:MARGIN,y:116,w:WIDTH-MARGIN*2,h:Math.max(70,Math.min(3,coverLines.length)*74)});
      if(documentValue.coverSubtitle) {
        ctx.font=font(documentValue.coverSubtitleWeight,25,DISPLAY_FONT);const lines=splitLines(ctx,documentValue.coverSubtitle,WIDTH-MARGIN*2);
        if(lines.length>2)issue('coverSubtitle','Подзаголовок титульного слайда не помещается');
        ctx.fillStyle='#111315';lines.slice(0,2).forEach((line,i)=>ctx.fillText(line,MARGIN,yy+20+i*30));
      }
      hit.push({id:'coverSubtitle',x:MARGIN,y:yy+14,w:WIDTH-MARGIN*2,h:65});
      ctx.font=font(documentValue.coverSpeakersWeight,22,DISPLAY_FONT);const speakers=splitLines(ctx,documentValue.coverSpeakers || '',570);
      if(documentValue.coverSpeakers && speakers.length>5)issue('coverSpeakers','Список спикеров не помещается');
      if(documentValue.coverSpeakers && yy+80>HEIGHT-200)issue('coverSpeakers','Название перекрывает список спикеров');
      ctx.fillStyle='#111315';if(documentValue.coverSpeakers)speakers.slice(0,5).forEach((line,i)=>ctx.fillText(line,MARGIN,HEIGHT-190+i*26));
      hit.push({id:'coverSpeakers',x:MARGIN,y:HEIGHT-195,w:580,h:140});
      ctx.font=font(documentValue.coverDateWeight,20,DISPLAY_FONT);ctx.textAlign='right';
      if(ctx.measureText(documentValue.coverDate || '').width>250)issue('coverDate','Дата не помещается');
      ctx.fillStyle='#111315';ctx.fillText(documentValue.coverDate || '',WIDTH-MARGIN,HEIGHT-55);ctx.textAlign='left';
      hit.push({id:'coverDate',x:WIDTH-MARGIN-250,y:HEIGHT-60,w:250,h:28});
      if(opts.select && selected){const box=[...hit].reverse().find(e=>e.id===selected);if(box){ctx.strokeStyle='#4b8aff';ctx.lineWidth=3;ctx.strokeRect(box.x-2,box.y-2,box.w+4,box.h+4);}}
      return {hits:hit,problems:bad};
    }
    ctx.font=font(documentValue.titleWeight,40,TEXT_FONT,700);
    const maxTitle=WIDTH-MARGIN*2-178, title=splitLines(ctx,documentValue.title,maxTitle-14);
    if (title.length>1) issue('title','Заголовок не помещается в одну строку');
    const first=title[0] || '', titleWidth=Math.min(maxTitle,Math.max(14,ctx.measureText(first).width+14));
    ctx.fillStyle='#AEFF65';ctx.fillRect(MARGIN+174,32,titleWidth,48);
    ctx.save();ctx.beginPath();ctx.rect(MARGIN+174,32,titleWidth,48);ctx.clip();ctx.fillStyle='#0b0d0e';ctx.fillText(first,MARGIN+181,35);ctx.restore();
    hit.push({id:'section',x:MARGIN,y:30,w:169,h:55},{id:'title',x:MARGIN+174,y:32,w:maxTitle,h:48});

    function measureBadge(item,available) {
      const b=item.badge;
      if (!b?.enabled || (!b.text && !(b.compound && b.due))) return null;
      const width=b.compound ? 112 : 83, height=b.compound ? 38 : 20;
      if (width>available) issue(item.id,'Бейдж «'+(item.title || 'элемент')+'» не помещается в ширину');
      ctx.font=font(b.textWeight,11,DISPLAY_FONT);
      if (ctx.measureText(b.text || '').width>width-10) issue(item.id,'Название бейджа «'+(item.title || 'элемент')+'» не помещается');
      if (b.compound) {
        ctx.font=font(b.dueWeight,11,DISPLAY_FONT);
        if (ctx.measureText(b.due || '').width>width-14) issue(item.id,'Срок бейджа «'+(item.title || 'элемент')+'» не помещается');
      }
      return {data:b,width,height,position:b.position === 'bottom' ? 'bottom' : 'top'};
    }
    function drawBadge(info,x,y,owner) {
      if (!info) return;
      const b=info.data, color=validColor(b.color,'#2559F6');
      ctx.save();ctx.beginPath();ctx.rect(owner.x,owner.y,owner.w,owner.h);ctx.clip();
      roundRect(ctx,x,y,info.width,info.height,b.compound?7:5,color);
      ctx.save();ctx.textAlign='center';ctx.textBaseline='top';ctx.beginPath();ctx.rect(x+5,y+2,info.width-10,b.compound?15:16);ctx.clip();
      ctx.fillStyle=badgeInk(color);ctx.font=font(b.textWeight,11,DISPLAY_FONT);ctx.fillText(b.text || '',x+info.width/2,y+(b.compound?3:4));ctx.restore();
      if (b.compound) {
        roundRect(ctx,x+5,y+19,info.width-10,15,4,'#0c0e10');
        ctx.save();ctx.textAlign='center';ctx.textBaseline='top';ctx.beginPath();ctx.rect(x+7,y+20,info.width-14,13);ctx.clip();
        ctx.fillStyle='#ffffff';ctx.font=font(b.dueWeight,11,DISPLAY_FONT);ctx.fillText(b.due || '',x+info.width/2,y+21);ctx.restore();
      }
      ctx.restore();
    }
    function measureHeader(item,w,pad,size) {
      const available=Math.max(1,w-pad*2), mark=measureBadge(item,available), text=String(item.title || '');
      const topMark=mark && mark.position === 'top', inline=!!topMark && (!text || available-mark.width-8>=85);
      const textWidth=Math.max(1,available-(inline && text ? mark.width+8 : 0));
      ctx.font=font(item.titleWeight,size,DISPLAY_FONT,700);
      const lines=text ? splitLines(ctx,text,textWidth) : [];
      if (lines.length>2) issue(item.id,'Заголовок «'+(item.title || 'элемент')+'» не помещается');
      const textHeight=Math.min(2,lines.length)*21;
      const height=topMark ? (inline ? Math.max(textHeight,mark.height) : textHeight+(textHeight?8:0)+mark.height) : textHeight;
      return {available,mark,inline,lines,textHeight,height,size};
    }
    function drawHeader(item,header,x,y,w,h,pad,ink) {
      ctx.font=font(item.titleWeight,header.size,DISPLAY_FONT,700);ctx.fillStyle=ink;
      header.lines.slice(0,2).forEach((line,i)=>ctx.fillText(line,x+pad,y+pad+i*21));
      if (header.mark && header.mark.position === 'top') {
        const yy=y+pad+(header.inline ? 0 : header.textHeight+(header.textHeight?8:0));
        drawBadge(header.mark,x+w-pad-header.mark.width,yy,{x,y,w,h});
      }
    }

    function wrapRuns(segments,maxWidth,size) {
      const lines=[[]]; let x=0;
      function newline(){lines.push([]);x=0;}
      function append(text,segment) {
        if (!text) return;
        ctx.font=font(segment.weight,size,DISPLAY_FONT,segment.defaultWeight || 400);
        let chunk='';
        for (const ch of text) {
          const next=chunk+ch, width=ctx.measureText(next).width;
          if (chunk && x+width>maxWidth) {
            const widthBefore=ctx.measureText(chunk).width;
            lines[lines.length-1].push({text:chunk,x,weight:segment.weight,color:segment.color,defaultWeight:segment.defaultWeight});x+=widthBefore;newline();chunk=ch;
          } else chunk=next;
        }
        if (chunk) { lines[lines.length-1].push({text:chunk,x,weight:segment.weight,color:segment.color,defaultWeight:segment.defaultWeight});x+=ctx.measureText(chunk).width; }
      }
      for (const segment of segments) {
        const tokens=String(segment.text || '').replace(/\r/g,'').match(/\n|[^\s]+|[^\S\n]+/gu) || [];
        for (const token of tokens) {
          if (token === '\n') {newline();continue;}
          const space=/^[^\S\n]+$/u.test(token);
          if (space && x===0) continue;
          ctx.font=font(segment.weight,size,DISPLAY_FONT,segment.defaultWeight || 400);
          if (x && x+ctx.measureText(token).width>maxWidth) {newline();if(space)continue;}
          append(token,segment);
        }
      }
      return lines;
    }
    function measureTable(item,available,isChild) {
      const table=item.table;
      if (!table || !table.rows.length) return {height:0,ops:[]};
      const pairCount=table.layout === 'double' ? 2 : 1, pairGap=12, pairWidth=(available-(pairCount-1)*pairGap)/pairCount;
      const numberWidth=Math.max(26,Math.min(58,pairWidth*.19)), textWidth=Math.max(1,pairWidth-numberWidth-6);
      if (pairWidth<85 || textWidth<35) issue(item.id,'Таблица «'+(item.title || 'остров')+'» не помещается по ширине');
      const size=isChild?14:15,lineHeight=18,ops=[];let y=0,index=0;
      function point(row,x) {
        ctx.font=font(row.numberWeight,size,DISPLAY_FONT);const numbers=splitLines(ctx,row.number,numberWidth);
        const textSegments=[{text:row.text,weight:row.textWeight,color:'#ffffff'}];
        if (row.highlight) textSegments.push({text:(row.text ? ' ' : '')+row.highlight,weight:row.highlightWeight,color:'#AEFF65',defaultWeight:700});
        const lines=wrapRuns(textSegments,textWidth,size);
        return {row,x,numbers,lines,height:Math.max(numbers.length,lines.length,1)*lineHeight+3};
      }
      while (index<table.rows.length) {
        const row=table.rows[index];
        if (row.kind === 'section') {
          ctx.font=font(row.weight,size,DISPLAY_FONT,700);const lines=splitLines(ctx,row.text,available);
          lines.forEach((text,i)=>ops.push({text,x:0,y:y+i*lineHeight,size,weight:row.weight,color:'#AEFF65',fallback:700}));
          y+=Math.max(1,lines.length)*lineHeight+3;index++;continue;
        }
        const items=[];while(index<table.rows.length && table.rows[index].kind === 'item') items.push(table.rows[index++]);
        const leftCount=pairCount===2 ? Math.ceil(items.length/2) : items.length;
        const rightCount=pairCount===2 ? items.length-leftCount : 0;
        for(let i=0;i<Math.max(leftCount,rightCount);i++) {
          const rowPoints=[];
          if(i<leftCount)rowPoints.push(point(items[i],0));
          if(i<rightCount)rowPoints.push(point(items[leftCount+i],pairWidth+pairGap));
          const rowHeight=Math.max(...rowPoints.map(p=>p.height));
          for(const p of rowPoints) {
            p.numbers.forEach((text,line)=>ops.push({text,x:p.x,y:y+line*lineHeight,size,weight:p.row.numberWeight,color:'#ffffff'}));
            p.lines.forEach((runs,line)=>runs.forEach(run=>ops.push({text:run.text,x:p.x+numberWidth+6+run.x,y:y+line*lineHeight,size,weight:run.weight,color:run.color,fallback:run.defaultWeight})));
          }
          y+=rowHeight;
        }
      }
      return {height:y,ops};
    }
    function measureBlock(item,w,isChild=false) {
      const pad=isChild?12:15, header=measureHeader(item,w,pad,isChild?16:18), available=Math.max(1,w-pad*2);
      ctx.font=font(item.bodyWeight,isChild?14:16,DISPLAY_FONT);
      const body=item.body ? splitLines(ctx,item.body,available) : [];
      if (body.length>5) issue(item.id,'Текст «'+(item.title || 'элемент')+'» не помещается');
      const img=item.image ? loadedImage(item.image) : null;
      if (img && (!img.ready || img.failed)) issue(item.id,img.failed?'Не удалось открыть изображение «'+item.title+'»':'Изображение загружается');
      const table=measureTable(item,available,isChild);
      const backgroundImage=!!img && ['cover','contain'].includes(item.imageMode);
      let cursor=pad+header.height;
      if (img && !backgroundImage) cursor+=(header.height?10:0)+95;
      if (body.length) cursor+=(cursor>pad?10:0)+Math.min(5,body.length)*19;
      if (table.height) cursor+=(cursor>pad?10:0)+table.height;
      if (header.mark && header.mark.position === 'bottom') cursor+=(cursor>pad?8:0)+header.mark.height;
      return {pad,header,body,img,table,backgroundImage,h:Math.max(backgroundImage?150:isChild?55:82,cursor+pad)};
    }
    function drawBlock(item,x,y,w,isChild=false) {
      const data=measureBlock(item,w,isChild), pad=data.pad;
      if(y+data.h>HEIGHT-29)issue(item.id,'Элемент «'+(item.title || 'без названия')+'» не помещается на слайде');
      if (item.type !== 'text') roundRect(ctx,x,y,w,data.h,isChild?8:15,item.type==='accent'?validColor(item.color,'#AEFF65'):isChild?'#0c0e10':'#1d1f23');
      if(data.backgroundImage && data.img?.ready) {
        const image=data.img.img,ratio=item.imageMode==='cover'?Math.max(w/image.width,data.h/image.height):Math.min(w/image.width,data.h/image.height);
        ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,data.h,isChild?8:15);ctx.clip();
        ctx.drawImage(image,x+(w-image.width*ratio)/2,y+(data.h-image.height*ratio)/2,image.width*ratio,image.height*ratio);
        if(item.title || item.body || data.table.height || data.header.mark){ctx.fillStyle='rgba(0,0,0,'+(Number(item.imageShade ?? 60)/100)+')';ctx.fillRect(x,y,w,data.h);}
        ctx.restore();
      }
      const accentInk=item.type==='accent'?badgeInk(validColor(item.color,'#AEFF65')):'#ffffff';
      const headingInk=item.type==='accent' ? accentInk : validColor(item.titleColor,'#ffffff');
      drawHeader(item,data.header,x,y,w,data.h,pad,headingInk);
      let cy=y+pad+data.header.height;
      if (data.img && !data.backgroundImage) {
        if(cy>y+pad)cy+=10;
        if (data.img.ready) {const img=data.img.img,iw=Math.max(1,w-pad*2),factor=Math.min(iw/img.width,95/img.height);ctx.drawImage(img,x+pad+(iw-img.width*factor)/2,cy+(95-img.height*factor)/2,img.width*factor,img.height*factor);}
        cy+=95;
      }
      if (data.body.length) {
        if(cy>y+pad)cy+=10;ctx.font=font(item.bodyWeight,isChild?14:16,DISPLAY_FONT);ctx.fillStyle=accentInk;
        data.body.slice(0,5).forEach((line,i)=>ctx.fillText(line,x+pad,cy+i*19));cy+=Math.min(5,data.body.length)*19;
      }
      if (data.table.height) {
        if(cy>y+pad)cy+=10;
        for(const op of data.table.ops){ctx.font=font(op.weight,op.size,DISPLAY_FONT,op.fallback || 400);ctx.fillStyle=op.color;ctx.fillText(op.text,x+pad+op.x,cy+op.y);}
        cy+=data.table.height;
      }
      if (data.header.mark && data.header.mark.position === 'bottom') {
        drawBadge(data.header.mark,x+w-pad-data.header.mark.width,y+data.h-pad-data.header.mark.height,{x,y,w,h:data.h});
      }
      hit.push({id:item.id,x,y,w,h:data.h});return data.h;
    }
    function measureGroup(item,w,depth=0) {
      const pad=12,header=measureHeader(item,w,pad,18),count=Math.max(1,Math.min(3,Number(item.innerColumns)||1));
      const childW=Math.max(1,(w-pad*2-(count-1)*8)/count),children=item.children || [],rows=[];
      if(childW<45 && children.length)issue(item.id,'Вложенная группа «'+(item.title || 'без названия')+'» слишком узкая');
      let cursor=pad+header.height;
      if(children.length && header.height)cursor+=10;
      for(let i=0;i<children.length;i+=count){
        const row=children.slice(i,i+count);
        const rowH=Math.max(...row.map(child=>child.type==='group'?measureGroup(child,childW,depth+1).h:measureBlock(child,childW,true).h));
        rows.push({children:row,height:rowH});cursor+=rowH;if(i+count<children.length)cursor+=8;
      }
      if(header.mark && header.mark.position==='bottom')cursor+=(cursor>pad?8:0)+header.mark.height;
      return {pad,header,rows,childW,h:Math.max(2*pad,cursor+pad)};
    }
    function drawGroup(item,x,y,w,depth=0) {
      const group=measureGroup(item,w,depth),pad=group.pad;
      roundRect(ctx,x,y,w,group.h,depth%2 ? 10 : 15,depth%2 ? '#272a2e' : '#1d1f23');
      drawHeader(item,group.header,x,y,w,group.h,pad,validColor(item.titleColor,'#ffffff'));
      hit.push({id:item.id,x,y,w,h:group.h});
      let yy=y+pad+group.header.height;if(group.rows.length && group.header.height)yy+=10;
      for(const row of group.rows) {
        row.children.forEach((child,index)=>{
          const childX=x+pad+index*(group.childW+8);
          if(child.type==='group')drawGroup(child,childX,yy,group.childW,depth+1);else drawBlock(child,childX,yy,group.childW,true);
        });
        yy+=row.height+8;
      }
      if(group.rows.length)yy-=8;
      if(group.header.mark && group.header.mark.position==='bottom') {
        drawBadge(group.header.mark,x+w-pad-group.header.mark.width,y+group.h-pad-group.header.mark.height,{x,y,w,h:group.h});
      }
      if(y+group.h>HEIGHT-29)issue(item.id,'Элемент «'+(item.title || 'без названия')+'» не помещается на слайде');
      return group.h;
    }
    const widths=layouts[documentValue.layout], available=WIDTH-MARGIN*2-GAP*(widths.length-1), total=widths.reduce((a,b)=>a+b,0);let x=MARGIN;
    for(let i=0;i<widths.length;i++) {
      const w=available*widths[i]/total;let y=116;
      for(const item of documentValue.columns[i] || []) {
        const h=item.type==='group'?drawGroup(item,x,y,w):drawBlock(item,x,y,w);
        if(y+h>HEIGHT-29)issue(item.id,'Элемент «'+(item.title || 'без названия')+'» не помещается на слайде');
        y+=h+12;
      }
      x+=w+GAP;
    }
    if(opts.select && selected){const box=[...hit].reverse().find(e=>e.id===selected);if(box){ctx.strokeStyle='#4b8aff';ctx.lineWidth=3;ctx.strokeRect(box.x-2,box.y-2,box.w+4,box.h+4);}}
    return {hits:hit,problems:bad};
  }

  function fitCanvas() {
    if (!container) return;
    const canvas=container.querySelector('[data-se-canvas]');if(!canvas)return;
    const wrap=canvas.parentElement;
    const viewport=window.visualViewport?.height || window.innerHeight;
    for(const side of container.querySelectorAll('.se-side')) {
      if(window.innerWidth<=700 || (side.classList.contains('se-inspector') && window.innerWidth<=1100))side.style.maxHeight='none';
      else side.style.maxHeight=Math.max(180,viewport-Math.max(0,side.getBoundingClientRect().top)-12)+'px';
    }
    const top=Math.max(0,wrap.getBoundingClientRect().top+12);
    const height=Math.max(160,viewport-top-28),availableWidth=Math.max(1,wrap.clientWidth-24);
    const fittedWidth=Math.min(availableWidth,height*WIDTH/HEIGHT);
    const canvasWidth=Math.floor(fittedWidth*canvasZoom);
    canvas.style.width=canvasWidth+'px';canvas.style.height=(canvasWidth*HEIGHT/WIDTH)+'px';
    canvas.style.maxWidth=canvasZoom>1?'none':'100%';
    canvas.style.flexShrink=canvasZoom>1?'0':'1';
    wrap.style.maxHeight=Math.floor(height+24)+'px';
    wrap.style.overflow=canvasZoom>1?'auto':'hidden';
    wrap.style.justifyContent=canvasZoom>1?'flex-start':'center';
  }
  function scheduleFit() {
    if(fitFrame)cancelAnimationFrame(fitFrame);
    fitFrame=requestAnimationFrame(()=>{fitFrame=0;fitCanvas();});
  }
  function observeLayout() {
    if(typeof ResizeObserver==='undefined' || !container)return;
    if(!layoutObserver)layoutObserver=new ResizeObserver(scheduleFit);
    layoutObserver.disconnect();
    container.querySelectorAll('.se-head,[data-se-message],[data-se-overflow],[data-se-export-errors]').forEach(element=>layoutObserver.observe(element));
  }
  function redraw() {
    if(!container)return;
    const canvas=container.querySelector('[data-se-canvas]');if(!canvas)return;
    const result=draw(canvas,doc,{select:!preview});hits=result.hits;problems=result.problems;
    const error=container.querySelector('[data-se-overflow]');
    if(error){error.hidden=!problems.length;error.innerHTML=problems.length?'<strong>Исправьте перед выгрузкой:</strong> '+problems.map(p=>'<button type="button" class="se-problem" data-se-select="'+escapeHtml(p.id)+'">'+escapeHtml(p.label)+'</button>').join(' '):'';}
    const button=container.querySelector('[data-se-action="pdf"]');if(button){button.disabled=!!problems.length;button.title=problems.length?'Исправьте отмеченные элементы':'';}
    fitCanvas();scheduleFit();
  }
  function labels(type) {return ({text:'Текст',card:'Остров',accent:'Акцентная шапка',group:'Группа',island:'Остров',image:'Изображение'})[type] || 'Элемент';}
  function layerName(item) {return labels(item.type)+': '+(item.title || 'без названия');}
  function layerAccessibleName(item,level,parents) {return layerName(item)+'. Уровень вложенности '+level+(parents.length?'. Группы: '+parents.join(' → '):'');}
  function tree() {
    function items(list,depth,parents=[]) {
      return list.map(item=>{
        const label=layerName(item),level=depth+1;
        return '<button type="button" data-se-select="'+escapeHtml(item.id)+'" data-se-depth="'+level+'" aria-pressed="'+(selected===item.id)+'" aria-label="'+escapeHtml(layerAccessibleName(item,level,parents))+'" class="se-layer '+(selected===item.id?'is-active':'')+'" style="padding-left:'+Math.min(56,10+depth*12)+'px">'+escapeHtml(label)+'</button>'+
          (item.type==='group' ? items(item.children || [],depth+1,[...parents,item.title || 'без названия']) : '');
      }).join('');
    }
    return doc.columns.map((col,i)=>'<div class="se-tree-col"><strong>Колонка '+(i+1)+'</strong>'+items(col,0)+(col.length?'':'<p class="se-hint">Пока пусто</p>')+'</div>').join('');
  }
  function syncLayerNames() {
    const left=container?.querySelector('.se-left-scroll');if(!left)return;
    const layers=new Map([...left.querySelectorAll('.se-layer[data-se-depth]')].map(layer=>[layer.dataset.seSelect,layer]));
    function visit(list,depth,parents) {
      for(const item of list){
        const layer=layers.get(item.id);
        if(layer){layer.textContent=layerName(item);layer.setAttribute('aria-label',layerAccessibleName(item,depth+1,parents));}
        if(item.type==='group')visit(item.children || [],depth+1,[...parents,item.title || 'без названия']);
      }
    }
    doc.columns.forEach(column=>visit(column,0,[]));
  }
  const palette=['#AEFF65','#2559F6','#8E86F9','#FA0F55','#1D1F23','#FFCA56'];
  const colorNames={'#AEFF65':'Зелёный','#2559F6':'Синий','#8E86F9':'Сиреневый','#FA0F55':'Розовый','#1D1F23':'Тёмный','#FFCA56':'Жёлтый'};
  function colorOptions(value) {
    const current=validColor(value,'#AEFF65').toUpperCase();
    return (palette.includes(current)?'':'<option value="'+current+'" selected>Свой цвет '+current+'</option>')+
      palette.map(c=>'<option value="'+c+'" '+(current===c?'selected':'')+'>'+colorNames[c]+'</option>').join('');
  }
  function weightOptions(value,fallback=400) {
    const current=weight(value,fallback);
    return [[300,'Тонкая'],[400,'Обычная'],[700,'Жирная']].map(([n,label])=>'<option value="'+n+'" '+(n===current?'selected':'')+'>'+label+'</option>').join('');
  }
  function weightedField(title,fieldAttr,value,weightAttr,weightValue,multiline=false,fallback=400) {
    const control=multiline?'<textarea '+fieldAttr+' rows="3">'+escapeHtml(value)+'</textarea>':'<input '+fieldAttr+' value="'+escapeHtml(value)+'">';
    return '<div class="se-field"><label>'+escapeHtml(title)+control+'</label><label class="se-weight">Толщина<select '+weightAttr+' aria-label="Толщина: '+escapeHtml(title)+'">'+weightOptions(weightValue,fallback)+'</select></label></div>';
  }
  function sectionKey(item,name){return deck.activeId+'|'+item.id+'|'+name;}
  function disclosure(item,name,title,summary,content) {
    const key=sectionKey(item,name),open=sectionState.get(key)===true;
    return '<details class="se-section se-disclosure" data-se-details="'+name+'" data-se-section-key="'+escapeHtml(key)+'" '+(open?'open':'')+'><summary><strong>'+escapeHtml(title)+'</strong><span>'+escapeHtml(summary)+'</span></summary>'+content+'</details>';
  }
  function tableEditor(item) {
    if(!item.table)return disclosure(item,'table','Таблица','Нет таблицы','<p class="se-hint">Номера, пункты и разделы внутри острова.</p><button type="button" data-se-action="add-table">+ Добавить таблицу</button>');
    const table=item.table;
    const rows=table.rows.map((row,index)=>{
      const rowId=escapeHtml(row.id),open=activeTableRow===row.id?' open':'';
      const summary=row.kind==='section'?'Раздел: '+(row.text || 'без названия'):'Пункт: '+[row.number,row.text].filter(Boolean).join(' ');
      const attr=key=>'data-se-table-row-field="'+key+'" data-se-row-id="'+rowId+'"';
      let fields='';
      if(row.kind==='section') fields=weightedField('Название раздела',attr('text'),row.text,attr('weight'),row.weight,false,700);
      else {
        fields=weightedField('Номер',attr('number'),row.number,attr('numberWeight'),row.numberWeight);
        fields+=weightedField('Текст пункта',attr('text'),row.text,attr('textWeight'),row.textWeight,true);
        fields+=weightedField('Выделение в конце строки',attr('highlight'),row.highlight || '',attr('highlightWeight'),row.highlightWeight,false,700);
      }
      return '<details class="se-table-row" data-se-table-row="'+rowId+'"'+open+'><summary>'+escapeHtml(summary)+'</summary>'+fields+
        '<div class="se-actions"><button type="button" data-se-table-row-action="up" data-se-row-id="'+rowId+'" '+(index===0?'disabled':'')+' aria-label="Строку выше">↑ Выше</button>'+
        '<button type="button" data-se-table-row-action="down" data-se-row-id="'+rowId+'" '+(index===table.rows.length-1?'disabled':'')+' aria-label="Строку ниже">↓ Ниже</button>'+
        '<button type="button" class="se-delete" data-se-table-row-action="delete" data-se-row-id="'+rowId+'">Удалить строку</button></div></details>';
    }).join('');
    return disclosure(item,'table','Таблица',table.rows.length+' строк · '+(table.layout==='double'?'2 пары':'1 пара'),'<label>Расположение<select data-se-table-layout aria-label="Расположение таблицы"><option value="single" '+(table.layout==='single'?'selected':'')+'>Одна пара колонок</option><option value="double" '+(table.layout==='double'?'selected':'')+'>Две пары колонок</option></select></label>'+
      '<p class="se-hint">В каждой паре — номер и текст. В двух парах пункты идут сверху вниз слева, затем справа.</p>'+rows+
      '<div class="se-actions"><button type="button" data-se-action="table-add-item">+ Пункт</button><button type="button" data-se-action="table-add-section">+ Раздел</button></div>'+
      '<button type="button" class="se-delete" data-se-action="delete-table">Удалить таблицу</button>');
  }
  function badgeEditor(item) {
    const b=item.badge || badge();
    let html='<label class="se-check"><input type="checkbox" data-se-badge="enabled" '+(b.enabled?'checked':'')+'> Показывать бейдж</label>';
    if(b.enabled) {
      html+=weightedField('Название статуса','data-se-badge="text"',b.text,'data-se-badge="textWeight"',b.textWeight);
      html+='<label>Цвет бейджа<select data-se-badge="color">'+colorOptions(b.color)+'</select></label>'+
        '<label>Положение<select data-se-badge="position"><option value="top" '+((b.position || 'top')==='top'?'selected':'')+'>Сверху</option><option value="bottom" '+(b.position==='bottom'?'selected':'')+'>Снизу</option></select></label>'+
        '<label class="se-check"><input type="checkbox" data-se-badge="compound" '+(b.compound?'checked':'')+'> Добавить строку срока</label>';
      if(b.compound)html+=weightedField('Срок','data-se-badge="due"',b.due,'data-se-badge="dueWeight"',b.dueWeight);
    }
    return disclosure(item,'badge','Бейдж',b.enabled?(b.text || 'Без названия')+' · '+(b.position==='bottom'?'снизу':'сверху'):'Выключен',html);
  }
  function inspector() {
    if(!selected)return '<div class="se-hint se-empty">Выберите элемент на слайде или в списке слоёв. Здесь появятся его настройки.</div>';
    if(selected==='title')return weightedField('Основной заголовок','data-se-doc="title"',doc.title,'data-se-doc="titleWeight"',doc.titleWeight,false,700);
    if(selected==='section')return weightedField('Левый заголовок','data-se-doc="section"',doc.section,'data-se-doc="sectionWeight"',doc.sectionWeight,true,700);
    if(['coverSubtitle','coverSpeakers','coverDate'].includes(selected)){
      const names={coverSubtitle:'Подзаголовок',coverSpeakers:'Спикеры',coverDate:'Дата'},key=selected;
      return weightedField(names[key],'data-se-doc="'+key+'"',doc[key] || '','data-se-doc="'+key+'Weight"',doc[key+'Weight'],key==='coverSpeakers');
    }
    const found=find(selected);if(!found)return '';
    const item=found.item,isGroup=item.type==='group';
    let html=weightedField(isGroup?'Название группы':'Заголовок','data-se-field="title"',item.title,'data-se-field="titleWeight"',item.titleWeight,false,700);
    if(item.type!=='accent') {
      const current=validColor(item.titleColor,'#ffffff').toUpperCase();
      html+='<label>Цвет заголовка<select data-se-field="titleColor"><option value="#FFFFFF" '+(current==='#FFFFFF'?'selected':'')+'>Белый</option><option value="#AEFF65" '+(current==='#AEFF65'?'selected':'')+'>Зелёный</option></select></label>';
    }
    if(!isGroup)html+=weightedField('Описание','data-se-field="body"',item.body,'data-se-field="bodyWeight"',item.bodyWeight,true);
    if(item.type==='accent') html+='<div class="se-color"><label>Цвет шапки<select data-se-field="color">'+colorOptions(item.color)+'</select></label><label>Свой цвет<input type="color" data-se-field="color" aria-label="Свой цвет шапки" value="'+validColor(item.color,'#AEFF65')+'"></label></div>';
    if(isGroup) html+='<div class="se-section"><label>Колонки внутри группы<select data-se-field="innerColumns">'+[1,2,3].map(n=>'<option value="'+n+'" '+(Number(item.innerColumns || 1)===n?'selected':'')+'>'+n+' '+(n===1?'колонка':'колонки')+'</option>').join('')+'</select></label>'+
      '<div class="se-actions"><button type="button" data-se-action="add-island">+ Остров</button><button type="button" data-se-action="add-accent-child">+ Цветная шапка</button><button type="button" data-se-action="add-group-child">+ Группа</button></div></div>';
    html+=badgeEditor(item);
    if(!isGroup) {
      let imageHtml='<p class="se-hint">PNG, JPEG или WebP до 1 МБ</p><div class="se-file"><input class="se-file-input" id="se-image-file" type="file" accept="image/png,image/jpeg,image/webp" data-se-image><label class="se-file-button" for="se-image-file">'+(item.image?'Заменить изображение':'Загрузить изображение')+'</label><span>'+escapeHtml(item.imageName || 'Файл не выбран')+'</span></div>';
      if(item.image){
        const mode=item.imageMode || 'inline';
        imageHtml+='<label>Размещение изображения<select data-se-field="imageMode"><option value="inline" '+(mode==='inline'?'selected':'')+'>Внутри элемента</option><option value="cover" '+(mode==='cover'?'selected':'')+'>Заполнить весь остров</option><option value="contain" '+(mode==='contain'?'selected':'')+'>Показать целиком</option></select></label>';
        if(mode!=='inline')imageHtml+='<p class="se-hint">'+(mode==='cover'?'Края могут обрезаться без искажения пропорций.':'Изображение целиком; возможны поля.')+'</p>'+
          '<label>Затемнение<select data-se-field="imageShade">'+[0,30,60,80].map(n=>'<option value="'+n+'" '+(Number(item.imageShade ?? 60)===n?'selected':'')+'>'+n+'%</option>').join('')+'</select></label>';
        imageHtml+='<button type="button" data-se-action="remove-image">Убрать изображение</button>';
      }
      html+=disclosure(item,'image','Изображение',item.image?(item.imageName || 'Добавлено'):'Не добавлено',imageHtml);
    }
    if(item.type==='island' || item.type==='card')html+=tableEditor(item);
    html+='<div class="se-actions"><button type="button" data-se-action="up" '+(found.index===0?'disabled':'')+' aria-label="Переместить выше">↑ Выше</button><button type="button" data-se-action="down" '+(found.index===found.list.length-1?'disabled':'')+' aria-label="Переместить ниже">↓ Ниже</button></div>';
    if(!found.parent && doc.columns.length>1)html+='<label>Переместить в колонку<select data-se-move-column><option value="">Выберите колонку</option>'+doc.columns.map((_,i)=>'<option value="'+i+'" '+(i===found.column?'disabled':'')+'>Колонка '+(i+1)+'</option>').join('')+'</select></label>';
    html+='<button type="button" class="se-delete" data-se-action="delete">Удалить '+escapeHtml(isGroup?'группу':'элемент')+'</button>';
    return html;
  }
  function slideList() {
    const activeIndex=deck.slides.findIndex(slide=>slide.id===deck.activeId);
    const items=deck.slides.map((slide,index)=>'<button type="button" data-se-slide="'+escapeHtml(slide.id)+'" class="se-slide '+(slide.id===deck.activeId?'is-active':'')+'" aria-pressed="'+(slide.id===deck.activeId)+'">'+
      '<span class="se-slide-number">'+(index+1)+'</span><span><strong>'+escapeHtml(slide.document.title || 'Без названия')+'</strong><small>'+(slide.document.template==='cover'?'Титульный':'Содержательный')+'</small></span></button>').join('');
    return '<div class="se-deck"><h3>Слайды <span>'+deck.slides.length+'</span></h3><div class="se-deck-list">'+items+'</div>'+
      '<div class="se-actions"><button type="button" data-se-action="slide-add">+ Слайд</button><button type="button" data-se-action="slide-cover">+ Титульный</button></div>'+
      '<div class="se-actions"><button type="button" data-se-action="slide-up" aria-label="Слайд выше" '+(activeIndex<=0?'disabled':'')+'>↑</button>'+
      '<button type="button" data-se-action="slide-down" aria-label="Слайд ниже" '+(activeIndex<0 || activeIndex===deck.slides.length-1?'disabled':'')+'>↓</button>'+
      '<button type="button" data-se-action="slide-copy">Дублировать</button><button type="button" class="se-delete" data-se-action="slide-delete" '+(deck.slides.length===1?'disabled':'')+'>Удалить</button></div>'+
      '<button type="button" data-se-action="import-backup">Загрузить копию</button><input type="file" data-se-import accept="application/json,.json" hidden></div>';
  }
  function focusSelector(element) {
    if(!element || !container?.contains(element))return '';
    if(element.matches('button[data-se-select]'))return (element.classList.contains('se-layer')?'.se-left-scroll button.se-layer':'.se-problem')+'[data-se-select="'+CSS.escape(element.dataset.seSelect)+'"]';
    if(element.tagName==='SUMMARY') {
      const row=element.closest('[data-se-table-row]');
      if(row)return 'details[data-se-table-row="'+CSS.escape(row.dataset.seTableRow)+'"] > summary';
      const section=element.closest('[data-se-details]');
      return section?'details[data-se-section-key="'+CSS.escape(section.dataset.seSectionKey)+'"] > summary':'';
    }
    const names=['data-se-action','data-se-layout','data-se-select','data-se-slide','data-se-doc','data-se-field','data-se-badge',
      'data-se-table-row-field','data-se-row-id','data-se-table-row-action','data-se-table-layout','data-se-move-column','data-se-image','data-se-import','data-se-add-type','data-se-add-column'];
    const attrs=names.filter(name=>element.hasAttribute(name));if(!attrs.length)return '';
    let result=element.tagName.toLowerCase();
    for(const name of attrs)result+='['+name+'="'+CSS.escape(element.getAttribute(name))+'"]';
    if(element.hasAttribute('type'))result+='[type="'+CSS.escape(element.getAttribute('type'))+'"]';
    return result;
  }
  function revealLayer(id) {
    if(!container || selected!==id)return;
    const left=container.querySelector('.se-left-scroll'),layer=left?.querySelector('.se-layer[data-se-select="'+CSS.escape(id)+'"]');
    if(!left || !layer)return;
    const bounds=left.getBoundingClientRect(),item=layer.getBoundingClientRect();
    if(item.top<bounds.top)left.scrollTop-=bounds.top-item.top;else if(item.bottom>bounds.bottom)left.scrollTop+=item.bottom-bounds.bottom;
  }
  function render() {
    if(!container)return;
    if(!ready){container.innerHTML='<div role="status" style="padding:20px">Загружаем презентацию…</div>';return;}
    addColumn=Math.max(0,Math.min(addColumn,doc.columns.length-1));
    const wasFocused=container.contains(document.activeElement),previousFocus=focusSelector(document.activeElement);
    if(pendingConfirm && !container.querySelector('.se-modal') && previousFocus)confirmReturnFocus=previousFocus;
    const inspectorKey=deck.activeId+'|'+selected,selectionChanged=inspectorKey!==lastInspectorKey;
    const previousScroll=!selectionChanged?(container.querySelector('.se-inspector-body')?.scrollTop || 0):0;
    const leftScroll=container.querySelector('.se-left-scroll')?.scrollTop || 0;lastInspectorKey=inspectorKey;
    const foundContext=find(selected),contextName=foundContext?labels(foundContext.item.type):({title:'Основной заголовок',section:'Левый заголовок',coverSubtitle:'Подзаголовок',coverSpeakers:'Спикеры',coverDate:'Дата'})[selected] || 'Выберите элемент';
    const contextDetail=foundContext?(foundContext.item.title || 'Без названия'):'';
    const layoutButtons=[['1','1 колонка'],['2','2 колонки'],['2-asym','2: узкая / широкая'],['3','3 колонки']].map(([id,label])=>'<button type="button" data-se-layout="'+id+'" aria-pressed="'+(doc.layout===id)+'" class="'+(doc.layout===id?'is-active':'')+'">'+label+'</button>').join('');
    container.innerHTML='<style>'+
      '#ozon-structure-root .se-app{font:13px/1.45 var(--ozon-font-sans,Arial,sans-serif);color:var(--ozon-fcrm-text,#14233a);background:var(--ozon-fcrm-raised,#f3f5f8);min-height:calc(100vh - 100px);padding:16px;box-sizing:border-box}'+
      '#ozon-structure-root .se-app *{box-sizing:border-box}#ozon-structure-root .se-app :is(button,input,select,textarea){font:inherit}'+
      '#ozon-structure-root .se-app button{cursor:pointer;border:1px solid var(--ozon-fcrm-border,#d5deea);background:var(--ozon-fcrm-surface,#fff);color:var(--ozon-fcrm-text,#24354a);border-radius:9px;padding:7px 10px;min-height:32px;line-height:1.3;transition:background-color .14s,border-color .14s,color .14s}'+
      '#ozon-structure-root .se-app button:hover:not(:disabled){background:var(--ozon-fcrm-hover,#eef4ff);border-color:var(--ozon-fcrm-link,#005bff)}'+
      '#ozon-structure-root .se-app button:disabled{opacity:.5;cursor:not-allowed}#ozon-structure-root .se-app :is(button,input,textarea,select,summary):focus-visible{outline:2px solid var(--ozon-fcrm-focus,#005bff);outline-offset:2px}'+
      '#ozon-structure-root .se-app button.is-active{background:var(--ozon-fcrm-accent-surface,#e8f0ff);color:var(--ozon-fcrm-link,#005bff);border-color:var(--ozon-fcrm-link,#96baff);font-weight:700}'+
      '#ozon-structure-root .se-app button.se-primary{background:var(--ozon-fcrm-link,#005bff);color:#fff;border-color:var(--ozon-fcrm-link,#005bff);font-weight:700;transition:none}'+
      '#ozon-structure-root .se-app button.se-primary:hover:not(:disabled){background:#0047cf;border-color:#0047cf;color:#fff}'+
      'html[data-ozon-fcrm-theme="dark"] #ozon-structure-root .se-app button.se-primary:not(:disabled){background:var(--ozon-fcrm-link,#8bb4ff);border-color:var(--ozon-fcrm-link,#8bb4ff);color:#10161f}'+
      'html[data-ozon-fcrm-theme="dark"] #ozon-structure-root .se-app button.se-primary:hover:not(:disabled){background:#a6c4ff;border-color:#a6c4ff;color:#10161f}'+
      '#ozon-structure-root .se-app button.se-primary:disabled{background:var(--ozon-fcrm-raised,#e9edf4);color:var(--ozon-fcrm-muted,#526274);border-color:var(--ozon-fcrm-border,#d5deea);opacity:1;cursor:not-allowed}'+
      '#ozon-structure-root .se-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}#ozon-structure-root .se-head h2{margin:0 0 4px;font-size:20px;color:var(--ozon-fcrm-text,#14233a)}#ozon-structure-root .se-hint{color:var(--ozon-fcrm-muted,#697a8c);font-size:12px;margin:4px 0}'+
      '#ozon-structure-root .se-columns{display:grid;grid-template-columns:220px minmax(0,1fr) 280px;gap:12px;align-items:start}#ozon-structure-root .se-panel{background:var(--ozon-fcrm-surface,#fff);border:1px solid var(--ozon-fcrm-border,#e1e7ef);border-radius:9px;padding:14px;min-width:0}#ozon-structure-root .se-panel h3{margin:0 0 10px;font-size:14px;color:var(--ozon-fcrm-text,#14233a)}'+
      '#ozon-structure-root .se-side{max-height:calc(100dvh - 185px);overflow:auto;scrollbar-width:thin}#ozon-structure-root .se-toolbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:12px}#ozon-structure-root .se-toolbar strong{margin-right:5px}'+
      '#ozon-structure-root .se-layers,#ozon-structure-root .se-inspector{display:flex;flex-direction:column;overflow:hidden}#ozon-structure-root .se-left-scroll,#ozon-structure-root .se-inspector-body{min-height:0;overflow:auto;scrollbar-width:thin;flex:1 1 auto}#ozon-structure-root .se-inspector-context{flex:0 0 auto;padding-bottom:9px;margin-bottom:3px;border-bottom:1px solid var(--ozon-fcrm-border,#e1e7ef)}#ozon-structure-root .se-inspector-context h3{margin:0 0 5px}#ozon-structure-root .se-inspector-context small{display:block;color:var(--ozon-fcrm-muted,#697a8c);overflow-wrap:anywhere}'+
      '#ozon-structure-root .se-canvas-wrap{background:var(--ozon-fcrm-hover,#dfe3e9);padding:12px;border-radius:8px;display:flex;justify-content:center;min-width:0}#ozon-structure-root canvas[data-se-canvas]{display:block;width:100%;max-width:100%;height:auto;aspect-ratio:16/9;background:#0c0e10;cursor:pointer}'+
      '#ozon-structure-root .se-caption{display:flex;justify-content:space-between;gap:10px;color:var(--ozon-fcrm-muted,#627187);font-size:11px;margin-top:8px}#ozon-structure-root .se-tree-col{margin:12px 0}#ozon-structure-root .se-layer{display:block;width:100%;text-align:left;margin-top:5px;overflow-wrap:anywhere;white-space:normal}'+
      '#ozon-structure-root .se-panel label{display:block;font-weight:600;margin:12px 0;color:var(--ozon-fcrm-text,#46566a)}#ozon-structure-root .se-panel label :is(input:not([type=checkbox]):not([type=color]),textarea,select),#ozon-structure-root .se-add select{display:block;width:100%;border:1px solid var(--ozon-fcrm-border,#ccd7e4);background:var(--ozon-fcrm-input,#fff);color:var(--ozon-fcrm-text,#17283d);border-radius:8px;padding:8px;margin-top:5px;font-weight:400;min-width:0}'+
      '#ozon-structure-root .se-file{position:relative;display:flex;align-items:center;gap:8px;flex-wrap:wrap}#ozon-structure-root .se-file .se-file-input{position:absolute;width:1px;height:1px;opacity:0;clip-path:inset(50%);overflow:hidden}#ozon-structure-root .se-panel label.se-file-button{display:inline-flex;margin:0;padding:7px 10px;border:1px solid var(--ozon-fcrm-border,#d5deea);border-radius:8px;background:var(--ozon-fcrm-surface,#fff);color:var(--ozon-fcrm-link,#005bff);cursor:pointer;font-weight:600}#ozon-structure-root .se-file-input:focus-visible + .se-file-button{outline:2px solid var(--ozon-fcrm-focus,#005bff);outline-offset:2px}#ozon-structure-root .se-file span{color:var(--ozon-fcrm-muted,#697a8c);overflow-wrap:anywhere;font-size:12px}'+
      '#ozon-structure-root .se-panel label.se-check{display:flex;align-items:center;gap:8px;font-weight:500}#ozon-structure-root .se-panel input[type=checkbox]{width:16px;height:16px;accent-color:var(--ozon-fcrm-link,#005bff)}'+
      '#ozon-structure-root .se-field{display:grid;grid-template-columns:minmax(0,1fr) 104px;gap:8px;align-items:start}#ozon-structure-root .se-field>label{min-width:0}#ozon-structure-root .se-weight{font-size:11px}'+
      '#ozon-structure-root .se-color{display:grid;grid-template-columns:minmax(0,1fr) 82px;gap:8px;align-items:end}#ozon-structure-root .se-color input[type=color]{display:block;margin-top:5px;width:100%;height:34px;border:1px solid var(--ozon-fcrm-border,#ccd7e4);background:var(--ozon-fcrm-input,#fff);border-radius:8px;cursor:pointer}'+
      '#ozon-structure-root .se-actions{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}#ozon-structure-root .se-delete{color:var(--ozon-negative-text,#a52c31)!important}#ozon-structure-root .se-inspector-title{display:flex;justify-content:space-between;gap:8px}'+
      '#ozon-structure-root .se-add{display:grid;gap:6px;margin-top:10px;padding-top:10px;border-top:1px solid var(--ozon-fcrm-border,#e1e7ef);flex:0 0 auto}#ozon-structure-root .se-add select{margin:0}#ozon-structure-root .se-section{border-top:1px solid var(--ozon-fcrm-border,#e1e7ef);margin-top:14px;padding-top:12px}#ozon-structure-root .se-disclosure>summary{cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;list-style:none}#ozon-structure-root .se-disclosure>summary::before{content:"▸";color:var(--ozon-fcrm-muted,#697a8c)}#ozon-structure-root .se-disclosure[open]>summary::before{content:"▾"}#ozon-structure-root .se-disclosure>summary strong{flex:1}#ozon-structure-root .se-disclosure>summary span{color:var(--ozon-fcrm-muted,#697a8c);font-size:11px;text-align:right;overflow-wrap:anywhere}'+
      '#ozon-structure-root .se-deck{border-bottom:1px solid var(--ozon-fcrm-border,#e1e7ef);margin-bottom:14px;padding-bottom:5px}#ozon-structure-root .se-deck h3 span{color:var(--ozon-fcrm-muted,#697a8c);font-weight:400}#ozon-structure-root .se-deck-list{max-height:200px;overflow:auto}#ozon-structure-root .se-app button.se-slide{width:100%;display:flex;align-items:flex-start;gap:9px;text-align:left;margin-bottom:4px}#ozon-structure-root .se-slide span{min-width:0}#ozon-structure-root .se-slide strong{display:block;overflow-wrap:anywhere}#ozon-structure-root .se-slide small{display:block;color:var(--ozon-fcrm-muted,#697a8c)}#ozon-structure-root .se-slide-number{font-weight:700;color:var(--ozon-fcrm-link,#005bff)}'+
      '#ozon-structure-root .se-table-row{margin:8px 0;padding:8px;border:1px solid var(--ozon-fcrm-border,#d5deea);background:var(--ozon-fcrm-raised,#f8fafc);border-radius:8px}#ozon-structure-root .se-table-row summary{cursor:pointer;overflow-wrap:anywhere;font-weight:600}'+
      '#ozon-structure-root .se-alert{background:var(--ozon-negative-bg,#fff3ec);color:var(--ozon-negative-text,#9e3b18);padding:10px;border-radius:8px;margin:10px 0}#ozon-structure-root .se-error{color:var(--ozon-negative-text,#b0202b)!important}#ozon-structure-root .se-problem{display:inline!important;color:var(--ozon-negative-text,#9e242b)!important;margin:3px;padding:4px!important;white-space:normal}'+
      '#ozon-structure-root .se-message{background:var(--ozon-fcrm-accent-surface,#e8f0ff);color:var(--ozon-fcrm-text,#14233a);padding:10px;border-radius:8px;margin:10px 0}#ozon-structure-root .se-message.is-error{background:var(--ozon-negative-bg,#fff3ec);color:var(--ozon-negative-text,#9e3b18)}'+
      '#ozon-structure-root .se-top-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#ozon-structure-root .se-top-actions button{white-space:nowrap}#ozon-structure-root .se-empty{padding:10px 0}#ozon-structure-root .se-preview .se-side{display:none}#ozon-structure-root .se-preview .se-columns{grid-template-columns:minmax(0,1fr)}'+
      '#ozon-structure-root .se-modal-backdrop{position:fixed;inset:0;z-index:2147483645;background:#07102699;display:flex;align-items:center;justify-content:center;padding:20px}#ozon-structure-root .se-modal{background:var(--ozon-fcrm-surface,#fff);color:var(--ozon-fcrm-text,#14233a);border-radius:12px;padding:24px;width:min(460px,100%);box-shadow:0 12px 50px #0005}#ozon-structure-root .se-modal h3{margin:0 0 10px;font-size:17px}#ozon-structure-root .se-modal p{margin:0 0 18px;color:var(--ozon-fcrm-text,#46566a)}#ozon-structure-root .se-modal .se-actions{justify-content:flex-end}'+
      '@media(max-width:1100px){#ozon-structure-root .se-columns{grid-template-columns:190px minmax(0,1fr)}#ozon-structure-root .se-inspector{grid-column:1/-1;max-height:none;overflow:visible}#ozon-structure-root .se-inspector-body{overflow:visible}#ozon-structure-root .se-preview .se-columns{grid-template-columns:1fr}}'+
      '@media(max-width:700px){#ozon-structure-root .se-columns{grid-template-columns:1fr}#ozon-structure-root .se-side{max-height:none}#ozon-structure-root .se-layers{overflow:visible}#ozon-structure-root .se-left-scroll{overflow:visible}#ozon-structure-root .se-inspector{grid-column:auto}}'+
    '</style><section class="se-app '+(preview?'se-preview':'')+'" aria-label="Подготовка слайда">'+
      '<header class="se-head"><div><h2>Подготовка презентации</h2><p class="se-hint">Слайды 16:9 · черновик хранится только в этом браузере</p><p data-se-save role="status" class="se-hint"></p><button type="button" data-se-retry data-se-action="retry" hidden>Повторить сохранение</button></div>'+
      '<div class="se-top-actions"><button type="button" data-se-action="preview">'+(preview?'Вернуться к редактированию':'Предпросмотр')+'</button><button type="button" class="se-primary" data-se-action="pdf">Скачать PDF</button></div></header>'+
      (pendingConfirm?'<div class="se-modal-backdrop"><div class="se-modal" role="dialog" aria-modal="true" aria-labelledby="se-dialog-title"><h3 id="se-dialog-title">Подтвердите действие</h3><p>'+escapeHtml(pendingConfirm.text)+'</p><div class="se-actions"><button type="button" data-se-action="cancel-confirm">Отмена</button><button type="button" class="se-primary" data-se-action="accept-confirm">Продолжить</button></div></div></div>':'')+
      (corrupt?'<div class="se-alert">'+escapeHtml(storageError)+(corruptBackup!==null?' <button type="button" data-se-action="export-corrupt">'+(corruptSource==='legacy'?'Скачать повреждённый старый черновик':'Скачать повреждённую презентацию')+'</button>':'')+' <button type="button" data-se-action="new-after-corrupt">Начать новый слайд</button></div>':'')+
      (corrupt && legacyNotice?(legacyNotice.document?'<div class="se-message" role="status">Доступен старый черновик. <button type="button" data-se-action="legacy-recover">Восстановить старый черновик</button></div>':
        '<div class="se-alert" role="alert">Старый черновик тоже повреждён.'+(corruptSource==='database'?' <button type="button" data-se-action="legacy-export">Скачать повреждённый старый черновик</button>':'')+'</div>'):'')+
      (conflict?'<div class="se-alert">'+escapeHtml(storageError)+' <button type="button" data-se-action="export-backup">Скачать свою копию</button> <button type="button" data-se-action="reload-saved">Загрузить сохранённую версию</button></div>':'')+
      (legacyCheckError?'<div class="se-alert" role="alert">'+escapeHtml(legacyCheckError)+' <button type="button" data-se-action="legacy-recheck">Повторить проверку</button></div>':'')+
      (!corrupt && legacyNotice?'<div class="'+(legacyNotice.document?'se-message':'se-alert')+'" role="'+(legacyNotice.document?'status':'alert')+'">'+
        (legacyNotice.state==='pending'?'Выбор для старого черновика сохраняется…':legacyNotice.document?'Обнаружен изменённый черновик старой версии. Текущая презентация и старый черновик сохранены отдельно.':'Старый черновик изменён, но его не удалось прочитать. Текущая презентация не изменена.')+
        (legacyNotice.state==='pending'?'':(legacyNotice.document?' <button type="button" data-se-action="legacy-add">Добавить старый черновик слайдом</button>':' <button type="button" data-se-action="legacy-export">Скачать исходную запись</button>')+
        ' <button type="button" data-se-action="legacy-skip">Не переносить</button>')+'</div>':'')+
      '<div class="se-message '+(messageKind==='error'?'is-error':'')+'" data-se-message role="'+(messageKind==='error'?'alert':'status')+'" '+(message?'':'hidden')+'>'+escapeHtml(message)+'</div><div class="se-alert" data-se-overflow role="alert" hidden></div>'+
      (exportErrors.length?'<div class="se-alert" data-se-export-errors role="alert"><strong>Проверьте слайды перед экспортом:</strong> '+exportErrors.map(error=>'<button type="button" data-se-error-slide="'+escapeHtml(error.slideId)+'" data-se-error-item="'+escapeHtml(error.id)+'">Слайд '+error.index+': '+escapeHtml(error.title)+' — '+escapeHtml(error.label)+'</button>').join(' ')+'</div>':'')+
      '<div class="se-columns"><aside class="se-panel se-side se-layers"><div class="se-left-scroll">'+slideList()+'<h3>Слои слайда</h3><button type="button" class="se-layer '+(selected==='section'?'is-active':'')+'" data-se-select="section" aria-pressed="'+(selected==='section')+'">Левый заголовок</button>'+
      '<button type="button" class="se-layer '+(selected==='title'?'is-active':'')+'" data-se-select="title" aria-pressed="'+(selected==='title')+'">Основной заголовок</button>'+
      (doc.template==='cover'?['coverSubtitle','coverSpeakers','coverDate'].map(key=>'<button type="button" class="se-layer '+(selected===key?'is-active':'')+'" data-se-select="'+key+'" aria-pressed="'+(selected===key)+'">'+({coverSubtitle:'Подзаголовок',coverSpeakers:'Спикеры',coverDate:'Дата'})[key]+'</button>').join(''):tree())+'</div>'+
      (doc.template==='cover'?'':'<div class="se-add"><strong>Добавить элемент</strong><select data-se-add-type aria-label="Тип элемента">'+[['group','Группа'],['text','Текстовый блок'],['accent','Акцентная шапка'],['image','Изображение']].map(([value,label])=>'<option value="'+value+'" '+(addType===value?'selected':'')+'>'+label+'</option>').join('')+'</select><select data-se-add-column aria-label="Колонка">'+doc.columns.map((_,i)=>'<option value="'+i+'" '+(addColumn===i?'selected':'')+'>Колонка '+(i+1)+'</option>').join('')+'</select><button type="button" data-se-action="add">+ Добавить</button></div>')+'</aside>'+
      '<main class="se-panel">'+(doc.template==='cover'?'<div class="se-toolbar"><strong>Титульный слайд</strong></div>':'<div class="se-toolbar"><strong>Разметка</strong>'+layoutButtons+'</div>')+
      '<div class="se-toolbar"><button type="button" data-se-action="zoom-out" aria-label="Уменьшить масштаб" '+(canvasZoom<=1?'disabled':'')+'>−</button><span aria-live="polite">'+Math.round(canvasZoom*100)+'%</span><button type="button" data-se-action="zoom-in" aria-label="Увеличить масштаб" '+(canvasZoom>=3?'disabled':'')+'>+</button><button type="button" data-se-action="zoom-fit">Вписать</button></div>'+
      '<div class="se-canvas-wrap"><canvas data-se-canvas tabindex="0" aria-label="Предпросмотр слайда. Элементы также доступны в списке слоёв"></canvas></div>'+
      '<div class="se-caption"><span>Нажмите на элемент или выберите его слева</span><span>16:9</span></div><p data-se-font-notice class="se-hint" hidden></p><p class="se-hint">PDF содержит изображение слайда; текст в нём нельзя выделить.</p></main>'+
      '<aside class="se-panel se-side se-inspector"><div class="se-inspector-context" aria-live="polite"><h3>Свойства</h3><strong>'+escapeHtml(contextName)+'</strong>'+(contextDetail?'<small>'+escapeHtml(contextDetail)+'</small>':'')+'</div><div class="se-inspector-body">'+inspector()+'</div><div class="se-inspector-footer"><button type="button" data-se-action="focus-layers">К списку слоёв</button></div></aside></div></section>';
    observeLayout();updateStatus();redraw();
    const body=container.querySelector('.se-inspector-body');if(body)body.scrollTop=previousScroll;
    const left=container.querySelector('.se-left-scroll');if(left)left.scrollTop=leftScroll;
    if(selectionChanged && selected && left) {
      const selectedId=selected;revealLayer(selectedId);requestAnimationFrame(()=>revealLayer(selectedId));
    }
    if(pendingConfirm)container.querySelector('[data-se-action="cancel-confirm"]')?.focus();
    else if(wasFocused) {
      let restored=(confirmReturnFocus && container.querySelector(confirmReturnFocus)) ||
        (previousFocus && container.querySelector(previousFocus)) ||
        (selected && container.querySelector('.se-left-scroll .se-layer[data-se-select="'+CSS.escape(selected)+'"]')) ||
        container.querySelector('[data-se-slide="'+CSS.escape(deck.activeId)+'"]');
      if(restored?.disabled || restored?.hidden)restored=container.querySelector('[data-se-action="zoom-fit"]') || container.querySelector('[data-se-slide="'+CSS.escape(deck.activeId)+'"]');
      confirmReturnFocus='';restored?.focus({preventScroll:true});
    }
  }

  function applyInput(target) {
    const item=find(selected)?.item;
    if(target.dataset.seDoc) {
      const key=target.dataset.seDoc;doc[key]=key.endsWith('Weight')?Number(target.value):target.value;
      const label=container?.querySelector('[data-se-slide="'+deck.activeId+'"] strong');if(label && key==='title')label.textContent=doc.title || 'Без названия';
    } else if(target.dataset.seField && item) {
      const key=target.dataset.seField;item[key]=key.endsWith('Weight')||key==='innerColumns'||key==='imageShade'?Number(target.value):target.value;
      if(key==='title') {
        syncLayerNames();
        const detail=container?.querySelector('.se-inspector-context small');if(detail)detail.textContent=item.title || 'Без названия';
      }
    } else if(target.dataset.seBadge && item) {
      sectionState.set(sectionKey(item,'badge'),true);
      item.badge ||= badge();const key=target.dataset.seBadge;
      item.badge[key]=target.type==='checkbox'?target.checked:key.endsWith('Weight')?Number(target.value):target.value;
      const summary=container?.querySelector('[data-se-details="badge"] > summary span');
      if(summary)summary.textContent=item.badge.enabled?(item.badge.text || 'Без названия')+' · '+(item.badge.position==='bottom'?'снизу':'сверху'):'Выключен';
    } else if(target.dataset.seTableRowField && item?.table) {
      sectionState.set(sectionKey(item,'table'),true);
      const row=item.table.rows.find(value=>value.id===target.dataset.seRowId);if(!row)return;
      const key=target.dataset.seTableRowField;row[key]=key.endsWith('Weight')||key==='weight'?Number(target.value):target.value;activeTableRow=row.id;
      const summary=container?.querySelector('[data-se-table-row="'+CSS.escape(row.id)+'"] > summary');
      if(summary)summary.textContent=row.kind==='section'?'Раздел: '+(row.text || 'без названия'):'Пункт: '+[row.number,row.text].filter(Boolean).join(' ');
    } else if(target.matches('[data-se-table-layout]') && item?.table) {
      sectionState.set(sectionKey(item,'table'),true);
      item.table.layout=target.value;
    } else return false;
    save();redraw();return true;
  }
  function onInput(event) {
    const target=event.target;
    if(target.tagName==='SELECT' || target.type==='checkbox' || target.type==='file')return;
    applyInput(target);
  }
  function onChange(event) {
    const target=event.target;
    if(target.matches('[data-se-image]')){readImage(target);return;}
    if(target.matches('[data-se-import]')){readBackup(target);return;}
    if(target.matches('[data-se-add-type]')){addType=target.value;return;}
    if(target.matches('[data-se-add-column]')){addColumn=Number(target.value);return;}
    if(target.matches('[data-se-move-column]') && target.value!=='') {
      const found=find(selected),to=Number(target.value);
      if(found && !found.parent && doc.columns[to]){found.list.splice(found.index,1);doc.columns[to].push(found.item);save();render();return;}
    }
    if(target.tagName==='SELECT' || target.type==='checkbox') {if(applyInput(target))render();return;}
    if(target.type==='color')render();
  }
  function setMessage(value,kind='info') {
    message=value;messageKind=kind;const el=container?.querySelector('[data-se-message]');
    if(el){el.textContent=value;el.hidden=!value;el.classList.toggle('is-error',kind==='error');el.setAttribute('role',kind==='error'?'alert':'status');}
    fitCanvas();scheduleFit();
  }
  function changeLayout(layout,confirmed=false) {
    if(layout===doc.layout || !Object.hasOwn(layouts,layout))return;
    if(layouts[layout].length<doc.columns.length && !confirmed){pendingConfirm={kind:'layout',value:layout,text:'Перенести элементы в новую сетку? Все тексты, группы и статусы сохранятся.'};render();return;}
    const flat=doc.columns.flat(),count=layouts[layout].length,next=Array.from({length:count},()=>[]);
    flat.forEach((item,i)=>{const index=flat.length?Math.min(count-1,Math.floor(i*count/flat.length)):0;next[index].push(item);});
    const candidate={...doc,layout,columns:next},checked=draw(document.createElement('canvas'),candidate);
    if(checked.problems.some(p=>p.label.includes('не помещается на слайде'))){setMessage('Сетка не изменена: элементы не помещаются. Сократите содержимое или удалите лишнее и повторите.','error');return;}
    doc=candidate;deck.slides.find(slide=>slide.id===deck.activeId).document=doc;setMessage('Разметка изменена; элементы не потеряны.');save();render();
  }
  function selectSlide(id) {
    const slide=deck.slides.find(value=>value.id===id);if(!slide || id===deck.activeId)return;
    deck.activeId=id;doc=slide.document;selected=null;activeTableRow=null;preview=false;message='';save();render();
  }
  function addSlide(template) {
    const slide={id:uid(),document:newDoc(template)},index=deck.slides.findIndex(value=>value.id===deck.activeId);
    deck.slides.splice(index+1,0,slide);deck.activeId=slide.id;doc=slide.document;selected=null;activeTableRow=null;message='';save();render();
  }
  function saveFile(blob,name) {
    const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function readBackup(input) {
    const file=input.files?.[0];if(!file)return;
    const reader=new FileReader();
    reader.onerror=()=>setMessage('Не удалось прочитать файл копии.','error');
    reader.onload=()=>{
      try {
        const backup=JSON.parse(String(reader.result));
        if(!backup || backup.format!=='fcrm-slide-deck-backup' || !validDeck(backup.deck))throw new Error('invalid');
        pendingConfirm={kind:'import',value:backup.deck,text:'Заменить открытую презентацию содержимым копии? Текущие несохранённые изменения будут потеряны.'};render();
      } catch(error) {setMessage('Файл копии не распознан. Текущая презентация не изменена.','error');}
    };
    reader.readAsText(file);input.value='';
  }
  async function reloadSaved() {
    try {
      const database=await openDatabase(),record=await readDatabase(database);
      if(!record || !Number.isSafeInteger(record.revision) || !validDeck(record.deck))throw new Error('invalid');
      deck=record.deck;doc=deck.slides.find(slide=>slide.id===deck.activeId).document;expectedRevision=record.revision;
      committedLegacyDigest=record.legacyDigest ?? null;desiredLegacyDigest=committedLegacyDigest;legacyNotice=null;legacyCheckError='';legacyCheckBlocked=false;
      try {const legacy=await readLegacySnapshot();if(legacy && (record.legacyDigest===undefined || legacy.digest!==record.legacyDigest)){legacyNotice=legacy;legacyCheckBlocked=true;}}
      catch(error){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Текущая презентация открыта, старую запись не изменяли.';}
      localRevision=0;savedRevision=0;saved=true;saveFailed=legacyCheckBlocked;conflict=false;corrupt=false;
      storageError=legacyCheckBlocked?(legacyNotice?'Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.':legacyCheckError):'';
      selected=null;activeTableRow=null;render();
    } catch(error) {storageError='Не удалось загрузить сохранённую версию. Ваши изменения остаются в этом окне.';render();}
  }
  function recheckLegacy() {
    if(legacyRecheckPending)return legacyRecheckPending;
    legacyChecking=true;legacyCheckBlocked=true;legacyNotice=null;legacyCheckError='';
    if(!corrupt)storageError='Проверяем старый черновик. Изменения остаются в этом окне.';
    render();
    legacyRecheckPending=(async()=>{
      let resume=false;
      try {
        const legacy=await readLegacySnapshot();
        if(legacy && (corrupt || expectedRevision===0 || legacy.digest!==committedLegacyDigest)) {
          legacyNotice=legacy;legacyCheckBlocked=true;saveFailed=true;
          storageError=corrupt?'Не удалось прочитать сохранённую презентацию. Исходная запись сохранена.':'Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.';
        } else {
          legacyCheckBlocked=false;desiredLegacyDigest=legacy?.digest ?? null;
          if(!corrupt){saveFailed=false;storageError='';resume=true;}
        }
      } catch(error) {legacyNotice=null;legacyCheckBlocked=true;saveFailed=true;legacyCheckError='Не удалось проверить старый черновик. Текущая презентация и исходная запись не изменены.';if(!corrupt)storageError=legacyCheckError;}
      finally {legacyChecking=false;legacyRecheckPending=null;if(resume && localRevision>savedRevision)pumpSave();render();}
    })();
    return legacyRecheckPending;
  }
  function onClick(event) {
    const target=event.target.closest('button,canvas');if(!target)return;
    if(target.matches('[data-se-slide]')){selectSlide(target.dataset.seSlide);return;}
    if(target.matches('[data-se-error-slide]')){selectSlide(target.dataset.seErrorSlide);selected=target.dataset.seErrorItem || null;render();return;}
    if(target.matches('[data-se-layout]')){changeLayout(target.dataset.seLayout);return;}
    if(target.matches('[data-se-select]')){selected=target.dataset.seSelect;message='';render();return;}
    if(target.matches('[data-se-canvas]')) {
      const rect=target.getBoundingClientRect(),x=(event.clientX-rect.left)*WIDTH/rect.width,y=(event.clientY-rect.top)*HEIGHT/rect.height;
      const hit=[...hits].reverse().find(box=>x>=box.x && x<=box.x+box.w && y>=box.y && y<=box.y+box.h);
      if(hit){selected=hit.id;render();return;}
    }
    const action=target.dataset.seAction,found=find(selected);
    if(target.dataset.seTableRowAction && found?.item.table) {
      const rows=found.item.table.rows,index=rows.findIndex(row=>row.id===target.dataset.seRowId),row=rows[index];
      if(!row)return;
      if(target.dataset.seTableRowAction==='delete'){pendingConfirm={kind:'table-row-delete',itemId:found.item.id,rowId:row.id,text:'Удалить эту строку таблицы?'};render();return;}
      const next=index+(target.dataset.seTableRowAction==='up'?-1:1);
      if(next>=0 && next<rows.length){[rows[index],rows[next]]=[rows[next],rows[index]];activeTableRow=row.id;save();render();}return;
    }
    if(action==='cancel-confirm'){pendingConfirm=null;render();return;}
    if(action==='accept-confirm') {
      const pending=pendingConfirm;pendingConfirm=null;confirmReturnFocus='';
      if(pending?.kind==='layout'){changeLayout(pending.value,true);render();return;}
      if(pending?.kind==='legacy-recover' && corrupt && !legacyChecking && !legacyCheckError && legacyNotice?.document){
        const notice=legacyNotice,restored=JSON.parse(JSON.stringify(notice.document)),slide={id:uid(),document:restored};
        if(localRevision===0){doc=restored;firstSlide=slide;deck={schema:1,activeId:slide.id,slides:[slide]};}
        else {deck.slides.push(slide);deck.activeId=slide.id;doc=restored;}
        selected=null;activeTableRow=null;corrupt=false;legacyCheckBlocked=false;legacyCheckError='';desiredLegacyDigest=notice.digest;
        notice.state='pending';notice.decision='restored';save();render();return;
      }
      if(pending?.kind==='delete'){const chosen=find(pending.value);if(chosen){chosen.list.splice(chosen.index,1);selected=chosen.parent?.id || null;save();}render();return;}
      if(pending?.kind==='new'){
        corrupt=false;storageError='';doc=newDoc();firstSlide={id:uid(),document:doc};deck={schema:1,activeId:firstSlide.id,slides:[firstSlide]};
        selected=null;saved=false;saveFailed=false;message='Создана новая презентация';render();return;
      }
      if(pending?.kind==='table-row-delete'){const item=find(pending.itemId)?.item;if(item?.table){item.table.rows=item.table.rows.filter(row=>row.id!==pending.rowId);save();}render();return;}
      if(pending?.kind==='table-delete'){const item=find(pending.itemId)?.item;if(item){delete item.table;save();}render();return;}
      if(pending?.kind==='slide-delete'){
        const index=deck.slides.findIndex(slide=>slide.id===pending.value);
        if(index>=0 && deck.slides.length>1){deck.slides.splice(index,1);const next=deck.slides[Math.min(index,deck.slides.length-1)];deck.activeId=next.id;doc=next.document;selected=null;save();}render();return;
      }
      if(pending?.kind==='reload-saved'){reloadSaved();return;}
      if(pending?.kind==='import'){
        if(conflict){setMessage('Сначала загрузите сохранённую версию после скачивания своей копии.','error');render();return;}
        corrupt=false;saveFailed=false;storageError='';
        deck=pending.value;doc=deck.slides.find(slide=>slide.id===deck.activeId).document;selected=null;activeTableRow=null;save();render();return;
      }
    }
    if(action==='retry'){retrySave();return;}
    if(action==='legacy-recover' && corrupt && !legacyChecking && !legacyCheckError && legacyNotice?.document){pendingConfirm={kind:'legacy-recover',text:'Восстановить старый черновик? Повреждённая запись презентации будет заменена после подтверждения. При необходимости сначала скачайте её. Уже сделанные правки останутся отдельным слайдом.'};render();return;}
    if(action==='focus-layers'){
      const layer=(selected && container.querySelector('.se-left-scroll .se-layer[data-se-select="'+CSS.escape(selected)+'"]')) || container.querySelector('[data-se-slide="'+CSS.escape(deck.activeId)+'"]');
      layer?.focus();return;
    }
    if(action==='legacy-recheck'){recheckLegacy();return;}
    if(action==='legacy-export' && legacyNotice){saveFile(new Blob([legacyNotice.raw],{type:'application/json'}),'FCRM-старый-черновик.json');return;}
    if((action==='legacy-add' || action==='legacy-skip') && !legacyChecking && !legacyCheckError && legacyNotice && legacyNotice.state==='available'){
      const notice=legacyNotice;
      if(action==='legacy-add' && notice.document){
        const slide={id:uid(),document:JSON.parse(JSON.stringify(notice.document))};
        deck.slides.push(slide);deck.activeId=slide.id;doc=slide.document;selected=null;activeTableRow=null;
      }
      desiredLegacyDigest=notice.digest;notice.state='pending';notice.decision=action==='legacy-add'?'added':'skipped';legacyCheckBlocked=false;save();render();return;
    }
    if(action==='export-corrupt' && corruptBackup!==null){saveFile(new Blob([corruptBackup],{type:'application/json'}),corruptSource==='legacy'?'FCRM-старый-черновик.json':'FCRM-повреждённая-презентация.json');return;}
    if(action==='zoom-in' || action==='zoom-out' || action==='zoom-fit'){
      canvasZoom=action==='zoom-fit'?1:Math.max(1,Math.min(3,Math.round((canvasZoom+(action==='zoom-in'?.25:-.25))*100)/100));
      render();return;
    }
    if(action==='export-backup'){saveFile(new Blob([JSON.stringify({format:'fcrm-slide-deck-backup',deck},null,2)],{type:'application/json'}),'FCRM-презентация-копия.json');return;}
    if(action==='import-backup'){container.querySelector('[data-se-import]')?.click();return;}
    if(action==='reload-saved'){pendingConfirm={kind:'reload-saved',text:'Загрузить сохранённую версию? Сначала скачайте свою копию: несохранённые изменения в этом окне будут заменены.'};render();return;}
    if(action==='new-after-corrupt'){pendingConfirm={kind:'new',text:'Начать новую презентацию? Повреждённая запись может быть заменена после первого изменения. При необходимости сначала скачайте исходную запись.'};render();return;}
    if(action==='preview'){preview=!preview;render();return;}
    if(action==='slide-add'){addSlide('content');return;}
    if(action==='slide-cover'){addSlide('cover');return;}
    if(action==='slide-copy'){
      const index=deck.slides.findIndex(slide=>slide.id===deck.activeId),copy={id:uid(),document:JSON.parse(JSON.stringify(doc))};
      deck.slides.splice(index+1,0,copy);deck.activeId=copy.id;doc=copy.document;selected=null;save();render();return;
    }
    if(action==='slide-up' || action==='slide-down') {
      const index=deck.slides.findIndex(slide=>slide.id===deck.activeId),next=index+(action==='slide-up'?-1:1);
      if(next>=0 && next<deck.slides.length){[deck.slides[index],deck.slides[next]]=[deck.slides[next],deck.slides[index]];save();render();}return;
    }
    if(action==='slide-delete' && deck.slides.length>1){pendingConfirm={kind:'slide-delete',value:deck.activeId,text:'Удалить текущий слайд со всем содержимым?'};render();return;}
    if(action==='add') {
      const type=container.querySelector('[data-se-add-type]').value,col=Number(container.querySelector('[data-se-add-column]').value);
      if(!['group','text','accent','image'].includes(type) || !doc.columns[col])return;
      const item=createItem(type);doc.columns[col].push(item);selected=item.id;message='';save();render();return;
    }
    if(['add-island','add-accent-child','add-group-child'].includes(action) && found?.item.type==='group') {
      if(found.depth>=31){setMessage('Достигнута допустимая глубина вложенности.','error');return;}
      const type=action==='add-island'?'island':action==='add-accent-child'?'accent':'group',item=createItem(type);
      found.item.children.push(item);selected=item.id;save();render();return;
    }
    if((action==='up'||action==='down') && found) {
      const next=found.index+(action==='up'?-1:1);
      if(next>=0 && next<found.list.length){[found.list[found.index],found.list[next]]=[found.list[next],found.list[found.index]];save();render();}return;
    }
    if(action==='delete' && found){pendingConfirm={kind:'delete',value:found.item.id,text:found.item.type==='group'?'Удалить группу «'+found.item.title+'» вместе со всеми вложенными элементами?':'Удалить элемент «'+found.item.title+'»?'};render();return;}
    if(action==='remove-image' && found){imageRequests.set(found.item,(imageRequests.get(found.item)||0)+1);found.item.image='';found.item.imageName='';save();render();return;}
    if(action==='add-table' && found){found.item.table={layout:'single',rows:[]};sectionState.set(sectionKey(found.item,'table'),true);save();render();return;}
    if((action==='table-add-item'||action==='table-add-section') && found?.item.table){const row=createTableRow(action==='table-add-item'?'item':'section');found.item.table.rows.push(row);activeTableRow=row.id;save();render();return;}
    if(action==='delete-table' && found?.item.table){pendingConfirm={kind:'table-delete',itemId:found.item.id,text:'Удалить таблицу со всеми её строками?'};render();return;}
    if(action==='pdf'){exportPdf();}
  }
  function readImage(input) {
    const file=input.files?.[0],found=find(selected);if(!file||!found)return;
    const item=found.item,token=(imageRequests.get(item)||0)+1;imageRequests.set(item,token);
    const current=()=>imageRequests.get(item)===token && containsItem(item);
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1024*1024){setMessage('Выберите PNG, JPEG или WebP размером не больше 1 МБ.','error');input.value='';return;}
    const imageSectionKey=sectionKey(item,'image'),reader=new FileReader();
    reader.onerror=()=>{if(current())setMessage('Не удалось прочитать изображение.','error');};
    reader.onload=()=>{
      if(!current())return;
      const url=String(reader.result),test=new Image();
      test.onerror=()=>{if(current())setMessage('Не удалось открыть это изображение.','error');};
      test.onload=()=>{if(!current())return;item.image=url;item.imageName=file.name;sectionState.set(imageSectionKey,true);images.set(url,{img:test,ready:true,failed:false,promise:Promise.resolve(true)});setMessage('Изображение добавлено локально');save();render();};
      test.src=url;
    };
    reader.readAsDataURL(file);
  }
  function pdfFromImages(pages) {
    const encoder=new TextEncoder(),chunks=[],offsets=[0];let length=0;
    const add=value=>{const bytes=typeof value==='string'?encoder.encode(value):value;chunks.push(bytes);length+=bytes.length;};
    const obj=(number,body)=>{offsets[number]=length;add(number+' 0 obj\n');add(body);add('\nendobj\n');};
    add('%PDF-1.4\n%FCRM\n');
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,'<< /Type /Pages /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] /Count '+pages.length+' >>');
    pages.forEach((page,i)=>{
      const p=3+i*3,image=p+1,content=p+2;
      obj(p,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /XObject << /Im0 '+image+' 0 R >> >> /Contents '+content+' 0 R >>');
      offsets[image]=length;add(image+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+page.width+' /Height '+page.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+page.bytes.length+' >>\nstream\n');add(page.bytes);add('\nendstream\nendobj\n');
      const stream='q\n960 0 0 540 0 0 cm\n/Im0 Do\nQ\n';obj(content,'<< /Length '+encoder.encode(stream).length+' >>\nstream\n'+stream+'endstream');
    });
    const xref=length,count=3+pages.length*3;add('xref\n0 '+count+'\n0000000000 65535 f \n');
    for(let i=1;i<count;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    add('trailer\n<< /Size '+count+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');return new Blob(chunks,{type:'application/pdf'});
  }
  let exportErrors=[];
  async function exportPdf() {
    try {
      const snapshot=JSON.parse(JSON.stringify(deck));await fontsReady;
      const urls=new Set();
      function collect(list){for(const item of list){if(item.image)urls.add(item.image);if(item.type==='group')collect(item.children || []);}}
      for(const slide of snapshot.slides)slide.document.columns.forEach(collect);
      await Promise.all([...urls].map(async url=>{
        const entry=loadedImage(url);await entry?.promise;
        if(entry?.ready && entry.img.decode)try{await entry.img.decode();}catch(error){entry.failed=true;entry.ready=false;}
      }));
      exportErrors=[];
      for(let index=0;index<snapshot.slides.length;index++){
        const slide=snapshot.slides[index],check=draw(document.createElement('canvas'),slide.document);
        for(const error of check.problems)exportErrors.push({slideId:slide.id,index:index+1,title:slide.document.title || 'Без названия',...error});
      }
      if(exportErrors.length){setMessage('PDF не создан. Исправьте отмеченные слайды.','error');render();return;}
      setMessage('Подготавливаем PDF…');const pages=[];
      for(const slide of snapshot.slides) {
        const canvas=document.createElement('canvas');draw(canvas,slide.document,{scale:2});
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Не удалось создать изображение')),'image/jpeg',.96));
        pages.push({bytes:new Uint8Array(await blob.arrayBuffer()),width:canvas.width,height:canvas.height});
      }
      saveFile(pdfFromImages(pages),'FCRM-презентация.pdf');setMessage('PDF подготовлен и передан браузеру для скачивания.');
    } catch(error) {setMessage('Не удалось создать PDF. Изменения остаются в редакторе; попробуйте ещё раз.','error');}
  }
  function onKeydown(event) {
    if(!pendingConfirm)return;
    const modal=container.querySelector('.se-modal');
    if(event.key==='Escape'){event.preventDefault();pendingConfirm=null;render();return;}
    if(event.key==='Tab' && modal){
      const buttons=[...modal.querySelectorAll('button:not(:disabled)')];
      if(buttons.length && (!modal.contains(document.activeElement) || (event.shiftKey && document.activeElement===buttons[0]) || (!event.shiftKey && document.activeElement===buttons[buttons.length-1]))){event.preventDefault();(event.shiftKey?buttons[buttons.length-1]:buttons[0]).focus();}
    }
  }
  return {
    mount(host) {
      container=host;
      if(!mounted.has(host)){
        mounted.add(host);host.addEventListener('click',onClick);host.addEventListener('input',onInput);host.addEventListener('change',onChange);host.addEventListener('keydown',onKeydown);
        host.addEventListener('toggle',event=>{
          if(!event.target.isConnected)return;
          if(event.target.matches?.('[data-se-table-row]') && event.target.open)activeTableRow=event.target.dataset.seTableRow;
          if(event.target.matches?.('[data-se-details]'))sectionState.set(event.target.dataset.seSectionKey,event.target.open);
        },true);
      }
      if(!viewportBound){viewportBound=true;window.addEventListener('resize',scheduleFit);document.addEventListener('scroll',scheduleFit,true);installFonts();}
      render();if(!ready && !initializationPending)initializationPending=initialize().finally(()=>{initializationPending=null;});
    },
    getState(){return doc;},
    getDeck(){return deck;}
  };
}
