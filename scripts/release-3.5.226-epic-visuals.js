  // Epic Name and Epic Colour are Jira Software fields, not the issue's ordinary labels.
  const epicVisualCache = new Map();
  const epicVisualQueue = new Set();
  const epicVisualInFlight = new Set();
  let epicVisualWorker = false;
  const epicColorPalette = {
    'ghx-label-0':'#6b778c', 'ghx-label-1':'#8d542e', 'ghx-label-2':'#ff8b00',
    'ghx-label-3':'#ffc400', 'ghx-label-4':'#0747a6', 'ghx-label-5':'#253858',
    'ghx-label-6':'#57d9a3', 'ghx-label-7':'#b93d9e', 'ghx-label-8':'#5243aa',
    'ghx-label-9':'#ff8f73', 'ghx-label-10':'#0065ff', 'ghx-label-11':'#008299',
    'ghx-label-12':'#5e6c84', 'ghx-label-13':'#00875a', 'ghx-label-14':'#de350b'
  };
  const epicComputedColors = new Map();
  function normalizeEpicColor(value) {
    const raw = typeof value === 'string' ? value.trim().toLowerCase() : value && typeof value === 'object' ? String(value.key || value.value || value.name || '').trim().toLowerCase() : '';
    return Object.hasOwn(epicColorPalette,raw) || /^#[0-9a-f]{6}$/.test(raw) ? raw : '';
  }
  function readableEpicText(background) {
    const hex = /^#([0-9a-f]{6})$/i.exec(background);
    const rgb = hex ? [0,2,4].map(i => parseInt(hex[1].slice(i,i+2),16)) : (background.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i) || []).slice(1,4).map(Number);
    if (rgb.length !== 3) return '#ffffff';
    const lum = values => values.map(c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }).reduce((a,c,i) => a + c * [0.2126,0.7152,0.0722][i],0);
    const value = lum(rgb), dark = lum([23,43,77]);
    return (value + .05) / (dark + .05) >= 1.05 / (value + .05) ? '#172b4d' : '#ffffff';
  }
  function epicColorStyle(key) {
    if (!key) return null;
    if (epicComputedColors.has(key)) return epicComputedColors.get(key);
    let background = epicColorPalette[key] || key;
    // Use this Jira installation's own palette where its stylesheet is loaded.
    if (Object.hasOwn(epicColorPalette,key)) {
      try {
        const probe = document.createElement('span');
        probe.className = key;
        probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;left:-10000px;top:-10000px';
        (document.getElementById('jira') || document.body).appendChild(probe);
        const actual = getComputedStyle(probe).backgroundColor;
        probe.remove();
        if (actual && actual !== 'transparent' && !/^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(actual)) background = actual;
      } catch (_) { /* Fall back to the Jira Data Center palette. */ }
    }
    const style = {background, color:readableEpicText(background)};
    epicComputedColors.set(key,style);
    return style;
  }
  function epicVisualPlaceholder(key) {
    return /^[A-Z][A-Z0-9_]*-\d+$/.test(String(key || '')) ? '<span class="ozon-epic-visual" data-epic-visual="' + escapeHtml(key) + '" role="img" hidden></span>' : '';
  }
  function rememberEpicVisual(key, partial) {
    key = String(key || '').toUpperCase();
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) return;
    const record = epicVisualCache.get(key) || {label:'',color:'',until:0};
    if (typeof partial.label === 'string' && partial.label.trim()) record.label = partial.label.trim();
    const color = normalizeEpicColor(partial.color);
    if (color) record.color = color;
    epicVisualCache.set(key,record);
  }
  function paintEpicVisuals(root = document) {
    root.querySelectorAll('[data-epic-visual]').forEach(node => {
      const record = epicVisualCache.get(node.dataset.epicVisual), label = record?.label || '';
      const style = record?.color ? epicColorStyle(record.color) : null;
      node.hidden = !label && !style;
      node.textContent = label;
      node.classList.toggle('is-swatch',!label && Boolean(style));
      node.style.backgroundColor = style?.background || '';
      node.style.color = style?.color || '';
      const description = label ? 'Epic Метка: ' + label : 'Цвет Epic Метки';
      node.title = description;
      node.setAttribute('aria-label',description);
    });
  }
  async function fetchEpicVisualJson(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),10000);
    try {
      const response = await fetch(url,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:controller.signal});
      if (!response.ok) throw new Error('Jira HTTP ' + response.status);
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  async function loadEpicVisualBatch(keys) {
    await discoverJiraIssueFields();
    const results = new Map();
    const fieldIds = [discoveredFields.epicName,discoveredFields.epicColor].filter(Boolean);
    if (fieldIds.length) {
      const params = new URLSearchParams({jql:'key in (' + keys.join(',') + ')',fields:[...new Set(['issuetype',...fieldIds])].join(','),maxResults:String(keys.length)});
      try {
        const data = await fetchEpicVisualJson('/rest/api/2/search?' + params.toString());
        for (const issue of Array.isArray(data.issues) ? data.issues : []) {
          if (!keys.includes(issue.key) || !isEpicIssueType(issue.fields?.issuetype?.name)) continue;
          const fields = issue.fields || {}, raw = discoveredFields.epicName ? fields[discoveredFields.epicName] : '';
          const label = String(typeof raw === 'string' ? raw : raw?.value || raw?.name || '').trim();
          const color = normalizeEpicColor(discoveredFields.epicColor ? fields[discoveredFields.epicColor] : '');
          results.set(issue.key,{label,color});
        }
      } catch (_) { /* Some installations hide internal fields; use Jira's Agile API. */ }
    }
    function saveResult(key, result, allowPrevious = false) {
      const previous = epicVisualCache.get(key);
      const label = result?.label || (allowPrevious ? previous?.label : '') || '';
      const color = result?.color || (allowPrevious ? previous?.color : '') || '';
      epicVisualCache.set(key,{label,color,until:Date.now() + (color ? 120000 : 30000)});
      if (label) epicNameLabelByKey[key] = label;
    }
    for (const [key,result] of results) saveResult(key,result,true);
    paintEpicVisuals();
    const fallback = keys.filter(key => !results.get(key)?.label || !results.get(key)?.color);
    let cursor = 0;
    await Promise.all(Array.from({length:Math.min(3,fallback.length)},async () => {
      while (cursor < fallback.length) {
        const key = fallback[cursor++];
        try {
          const data = await fetchEpicVisualJson('/rest/agile/1.0/epic/' + encodeURIComponent(key));
          const previous = results.get(key) || {};
          const result = {label:previous.label || String(data.name || '').trim(),color:previous.color || normalizeEpicColor(data.color)};
          results.set(key,result);
          saveResult(key,result);
        } catch (_) {
          // Keep the last known appearance during transient Jira errors.
          saveResult(key,results.get(key),true);
        }
        paintEpicVisuals();
      }
    }));

  }
  function requestEpicVisuals(keys) {
    const now = Date.now();
    for (const key of keys) {
      if (/^[A-Z][A-Z0-9_]*-\d+$/.test(key) && (epicVisualCache.get(key)?.until || 0) <= now && !epicVisualInFlight.has(key)) epicVisualQueue.add(key);
    }
    if (epicVisualWorker || !epicVisualQueue.size) return;
    epicVisualWorker = true;
    void (async () => {
      try {
        while (epicVisualQueue.size) {
          const batch = [...epicVisualQueue].slice(0,30);
          batch.forEach(key => { epicVisualQueue.delete(key); epicVisualInFlight.add(key); });
          try { await loadEpicVisualBatch(batch); }
          catch (_) {
            for (const key of batch) {
              const previous = epicVisualCache.get(key) || {label:'',color:''};
              epicVisualCache.set(key,{...previous,until:Date.now() + 30000});
            }
          } finally { batch.forEach(key => epicVisualInFlight.delete(key)); }
        }
      } finally { epicVisualWorker = false; }
    })();
  }
  function collectKnownEpics() {
    const keys = new Set(Object.keys(epicNameByKey));
    const add = value => {
      const key = String(value || '').toUpperCase();
      if (/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) keys.add(key);
    };
    const addTask = task => {
      if (!task) return;
      add(task.epicKey);
      if (isEpicIssueType(task.issueTypeName || task.issueType)) add(task.key);
      for (const link of [...(task.projectTaskLinks || []),...(task.inProjectLinks || []),...(task.otherLinks || []),...(task.links || [])]) {
        add(link.epicKey);
        if (isEpicIssueType(link.issueTypeName || link.issueType)) add(link.key);
      }
    };
    tasks.forEach(addTask);
    for (const issue of strategicDashboard.getState().issues) {
      if (isEpicIssueType(issue.fields?.issuetype?.name)) add(issue.key);
      const value = discoveredFields.epicLink && issue.fields?.[discoveredFields.epicLink];
      add(typeof value === 'string' ? value : value?.key || value?.value);
      add(issue.fields?.epic?.key);
    }
    for (const group of developmentDashboard.getState().groups) (group.issues || []).forEach(addTask);
    const reportState = sprintReport.getState();
    for (const row of reportState.report?.rows || []) addTask(row);
    for (const entry of reportState.sprintResults.values()) for (const row of entry.report?.rows || []) addTask(row);
    Object.values(epicObprojectByFcrmEpicKey).forEach(item => add(item?.key));
    return keys;
  }
  function decorateEpicVisuals(root) {
    const known = collectKnownEpics();
    root.querySelectorAll('tr a[href*="/browse/"]').forEach(anchor => {
      const key = /\/browse\/([A-Z][A-Z0-9_]*-\d+)/i.exec(anchor.getAttribute('href') || '')?.[1]?.toUpperCase();
      if (!key || (!known.has(key) && !anchor.closest('.ozon-dev-epic-inline:not(.ozon-dev-sprint-value),.ozon-strategy-epic-value'))) return;
      if (anchor.dataset.epicVisualDecorated === key) return;
      const visual = document.createElement('span');
      visual.className = 'ozon-epic-visual'; visual.dataset.epicVisual = key; visual.setAttribute('role','img'); visual.hidden = true;
      let previous = anchor;
      while (previous.nextElementSibling?.matches('.ozon-ext-copy-ref,.ozon-ext-refresh-ref')) previous = previous.nextElementSibling;
      previous.insertAdjacentElement('afterend',visual);
      anchor.dataset.epicVisualDecorated = key;
    });
    const keys = [...root.querySelectorAll('[data-epic-visual]')].map(node => node.dataset.epicVisual);
    paintEpicVisuals(root);
    requestEpicVisuals(keys);
  }
