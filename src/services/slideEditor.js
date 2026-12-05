/** Standalone slide editor packaged into the extension's content script. */
export function createSlideEditor() {
  'use strict';
  const STORAGE_KEY = 'fcrm.slide-editor.v1';
  const WIDTH = 1280, HEIGHT = 720, MARGIN = 53.44, GAP = 19.62;
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const uid = () => 's' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const newDoc = () => ({ schema: 1, title: 'ЗАГОЛОВОК СЛАЙДА', section: 'Технологии CX\nCRM', layout: '3', columns: [[], [], []] });
  const badge = () => ({enabled:false, text:'В работе', color:'#2559F6', due:'', compound:false});
  const createItem = type => ({id:uid(), type, title: type === 'group' ? 'Группа' : type === 'accent' ? 'Акцентная шапка' : type === 'text' ? 'Текстовый блок' : type === 'image' ? 'Изображение' : type === 'island' ? 'Новый остров' : 'Новая карточка', body:'', color:'#AEFF65', badge:badge(), children:type === 'group' ? [] : undefined, innerColumns:1, image:'', imageName:''});
  const layouts = {'1':[1], '2':[1,1], '2-asym':[13,17.5], '3':[1,1,1]};
  const images = new Map();
  let doc = newDoc(), selected = null, container = null, saved = false, corrupt = false, storageError = '', message = '', preview = false, hits = [], problems = [], statusTimer = null;
  let initialNote = 'Новый слайд';
  let pendingConfirm = null;
  function validDocument(value) {
    if (!value || typeof value !== 'object' || value.schema !== 1 || typeof value.title !== 'string' || typeof value.section !== 'string' || (!Object.hasOwn(layouts,value.layout) || !Array.isArray(layouts[value.layout])) || !Array.isArray(value.columns) || value.columns.length !== layouts[value.layout].length) return false;
    const ids=new Set(), allowed=new Set(['text','card','accent','group','island','image']);
    const validItem=(item,inside=false)=>{
      if(!item || typeof item!=='object' || !allowed.has(item.type) || (inside && !['island','accent'].includes(item.type)) || (!inside && item.type==='island') || typeof item.id!=='string' || !item.id || ids.has(item.id) || typeof item.title!=='string' || typeof item.body!=='string' || typeof item.color!=='string') return false;
      ids.add(item.id);
      if(item.image!==undefined && (typeof item.image!=='string' || (item.image && !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(item.image))))return false;
      if(item.imageName!==undefined && typeof item.imageName!=='string')return false;
      if(item.badge!==undefined && (!item.badge || typeof item.badge!=='object' || typeof item.badge.enabled!=='boolean' || typeof item.badge.text!=='string' || typeof item.badge.color!=='string' || typeof item.badge.due!=='string' || typeof item.badge.compound!=='boolean'))return false;
      if(item.type==='group')return Array.isArray(item.children) && (item.innerColumns===undefined || [1,2,3].includes(Number(item.innerColumns))) && item.children.every(child=>validItem(child,true));
      return item.children===undefined || (Array.isArray(item.children) && item.children.length===0);
    };
    return value.columns.every(column=>Array.isArray(column) && column.every(item=>validItem(item)));
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
      const restored = JSON.parse(raw);
      if (!validDocument(restored)) throw new Error('Формат черновика не распознан');
      doc = restored; saved = true; initialNote = 'Черновик восстановлен в этом браузере';
    }
  } catch (error) { corrupt = true; storageError = 'Не удалось прочитать черновик. Исходная запись сохранена; начните новый слайд только после подтверждения.'; initialNote = 'Не удалось восстановить черновик'; }
  window.addEventListener('beforeunload', event => { if (!saved && !corrupt && storageError) { event.preventDefault(); event.returnValue = ''; } });
  function save() {
    if (corrupt) { saved = false; updateStatus(); return; }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(doc)); saved = true; storageError = ''; }
    catch (error) { saved = false; storageError = 'Не удалось сохранить черновик в браузере. Данные остаются на экране, но могут потеряться при закрытии. Освободите место и повторите сохранение.'; }
    updateStatus();
  }
  function updateStatus() {
    if (!container) return;
    const el = container.querySelector('[data-se-save]');
    if (el) { el.textContent = storageError || (saved ? 'Сохранено в этом браузере' : initialNote); el.classList.toggle('se-error', !!storageError); }
    const retry = container.querySelector('[data-se-retry]'); if (retry) retry.hidden = !storageError || corrupt;
  }
  function find(id) {
    for (let ci = 0; ci < doc.columns.length; ci++) {
      const arr = doc.columns[ci];
      for (let i=0;i<arr.length;i++) {
        if (arr[i].id === id) return {item:arr[i], list:arr, index:i, column:ci, parent:null};
        const kids = arr[i].children || [];
        for (let j=0;j<kids.length;j++) if (kids[j].id === id) return {item:kids[j], list:kids, index:j, column:ci, parent:arr[i]};
      }
    }
    return null;
  }
  function roundRect(ctx,x,y,w,h,r,fill) {
    r=Math.max(0,Math.min(r,w/2,h/2)); ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); ctx.fillStyle=fill; ctx.fill();
  }
  function splitLines(ctx, input, maxWidth) {
    const paragraphs=String(input || '').replace(/\r/g,'').split('\n'), result=[];
    for (const paragraph of paragraphs) {
      if (!paragraph) { result.push(''); continue; }
      let line='';
      for (const word of paragraph.split(/\s+/)) {
        if (!word) continue;
        const combined=line ? line+' '+word : word;
        if (ctx.measureText(combined).width <= maxWidth) {line=combined; continue;}
        if (line) { result.push(line); line=''; }
        let chunk='';
        for (const ch of word) {
          if (chunk && ctx.measureText(chunk+ch).width > maxWidth) {result.push(chunk); chunk=ch;} else chunk+=ch;
        }
        line=chunk;
      }
      result.push(line);
    }
    return result;
  }
  function validColor(color, fallback) {return /^#[0-9a-f]{6}$/i.test(color || '') ? color : fallback;}
  function badgeInk(color) {const s=validColor(color,'#2559F6'); return (parseInt(s.slice(1,3),16)*.299+parseInt(s.slice(3,5),16)*.587+parseInt(s.slice(5,7),16)*.114)>160?'#111315':'#ffffff';}
  function loadedImage(url) {
    if (!url) return null;
    if (!images.has(url)) {
      const img = new Image(); const entry={img,ready:false,failed:false}; images.set(url,entry);
      img.onload=()=>{entry.ready=true; redraw();}; img.onerror=()=>{entry.failed=true; redraw();}; img.src=url;
    }
    return images.get(url);
  }
  function draw(canvas, documentValue, opts={}) {
    const scale=opts.scale || 1; canvas.width=WIDTH*scale; canvas.height=HEIGHT*scale;
    const ctx=canvas.getContext('2d'); ctx.scale(scale,scale); ctx.fillStyle='#0c0e10';ctx.fillRect(0,0,WIDTH,HEIGHT);
    const bad=[], hit=[];
    const issue=(id,label) => {if (!bad.some(v=>v.id===id && v.label===label)) bad.push({id,label});};
    ctx.textBaseline='top';ctx.textAlign='left';
    ctx.font='15px Arial';ctx.fillStyle='#eceef0'; const sec=splitLines(ctx,documentValue.section,165); if(sec.length>2) issue('section','Подпись раздела не помещается'); sec.slice(0,2).forEach((line,i)=>ctx.fillText(line, MARGIN+4, 38+i*18));
    ctx.font='34px Arial'; const maxTitle=WIDTH-MARGIN*2-178; const title=splitLines(ctx,documentValue.title,maxTitle-14); if(title.length>1) issue('title','Заголовок не помещается в одну строку');
    const first=title[0] || ''; const titleWidth=Math.min(maxTitle,Math.max(14,ctx.measureText(first).width+14)); ctx.fillStyle='#AEFF65';ctx.fillRect(MARGIN+174,34,titleWidth,42);ctx.fillStyle='#0b0d0e';ctx.fillText(first,MARGIN+181,37);
    hit.push({id:'title',x:MARGIN+174,y:34,w:maxTitle,h:42});
    function measureBlock(item,w,isChild=false) {
      const pad=isChild?12:15, bw=item.badge?.enabled && item.badge?.text ? (item.badge.compound ? 112 : 83) : 0;
      const available=w-pad*2, inlineWidth=available-(bw?bw+8:0), badgeBelow=!!bw && inlineWidth<85;
      if(bw && bw>available) issue(item.id,'Бейдж «'+(item.title || 'элемент')+'» не помещается — уменьшите число колонок в группе или расширьте внешнюю колонку');
      ctx.font=(item.type==='accent'?'bold ':'')+(isChild?'16':'18')+'px Arial';
      const heading=splitLines(ctx,item.title,Math.max(1,badgeBelow?available:inlineWidth));
      ctx.font=(isChild?'14':'16')+'px Arial';const body=splitLines(ctx,item.body,Math.max(35,w-pad*2));
      const headingCount=item.title ? heading.length : 0, bodyCount=item.body ? body.length : 0;
      if (headingCount>2) issue(item.id,'Заголовок «'+(item.title || 'элемент')+'» не помещается — уменьшите число колонок в группе или расширьте внешнюю колонку');
      if (bodyCount>5) issue(item.id,'Текст «'+(item.title || 'элемент')+'» не помещается');
      if (item.badge?.enabled) {
        ctx.font='11px Arial';if(ctx.measureText(item.badge.text || '').width>(item.badge.compound?98:73)) issue(item.id,'Название бейджа «'+(item.title || 'элемент')+'» не помещается');
        if(item.badge.compound && ctx.measureText(item.badge.due || '').width>98) issue(item.id,'Срок бейджа «'+(item.title || 'элемент')+'» не помещается');
      }
      const img=item.image ? loadedImage(item.image) : null;
      if(img && (!img.ready || img.failed)) issue(item.id,img.failed?'Не удалось открыть изображение «'+item.title+'»':'Изображение загружается');
      const imgH=img ? 95 : 0;
      const badgeExtra=badgeBelow?(item.badge.compound?46:28):0;
      const textH=Math.max(18,Math.min(2,headingCount)*21)+badgeExtra+(bodyCount?10+Math.min(5,bodyCount)*19:0);
      return {heading,body,headingCount,bodyCount,pad,img,imgH,badgeBelow,badgeExtra,h:Math.max(isChild?55:82,pad*2+textH+(imgH?imgH+10:0),item.badge?.enabled && item.badge.compound?68:0)};
    }
    function renderBadge(item,x,y,w) {
      const b=item.badge;if(!b?.enabled || !b.text)return;
      const color=validColor(b.color,'#2559F6');ctx.font='11px Arial';ctx.textAlign='center';
      if(b.compound){roundRect(ctx,x+w-127,y+12,112,38,7,color);ctx.fillStyle=badgeInk(color);ctx.fillText((b.text||'').slice(0,100),x+w-71,y+15);roundRect(ctx,x+w-122,y+31,102,15,4,'#0c0e10');ctx.fillStyle='#f0f2f4';ctx.fillText((b.due||'').slice(0,100),x+w-71,y+33);}
      else {roundRect(ctx,x+w-98,y+12,83,20,5,color);ctx.fillStyle=badgeInk(color);ctx.fillText((b.text||'').slice(0,100),x+w-56.5,y+16);}
      ctx.textAlign='left';
    }
    function drawBlock(item,x,y,w,isChild=false) {
      const data=measureBlock(item,w,isChild); const {h,pad}=data;
      if(item.type !== 'text') roundRect(ctx,x,y,w,h,isChild?8:15,item.type==='accent'?validColor(item.color,'#AEFF65'):isChild?'#0c0e10':'#1d1f23');
      const ink=item.type==='accent'?badgeInk(validColor(item.color,'#AEFF65')):'#f2f3f5';
      ctx.fillStyle=ink;ctx.font=(item.type==='accent'?'bold ':'')+(isChild?'16':'18')+'px Arial';
      data.heading.slice(0,2).forEach((line,i)=>ctx.fillText(line,x+pad,y+pad+i*21));
      const headingHeight=Math.max(18,Math.min(2,data.headingCount)*21);
      renderBadge(item,x,data.badgeBelow ? y+pad+headingHeight-6 : y,w);
      let cy=y+pad+headingHeight+data.badgeExtra;
      if(data.imgH){cy+=10;if(data.img?.ready){const img=data.img.img;const iw=w-pad*2, ih=data.imgH, factor=Math.min(iw/img.width,ih/img.height);ctx.drawImage(img,x+pad+(iw-img.width*factor)/2,cy+(ih-img.height*factor)/2,img.width*factor,img.height*factor);}cy+=data.imgH;}
      if(data.bodyCount){cy+=10;ctx.font=(isChild?'14':'16')+'px Arial';ctx.fillStyle=item.type==='accent'?ink:'#b9bdc4';data.body.slice(0,5).forEach((line,i)=>ctx.fillText(line,x+pad,cy+i*19));}
      hit.push({id:item.id,x,y,w,h}); return h;
    }
    function measureGroup(item,w) {
      ctx.font='18px Arial';const heading=splitLines(ctx,item.title,w-30);if(heading.length>2)issue(item.id,'Заголовок группы «'+item.title+'» не помещается');
      const headH=Math.max(48,16+Math.min(2,heading.length)*20+10);let hh=headH;
      const count=Math.max(1,Math.min(3,Number(item.innerColumns)||1));const children=item.children || [];const childW=(w-24-(count-1)*8)/count;
      const rows=[];for(let i=0;i<children.length;i+=count){const row=children.slice(i,i+count);const rowH=Math.max(...row.map(child=>measureBlock(child,childW,true).h));rows.push({children:row,height:rowH});hh+=rowH+8;}
      if(!children.length)hh+=15;return {heading,headH,h:hh+4,rows,childW};
    }
    function drawGroup(item,x,y,w) {
      const group=measureGroup(item,w);roundRect(ctx,x,y,w,group.h,15,'#1d1f23');
      ctx.font='18px Arial';ctx.fillStyle='#f0f1f3';group.heading.slice(0,2).forEach((line,i)=>ctx.fillText(line,x+15,y+12+i*20));
      hit.push({id:item.id,x,y,w,h:group.h}); let yy=y+group.headH;
      for(const row of group.rows) {row.children.forEach((child,index)=>drawBlock(child,x+12+index*(group.childW+8),yy,group.childW,true));yy+=row.height+8;}
      return group.h;
    }
    const weights=layouts[documentValue.layout], available=WIDTH-MARGIN*2-GAP*(weights.length-1), total=weights.reduce((a,b)=>a+b,0);let x=MARGIN;
    for(let i=0;i<weights.length;i++){
      const w=available*weights[i]/total;let y=116;
      for(const item of documentValue.columns[i] || []){
        const h=item.type==='group'?drawGroup(item,x,y,w):drawBlock(item,x,y,w);
        if(y+h>HEIGHT-29) issue(item.id,'Элемент «'+(item.title||'без названия')+'» не помещается на слайде');
        y+=h+12;
      }
      x+=w+GAP;
    }
    if(opts.select && selected){const box=[...hit].reverse().find(e=>e.id===selected);if(box){ctx.strokeStyle='#4b8aff';ctx.lineWidth=3;ctx.strokeRect(box.x-2,box.y-2,box.w+4,box.h+4);}}
    return {hits:hit,problems:bad};
  }
  function redraw() {
    if (!container) return;
    const canvas=container.querySelector('[data-se-canvas]');if(!canvas)return;
    const result=draw(canvas,doc,{select:!preview});hits=result.hits;problems=result.problems;
    const error=container.querySelector('[data-se-overflow]'); if(error){error.hidden=!problems.length;error.innerHTML=problems.length?'<strong>Исправьте перед выгрузкой:</strong> '+problems.map(p=>'<button type="button" class="se-problem" data-se-select="'+escapeHtml(p.id)+'">'+escapeHtml(p.label)+'</button>').join(' '):'';}
    const button=container.querySelector('[data-se-action="pdf"]');if(button){button.disabled=!!problems.length;button.title=problems.length?'Исправьте отмеченные элементы':'';}
  }
  function labels(type) {return ({text:'Текст',card:'Карточка',accent:'Акцентная шапка',group:'Группа',island:'Остров',image:'Изображение'})[type] || 'Элемент';}
  function tree() {
    return doc.columns.map((col,i)=>'<div class="se-tree-col"><strong>Колонка '+(i+1)+'</strong>'+col.map(item=>'<button type="button" data-se-select="'+escapeHtml(item.id)+'" class="se-layer '+(selected===item.id?'is-active':'')+'">'+escapeHtml(labels(item.type))+': '+escapeHtml(item.title || 'без названия')+'</button>'+(item.children || []).map(child=>'<button type="button" data-se-select="'+escapeHtml(child.id)+'" class="se-layer se-child '+(selected===child.id?'is-active':'')+'">'+escapeHtml(labels(child.type))+': '+escapeHtml(child.title || 'без названия')+'</button>').join('')).join('')+(col.length?'':'<p class="se-hint">Пока пусто</p>')+'</div>').join('');
  }
  const colorOptions = color => ['#AEFF65','#2559F6','#8E86F9','#FA0F55','#1D1F23','#FFCA56'].map(c=>'<option value="'+c+'" '+(String(color).toUpperCase()===c?'selected':'')+'>'+({'#AEFF65':'Зелёный','#2559F6':'Синий','#8E86F9':'Сиреневый','#FA0F55':'Розовый','#1D1F23':'Тёмный','#FFCA56':'Жёлтый'}[c])+'</option>').join('');
  function inspector() {
    if (!selected) return '<div class="se-hint se-empty">Выберите элемент на слайде или в списке слева. Здесь появятся его настройки.</div>';
    if (selected==='title') return '<label>Заголовок<input data-se-doc="title" value="'+escapeHtml(doc.title)+'"></label><label>Подпись раздела<textarea data-se-doc="section" rows="3">'+escapeHtml(doc.section)+'</textarea></label>';
    const found=find(selected);if(!found)return '';
    const item=found.item, isGroup=item.type==='group';
    const field=(title,key,value,multiline=false)=>'<label>'+title+(multiline?'<textarea data-se-field="'+key+'" rows="3">'+escapeHtml(value)+'</textarea>':'<input data-se-field="'+key+'" value="'+escapeHtml(value)+'">')+'</label>';
    let html='<div class="se-inspector-title"><strong>'+escapeHtml(labels(item.type))+'</strong><span>Колонка '+(found.column+1)+'</span></div>'+field(isGroup?'Название группы':'Заголовок','title',item.title);
    if(!isGroup)html+=field('Описание','body',item.body,true);
    if(item.type==='accent') html+='<label>Цвет шапки<select data-se-field="color">'+colorOptions(item.color)+'</select></label>';
    if(!isGroup){const b=item.badge || badge();html+='<label class="se-check"><input type="checkbox" data-se-badge="enabled" '+(b.enabled?'checked':'')+'> Показывать бейдж</label>';
      if(b.enabled)html+='<label>Название статуса<input data-se-badge="text" value="'+escapeHtml(b.text)+'"></label><label>Цвет бейджа<select data-se-badge="color">'+colorOptions(b.color)+'</select></label><label class="se-check"><input type="checkbox" data-se-badge="compound" '+(b.compound?'checked':'')+'> Добавить строку срока</label>'+(b.compound?'<label>Срок<input data-se-badge="due" value="'+escapeHtml(b.due)+'" placeholder="Например, 16.12"></label>':'');
      html+='<label>Изображение <small>PNG, JPEG или WebP до 1 МБ</small><input type="file" accept="image/png,image/jpeg,image/webp" data-se-image></label>'+(item.image?'<span class="se-hint">'+escapeHtml(item.imageName || 'Изображение добавлено')+'</span><button type="button" data-se-action="remove-image">Убрать изображение</button>':'');
    }
    if(isGroup) html+='<label>Островы внутри группы<select data-se-field="innerColumns">'+[1,2,3].map(n=>'<option value="'+n+'" '+(Number(item.innerColumns || 1)===n?'selected':'')+'>'+n+' '+(n===1?'колонка':n===2?'колонки':'колонки')+'</option>').join('')+'</select></label><div class="se-actions"><button type="button" data-se-action="add-island">+ Остров</button><button type="button" data-se-action="add-accent-child">+ Цветная шапка</button></div>';
    html+='<div class="se-actions"><button type="button" data-se-action="up" '+(found.index===0?'disabled':'')+' aria-label="Переместить выше">↑ Выше</button><button type="button" data-se-action="down" '+(found.index===found.list.length-1?'disabled':'')+' aria-label="Переместить ниже">↓ Ниже</button></div>';
    if(!found.parent && doc.columns.length>1)html+='<label>Переместить в колонку<select data-se-move-column><option value="">Выберите колонку</option>'+doc.columns.map((_,i)=>'<option value="'+i+'" '+(i===found.column?'disabled':'')+'>Колонка '+(i+1)+'</option>').join('')+'</select></label>';
    html+='<button type="button" class="se-delete" data-se-action="delete">Удалить '+escapeHtml(isGroup?'группу':'элемент')+'</button>';return html;
  }
  function render() {
    if(!container)return;
    const layoutButtons=[['1','1 колонка'],['2','2 колонки'],['2-asym','2: узкая / широкая'],['3','3 колонки']].map(([id,label])=>'<button type="button" data-se-layout="'+id+'" aria-pressed="'+(doc.layout===id)+'" class="'+(doc.layout===id?'is-active':'')+'">'+label+'</button>').join('');
    container.innerHTML=`<style>
      #ozon-structure-root .se-app{font:13px/1.4 Arial,sans-serif;color:#14233a;background:#f3f5f8;min-height:calc(100vh - 100px);padding:16px;box-sizing:border-box}
      #ozon-structure-root .se-app *{box-sizing:border-box} #ozon-structure-root .se-app button,#ozon-structure-root .se-app input,#ozon-structure-root .se-app select,#ozon-structure-root .se-app textarea{font:inherit}
      #ozon-structure-root .se-app button{cursor:pointer;border:1px solid #d5deea;background:#fff;color:#24354a;border-radius:6px;padding:7px 10px;min-height:32px}
      #ozon-structure-root .se-app button:disabled{opacity:.5;cursor:not-allowed}#ozon-structure-root .se-app button:focus-visible,#ozon-structure-root .se-app :is(input,textarea,select):focus-visible{outline:2px solid #005bff;outline-offset:2px}
      #ozon-structure-root .se-app button.is-active{background:#e8f0ff;color:#005bff;border-color:#96baff;font-weight:700}#ozon-structure-root .se-app .se-primary{background:#005bff;color:white;border-color:#005bff;font-weight:700}
      #ozon-structure-root .se-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}#ozon-structure-root .se-head h2{margin:0 0 4px;font-size:20px}#ozon-structure-root .se-hint{color:#697a8c;font-size:12px;margin:4px 0}
      #ozon-structure-root .se-columns{display:grid;grid-template-columns:220px minmax(420px,1fr) 260px;gap:12px;align-items:start}#ozon-structure-root .se-panel{background:white;border:1px solid #e1e7ef;border-radius:9px;padding:14px;min-width:0}#ozon-structure-root .se-panel h3{margin:0 0 10px;font-size:14px}
      #ozon-structure-root .se-toolbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:12px}#ozon-structure-root .se-toolbar strong{margin-right:5px}
      #ozon-structure-root .se-canvas-wrap{background:#dfe3e9;padding:14px;border-radius:8px}#ozon-structure-root canvas[data-se-canvas]{display:block;width:100%;height:auto;aspect-ratio:16/9;background:#0c0e10;cursor:pointer}
      #ozon-structure-root .se-caption{display:flex;justify-content:space-between;gap:10px;color:#627187;font-size:11px;margin-top:8px}#ozon-structure-root .se-tree-col{margin:12px 0}#ozon-structure-root .se-layer{display:block;width:100%;text-align:left;margin-top:5px;overflow-wrap:anywhere}#ozon-structure-root .se-layer.se-child{padding-left:22px;font-size:12px}
      #ozon-structure-root .se-panel label{display:block;font-weight:600;margin:12px 0;color:#46566a}#ozon-structure-root .se-panel label input:not([type=checkbox]),#ozon-structure-root .se-panel label textarea,#ozon-structure-root .se-panel label select,#ozon-structure-root .se-add select{display:block;width:100%;border:1px solid #ccd7e4;background:#fff;color:#17283d;border-radius:6px;padding:8px;margin-top:5px;font-weight:400;min-width:0}
      #ozon-structure-root .se-panel label.se-check{display:flex;align-items:center;gap:8px;font-weight:500}#ozon-structure-root .se-panel input[type=checkbox]{width:16px;height:16px}#ozon-structure-root .se-actions{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}#ozon-structure-root .se-delete{color:#a52c31!important}#ozon-structure-root .se-inspector-title{display:flex;justify-content:space-between;gap:8px}
      #ozon-structure-root .se-add{display:grid;gap:8px;margin-top:15px}#ozon-structure-root .se-add select{margin:0}#ozon-structure-root .se-alert{background:#fff3ec;color:#9e3b18;padding:10px;border-radius:6px;margin:10px 0}#ozon-structure-root .se-error{color:#b0202b!important}#ozon-structure-root .se-problem{display:inline!important;color:#9e242b!important;margin:3px;padding:4px!important}
      #ozon-structure-root .se-top-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#ozon-structure-root .se-top-actions button{white-space:nowrap}#ozon-structure-root .se-empty{padding:10px 0}#ozon-structure-root .se-preview .se-side{display:none}#ozon-structure-root .se-preview .se-columns{grid-template-columns:minmax(0,1fr)}
      #ozon-structure-root .se-modal-backdrop{position:fixed;inset:0;z-index:2147483645;background:#07102699;display:flex;align-items:center;justify-content:center;padding:20px}#ozon-structure-root .se-modal{background:#fff;border-radius:12px;padding:24px;width:min(460px,100%);box-shadow:0 12px 50px #0005}#ozon-structure-root .se-modal h3{margin:0 0 10px;font-size:17px}#ozon-structure-root .se-modal p{margin:0 0 18px;color:#46566a}#ozon-structure-root .se-modal .se-actions{justify-content:flex-end}
      @media(max-width:1100px){#ozon-structure-root .se-columns{grid-template-columns:190px minmax(350px,1fr)}#ozon-structure-root .se-inspector{grid-column:1/-1}#ozon-structure-root .se-preview .se-columns{grid-template-columns:1fr}}
      @media(max-width:700px){#ozon-structure-root .se-columns{grid-template-columns:1fr}#ozon-structure-root .se-inspector{grid-column:auto}}
    </style><section class="se-app ${preview?'se-preview':''}" aria-label="Подготовка слайда">
      <header class="se-head"><div><h2>Подготовка слайда</h2><p class="se-hint">Один слайд 16:9 · черновик хранится только в этом браузере</p><p data-se-save role="status" class="se-hint"></p><button type="button" data-se-retry data-se-action="retry" hidden>Повторить сохранение</button></div><div class="se-top-actions"><button type="button" data-se-action="preview">${preview?'Вернуться к редактированию':'Предпросмотр'}</button><button type="button" class="se-primary" data-se-action="pdf">Скачать PDF</button></div></header>
      ${pendingConfirm?'<div class="se-modal-backdrop"><div class="se-modal" role="dialog" aria-modal="true" aria-labelledby="se-dialog-title"><h3 id="se-dialog-title">Подтвердите действие</h3><p>'+escapeHtml(pendingConfirm.text)+'</p><div class="se-actions"><button type="button" data-se-action="cancel-confirm">Отмена</button><button type="button" class="se-primary" data-se-action="accept-confirm">Продолжить</button></div></div></div>':''}
      ${corrupt?'<div class="se-alert">'+escapeHtml(storageError)+' <button type="button" data-se-action="new-after-corrupt">Начать новый слайд</button></div>':''}
      <div class="se-alert" data-se-message ${message?'':'hidden'}>${escapeHtml(message)}</div><div class="se-alert" data-se-overflow role="alert" hidden></div>
      <div class="se-columns"><aside class="se-panel se-side"><h3>Слои слайда</h3><button type="button" class="se-layer ${selected==='title'?'is-active':''}" data-se-select="title">Заголовок и раздел</button>${tree()}
       <div class="se-add"><strong>Добавить элемент</strong><select data-se-add-type aria-label="Тип элемента"><option value="card">Карточка</option><option value="text">Текстовый блок</option><option value="accent">Цветная шапка</option><option value="group">Группа с островами</option><option value="image">Изображение</option></select><select data-se-add-column aria-label="Колонка">${doc.columns.map((_,i)=>'<option value="'+i+'">Колонка '+(i+1)+'</option>').join('')}</select><button type="button" data-se-action="add">+ Добавить</button></div></aside>
       <main class="se-panel"><div class="se-toolbar"><strong>Разметка</strong>${layoutButtons}</div><div class="se-canvas-wrap"><canvas data-se-canvas tabindex="0" aria-label="Предпросмотр слайда. Элементы также доступны в списке слоёв"></canvas></div><div class="se-caption"><span>Нажмите на элемент или выберите его слева</span><span>16:9</span></div><p class="se-hint">Предпросмотр и PDF используют Arial: оригинальный GT Eesti не подключён. PDF содержит изображение слайда; текст в нём нельзя выделить.</p></main>
       <aside class="se-panel se-side se-inspector"><h3>Свойства</h3>${inspector()}</aside></div></section>`;
    updateStatus(); redraw();
    if(pendingConfirm) container.querySelector('[data-se-action="cancel-confirm"]')?.focus();
  }
  function onInput(event){
    const target=event.target; const item=find(selected)?.item;
    if(target.dataset.seDoc){doc[target.dataset.seDoc]=target.value;save();redraw();}
    else if(target.dataset.seField && item){item[target.dataset.seField]=target.value;save();redraw();}
    else if(target.dataset.seBadge && item){item.badge ||= badge(); item.badge[target.dataset.seBadge]=target.type==='checkbox'?target.checked:target.value;save();redraw();}
  }
  function onChange(event){
    const target=event.target;
    if(target.matches('[data-se-image]')){readImage(target);return;}
    if(target.matches('[data-se-move-column]') && target.value!==''){
      const found=find(selected), to=Number(target.value); if(found && !found.parent && doc.columns[to]){found.list.splice(found.index,1);doc.columns[to].push(found.item);save();render();return;}
    }
    if(target.matches('[data-se-field], [data-se-badge]')){if(target.type==='checkbox' || target.tagName==='SELECT'){onInput({target});render();return;}}
  }
  function setMessage(s){message=s;const el=container?.querySelector('[data-se-message]');if(el){el.textContent=s;el.hidden=!s;}}
  function changeLayout(layout, confirmed=false){
    if(layout===doc.layout || !Object.hasOwn(layouts,layout) || !Array.isArray(layouts[layout]))return;
    if(layouts[layout].length<doc.columns.length && !confirmed){pendingConfirm={kind:'layout',value:layout,text:'Перенести элементы в новую сетку? Все тексты, группы и статусы сохранятся.'};render();return;}
    const flat=doc.columns.flat(); const count=layouts[layout].length; const next=Array.from({length:count},()=>[]);
    // Preserve reading order within contiguous columns.
    flat.forEach((item,i)=>{const index=flat.length?Math.min(count-1,Math.floor(i*count/flat.length)):0;next[index].push(item);});
    const candidate={...doc,layout,columns:next};const scratch=document.createElement('canvas');const checked=draw(scratch,candidate);
    const placement=checked.problems.filter(p=>p.label.includes('не помещается на слайде'));
    if(placement.length){setMessage('Сетка не изменена: элементы не помещаются. Сократите содержимое или удалите лишнее и повторите.');return;}
    doc=candidate;setMessage('Разметка изменена; все элементы сохранены.');save();render();
  }
  function onClick(event){
    const target=event.target.closest('button,canvas');if(!target)return;
    if(target.matches('[data-se-layout]')){changeLayout(target.dataset.seLayout);return;}
    if(target.matches('[data-se-select]')){selected=target.dataset.seSelect;message='';render();return;}
    if(target.matches('[data-se-canvas]')){const rect=target.getBoundingClientRect();const x=(event.clientX-rect.left)*WIDTH/rect.width,y=(event.clientY-rect.top)*HEIGHT/rect.height;const hit=[...hits].reverse().find(b=>x>=b.x && x<=b.x+b.w && y>=b.y && y<=b.y+b.h);if(hit){selected=hit.id;render();return;}}
    const action=target.dataset.seAction, found=find(selected);
    if(action==='cancel-confirm'){pendingConfirm=null;render();return;}
    else if(action==='accept-confirm'){
      const pending=pendingConfirm;pendingConfirm=null;
      if(pending?.kind==='layout'){changeLayout(pending.value,true);render();return;}
      if(pending?.kind==='delete'){const chosen=find(pending.value);if(chosen){chosen.list.splice(chosen.index,1);selected=chosen.parent?.id || null;save();}render();return;}
      if(pending?.kind==='new'){corrupt=false;storageError='';doc=newDoc();selected=null;saved=false;message='Создан новый слайд';render();return;}
    }
    else if(action==='retry'){save();}
    else if(action==='new-after-corrupt'){pendingConfirm={kind:'new',text:'Начать новый слайд? Сохранённая ранее запись будет заменена только после следующего изменения.'};render();return;}
    else if(action==='preview'){preview=!preview;render();return;}
    else if(action==='add'){const type=container.querySelector('[data-se-add-type]').value, col=Number(container.querySelector('[data-se-add-column]').value);const item=createItem(type);doc.columns[col].push(item);selected=item.id;message='';save();render();return;}
    else if((action==='add-island'||action==='add-accent-child') && found && found.item.type==='group'){const item=createItem(action==='add-island'?'island':'accent');found.item.children.push(item);selected=item.id;save();render();return;}
    else if((action==='up'||action==='down') && found){const next=found.index+(action==='up'?-1:1);if(next>=0&&next<found.list.length){[found.list[found.index],found.list[next]]=[found.list[next],found.list[found.index]];save();render();return;}}
    else if(action==='delete' && found){const question=found.item.type==='group'?'Удалить группу «'+found.item.title+'» вместе со всеми островами?':'Удалить элемент «'+found.item.title+'»?';pendingConfirm={kind:'delete',value:found.item.id,text:question};render();return;}
    else if(action==='remove-image' && found){found.item.image='';found.item.imageName='';save();render();return;}
    else if(action==='pdf'){exportPdf();}
  }
  function readImage(input){
    const file=input.files?.[0], found=find(selected);if(!file||!found)return;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1024*1024){setMessage('Выберите PNG, JPEG или WebP размером не больше 1 МБ.');input.value='';return;}
    const reader=new FileReader();reader.onerror=()=>setMessage('Не удалось прочитать изображение.');reader.onload=()=>{
      const url=String(reader.result), test=new Image();test.onerror=()=>setMessage('Не удалось открыть это изображение.');test.onload=()=>{found.item.image=url;found.item.imageName=file.name;images.set(url,{img:test,ready:true,failed:false});message='Изображение добавлено локально';save();render();};test.src=url;
    };reader.readAsDataURL(file);
  }
  function pdfFromJpeg(jpegBytes, imageWidth, imageHeight){
    const encoder=new TextEncoder(), chunks=[], offsets=[0];let length=0;
    const add=value=>{const bytes=typeof value==='string'?encoder.encode(value):value;chunks.push(bytes);length+=bytes.length;};
    const obj=(number,body)=>{offsets[number]=length;add(number+' 0 obj\n');add(body);add('\nendobj\n');};
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4]=length;add('4 0 obj\n<< /Type /XObject /Subtype /Image /Width '+imageWidth+' /Height '+imageHeight+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpegBytes.length+' >>\nstream\n');add(jpegBytes);add('\nendstream\nendobj\n');
    const stream='q\n960 0 0 540 0 0 cm\n/Im0 Do\nQ\n';obj(5,'<< /Length '+encoder.encode(stream).length+' >>\nstream\n'+stream+'endstream');
    const xref=length;add('xref\n0 6\n0000000000 65535 f \n');for(let i=1;i<=5;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');add('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');return new Blob(chunks,{type:'application/pdf'});
  }
  async function exportPdf(){
    try{
      const canvas=document.createElement('canvas');const check=draw(canvas,doc,{scale:2});if(check.problems.length){setMessage('PDF не создан: сначала исправьте отмеченные элементы.');redraw();return;}
      setMessage('Подготавливаем PDF…');const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Не удалось создать изображение')),'image/jpeg',0.96));
      const pdf=pdfFromJpeg(new Uint8Array(await blob.arrayBuffer()),canvas.width,canvas.height);const url=URL.createObjectURL(pdf);const link=document.createElement('a');link.href=url;link.download='FCRM-slide.pdf';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);setMessage('PDF подготовлен и передан браузеру для скачивания.');
    }catch(error){setMessage('Не удалось создать PDF. Изменения сохранены в редакторе; попробуйте ещё раз.');}
  }
  function onKeydown(event){if(!pendingConfirm)return;const modal=container.querySelector('.se-modal');if(event.key==='Escape'){event.preventDefault();pendingConfirm=null;render();return;}if(event.key==='Tab' && modal){const buttons=[...modal.querySelectorAll('button:not(:disabled)')];if(buttons.length && (!modal.contains(document.activeElement) || (event.shiftKey && document.activeElement===buttons[0]) || (!event.shiftKey && document.activeElement===buttons[buttons.length-1]))){event.preventDefault();(event.shiftKey?buttons[buttons.length-1]:buttons[0]).focus();}}}
  return {mount(host){container=host;container.addEventListener('click',onClick);container.addEventListener('input',onInput);container.addEventListener('change',onChange);container.addEventListener('keydown',onKeydown);render();}, getState(){return doc;}};
}
