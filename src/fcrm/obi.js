function getJiraIssueTypeIconSvg(issueTypeName) {
  const t = String(issueTypeName || 'Задача').trim();
  const low = t.toLowerCase();
  if (low === 'epic' || low === 'эпик' || low.includes('epic') || low.includes('эпик')) {
    return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#9333EA"/><path d="M8.8 3.5L4.8 8.7H7.7L7.2 12.5L11.2 7.3H8.3L8.8 3.5Z" fill="#FFFFFF"/></svg>';
  }
  if (low.includes('bug') || low.includes('ошибк') || low.includes('дефект') || low.includes('инцидент')) {
    return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#DC2626"/><circle cx="8" cy="8" r="2.8" fill="#FFFFFF"/></svg>';
  }
  if (low.includes('story') || low.includes('истори') || low.includes('feature') || low.includes('фича')) {
    return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#16A34A"/><path d="M5 4.2H11V12L8 9.8L5 12V4.2Z" fill="#FFFFFF"/></svg>';
  }
  if (low.includes('аналит') || low.includes('analysis') || low.includes('research') || low.includes('исслед')) {
    return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#0284C7"/><circle cx="7.5" cy="7.5" r="2.5" stroke="#FFFFFF" stroke-width="1.6"/><path d="M9.5 9.5L11.8 11.8" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/></svg>';
  }
  if (/улучшен|improvement/.test(low)) {
    return '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#00867C"/><path d="M8 12V4.5M4.7 7.8 8 4.5l3.3 3.3" fill="none" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  if (/заявк|request/.test(low)) {
    return '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#B45309"/><path d="M5 4.5h6v7H5zM7 7h2M7 9h2" fill="none" stroke="white" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  // Задача / Task / Разработка (стандартный синий чекбокс Jira Task)
  return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#2563EB"/><path d="M4.8 8.2L7 10.4L11.3 5.8" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

// Adapted from ozon-sed-dashboard, preview-widget-ui.js (InputSelect 400).
function installFcrmObi(){
  const selectSelector='#ozon-structure-root select';
  let active,sequence=0;
  const enhanced = new WeakSet();
  function enhanceSelect(select) {
    if (enhanced.has(select)) return;
    enhanced.add(select);
    const label = select.closest('label');
    const labelText = select.getAttribute('aria-label') || (label ? Array.from(label.childNodes).filter(node => node.nodeType === 3).map(node => node.textContent).join(' ').trim() : '') || 'Выбор';
    const issueType=select.matches('[data-kind],[name="issueType"],[data-filter="type"],[data-issue-type]');
    function addTypeIcon(node,item){
      if(!item?.value||(!issueType&&!select.closest('[data-thread-picker="issueType"]')))return;
      node.classList.add('fc-type-option');
      node.insertAdjacentHTML('afterbegin',getJiraIssueTypeIconSvg(item.textContent));
    }
    const priority=select.hasAttribute('data-priority-select');
    function decorate(el,name){
      el.querySelector('.ozon-priority-icon')?.remove();
      el.insertAdjacentHTML('afterbegin',jiraPriorityService.icon(name));
    }
    const wrap = document.createElement('span');
    wrap.className = 'obi-compact-select';
    const trigger = document.createElement('button');
    trigger.type = 'button'; trigger.className = 'obi-compact-select-trigger';
    trigger.setAttribute('aria-label', labelText); trigger.setAttribute('aria-haspopup', 'listbox'); trigger.setAttribute('aria-expanded', 'false');
    const value = document.createElement('span'); value.className = 'obi-compact-select-value';
    const arrow = document.createElement('span'); arrow.className = 'obi-compact-select-chevron'; arrow.setAttribute('aria-hidden', 'true');
    if(select.getAttribute('aria-busy')==='true')trigger.setAttribute('aria-busy','true');
    const caption=document.createElement('span');
    if(select.hasAttribute('data-filter')){
      caption.className='o3-field-label';
      caption.textContent=labelText;
      trigger.append(caption);
    }
    trigger.append(value, arrow);
    const list = document.createElement('span'); list.className = 'obi-compact-select-list'; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', labelText); list.hidden = true;
    list.id='fc-options-'+(++sequence);
    list.setAttribute('popover','manual');
    trigger.setAttribute('aria-controls',list.id);
    wrap.append(trigger, list); select.insertAdjacentElement('afterend', wrap);
    select.classList.add('obi-select-source'); select.tabIndex = -1; select.hidden=true; select.setAttribute('aria-hidden', 'true');
    function close(focus) {
      if(active?.list===list)active=null;
      if(list.matches(':popover-open'))list.hidePopover();
      wrap.classList.remove('open'); list.hidden = true; trigger.setAttribute('aria-expanded', 'false');
      if (focus && trigger.isConnected && !trigger.disabled) trigger.focus();
    }
    function statusBadge(node,item){
      if(!item?.dataset.tone)return;
      const badge=document.createElement('em');
      badge.className=item.dataset.tone;
      badge.textContent=item.textContent;
      node.replaceChildren(badge);
    }
    function sync() {
      const option = select.options[select.selectedIndex];
      value.textContent = option ? option.textContent : 'Выберите значение';
      const selected=!!option?.value;
      caption.hidden=!selected;
      const title=selected?labelText + ': ' + value.textContent:value.textContent;
      trigger.setAttribute('aria-label',title);
      if(caption.isConnected)trigger.title=title;
      statusBadge(value,option);
      addTypeIcon(value,option);
      if(priority&&option)decorate(value,option.textContent);
      trigger.disabled = select.disabled;
      if (trigger.disabled) close(false);
      else if (document.activeElement === select) trigger.focus();
      if (!wrap.classList.contains('open')) return;
      list.replaceChildren();
      Array.from(select.options).forEach(item => {
        const choice = document.createElement('button'); choice.type = 'button'; choice.className = 'obi-compact-select-option';
        choice.setAttribute('role', 'option'); choice.setAttribute('aria-selected', String(item.selected)); choice.disabled = item.disabled;
        choice.tabIndex = -1; choice.textContent = item.textContent;
        choice.dataset.value=item.value;
        statusBadge(choice,item);
        addTypeIcon(choice,item);
        if(priority)decorate(choice,item.textContent);
        choice.addEventListener('click', event => {
          event.preventDefault();
          select.value = item.value; close(true); select.dispatchEvent(new Event('change', { bubbles: true }));
          if (trigger.isConnected && !trigger.disabled && (document.activeElement === choice || document.activeElement === document.body)) trigger.focus();
        });
        list.append(choice);
      });
    }
    function open(focusOption) {
      document.querySelectorAll('.obi-compact-select.open').forEach(other => { if (other !== wrap) other.querySelector('.obi-compact-select-trigger')?.click(); });
      if (trigger.disabled) return;
      wrap.classList.add('open'); list.hidden = false; trigger.setAttribute('aria-expanded', 'true'); sync();
      active={list,close,position};
      const searchable=select.hasAttribute('data-searchable')||select.options.length>7||select.hasAttribute('data-filter');
      let input;
      if(searchable){
        input=document.createElement('input');
        input.type='search';input.placeholder='Поиск';input.className='obi-find';
        input.setAttribute('aria-label','Поиск · '+labelText);
        const empty=document.createElement('span');empty.className='obi-empty';empty.textContent='Ничего не найдено';empty.hidden=true;
        const options=document.createElement('span');
        options.className='obi-options';
        options.append(...list.children,empty);
        list.append(input,options);
        input.oninput=e=>{
          e.stopPropagation();
          const query=input.value.toLocaleLowerCase().trim();
          for(const row of list.querySelectorAll('button'))row.hidden=!row.textContent.toLocaleLowerCase().includes(query);
          options.scrollTop=0;
          empty.hidden=!!list.querySelector('button:not([hidden])');
        };
        input.onkeydown=e=>{
          if(e.key==='Enter'){e.preventDefault();list.querySelector('button:not([hidden]):not(:disabled)')?.click()}
          if(['Home','End'].includes(e.key))e.stopPropagation();
        };
      }
      function position(){
      const box=trigger.getBoundingClientRect();
      const width=Math.min(innerWidth-16,Math.max(box.width,select.options.length>7?264:208));
      const below=innerHeight-box.bottom-12,up=below<230&&box.top>below;
      Object.assign(list.style,{width:width+'px',left:Math.max(8,Math.min(box.left,innerWidth-width-8))+'px',
        maxHeight:Math.max(80,Math.min(300,up?box.top-12:below))+'px',top:up?'auto':(box.bottom+4)+'px',bottom:up?(innerHeight-box.top+4)+'px':'auto'});
      }
      position();
      list.showPopover();
      const until=performance.now()+350;
      function settle(){
        if(!trigger.isConnected||!list.matches(':popover-open'))return;
        position();
        if(performance.now()<until)requestAnimationFrame(settle);
      }
      requestAnimationFrame(settle);
      if(input&&!focusOption)input.focus({preventScroll:true});
      if (focusOption) (list.querySelector('[aria-selected="true"]:not(:disabled)') || list.querySelector('button:not(:disabled)'))?.focus();
    }
    trigger.addEventListener('click', event => { event.preventDefault(); wrap.classList.contains('open') ? close(false) : open(false); });
    // A wrapping label must never invoke the hidden native select's popup.
    select.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); if (!trigger.disabled) open(false); });
    trigger.addEventListener('keydown', event => {
      if (!wrap.classList.contains('open')&&(event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); event.stopPropagation(); open(true); }
    });
    wrap.addEventListener('keydown', event => {
      if (event.key === 'Escape' && wrap.classList.contains('open')) { event.preventDefault(); event.stopPropagation(); close(true); return; }
      if (!wrap.classList.contains('open') || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const choices = Array.from(list.querySelectorAll('button:not([hidden]):not(:disabled)')); if (!choices.length) return;
      event.preventDefault(); event.stopPropagation();
      const index = choices.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : event.key === 'ArrowDown' ? Math.min(choices.length - 1, index + 1) : Math.max(0, index < 0 ? choices.length - 1 : index - 1);
      choices[next].focus();
    });
    wrap.addEventListener('focusout',()=>setTimeout(()=>{
      if(wrap.isConnected&&!wrap.contains(document.activeElement)&&active?.list===list)close(false);
    }));
    wrap.addEventListener('keydown',e=>{if(e.key==='Tab')close(true)});
    select.addEventListener('focus', () => { if (!trigger.disabled) trigger.focus(); });
    select.addEventListener('change', sync);
    new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'selected', 'label'] });
    sync();
    if (document.activeElement === select && !trigger.disabled) trigger.focus();
    return trigger;
  }
  installFcrmObi.enhance=enhanceSelect;
  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(selectSelector)) enhanceSelect(node);
    node.querySelectorAll(selectSelector).forEach(enhanceSelect);
  }
  document.addEventListener('close',()=>active?.close(false),true);
  scan(document.body);
  new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', event => {
    document.querySelectorAll('.obi-compact-select.open').forEach(wrap => {
      if (!wrap.contains(event.target)) wrap.querySelector('.obi-compact-select-trigger')?.click();
    });

  });
  document.addEventListener('scroll',e=>{if(active&&!active.list.contains(e.target))active.position()},true);
  window.addEventListener('resize',()=>active?.close(false));
}
