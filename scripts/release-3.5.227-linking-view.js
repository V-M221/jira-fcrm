  const linkingDashboard = (function createLinkingDashboard() {
    const projectTask = /^(задача проекта|project task)$/i;
    const inProject = /^(в проекте|in project)$/i;
    const devKeyPattern = /^(OB|OBFRONT)-\d+$/;
    const fcrmKeyPattern = /^FCRM-\d+$/;
    const keyPattern = /^[A-Z][A-Z0-9_]*-\d+$/;
    const sideState = () => ({mode:'sprint',sprint:'',component:'',epic:'',epicTitle:'',epicQuery:'',epicOptions:[],epicSearching:false,query:'',linkFilter:'all',rows:null,loading:false,error:''});
    const state = {left:sideState(),right:sideState(),selectedLeft:'',selectedRight:'',optionsLoading:false,optionsLoaded:false,optionsWarnings:[],devSprints:[],fcrmSprints:[],components:[],busy:false,notice:'',error:''};
    let optionsController = null, leftController = null, rightController = null, leftSearchController = null, rightSearchController = null;
    const paint = () => { if (activeDashboardView === 'linking') renderStructure(); };
    const escape = value => escapeHtml(String(value ?? ''));
    const cleanKey = value => String(value || '').trim().toUpperCase();
    const readName = value => typeof value === 'string' ? value : value?.value || value?.name || '';
    const byName = (a,b) => String(a.name || '').localeCompare(String(b.name || ''),'ru',{numeric:true});
    const activeRank = sprint => ({active:0,future:1,closed:2}[String(sprint.state || '').toLowerCase()] ?? 3);
    const sortSprints = (a,b) => activeRank(a)-activeRank(b) || (Date.parse(b.startDate || '') || 0)-(Date.parse(a.startDate || '') || 0) || byName(a,b);
    const isEpic = value => /^(epic|эпик)$/i.test(String(value || '').trim());
    function currentFields() {
      return [...new Set(['summary','status','issuetype','project','components','issuelinks',discoveredFields.epicLink || CONFIG.epicFieldId].filter(Boolean))].join(',');
    }
    async function json(url, signal) {
      const response = await fetch(url,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal});
      if (!response.ok) throw new Error('Jira ответила HTTP ' + response.status);
      return response.json();
    }
    async function boardSprints(board, signal) {
      let start = 0;
      const values = [];
      while (true) {
        const params = new URLSearchParams({state:'active,future,closed',startAt:String(start),maxResults:'50'});
        const page = await json('/rest/agile/1.0/board/' + encodeURIComponent(board.id) + '/sprint?' + params,signal);
        if (!Array.isArray(page.values)) throw new Error('Jira не вернула список спринтов');
        for (const sprint of page.values) {
          if (sprint?.id && sprint.name && (!sprint.originBoardId || String(sprint.originBoardId) === String(board.id))) values.push({id:String(sprint.id),name:String(sprint.name),state:String(sprint.state || '').toLowerCase(),startDate:sprint.startDate || '',board:board.name});
        }
        start += page.values.length;
        if (!page.values.length || page.isLast === true || (page.total != null && Number.isFinite(Number(page.total)) && start >= Number(page.total)) || (page.isLast == null && page.total == null && page.values.length < 50)) break;
      }
      return values;
    }
    async function projectComponents(project, signal) {
      const items = await json('/rest/api/2/project/' + encodeURIComponent(project) + '/components',signal);
      if (!Array.isArray(items)) throw new Error('Jira не вернула компоненты');
      return items.filter(item => item?.id && /^\d+$/.test(String(item.id)) && item.name && item.archived !== true).map(item => ({id:String(item.id),name:String(item.name),project}));
    }
    async function loadOptions(force = false) {
      if (state.optionsLoading || (state.optionsLoaded && !force)) return;
      optionsController?.abort();
      const controller = new AbortController(); optionsController = controller;
      state.optionsLoading = true; state.optionsWarnings = []; paint();
      const devBoards = developmentDashboard.boards().map(board => ({id:String(board.boardId),name:board.name}));
      const fcrmBoard = {id:String(CONFIG.rapidViewId),name:'FCRM'};
      const jobs = [...devBoards.map(board => ({kind:'dev',label:board.name,run:() => boardSprints(board,controller.signal)})),
        {kind:'fcrm',label:'FCRM',run:() => boardSprints(fcrmBoard,controller.signal)},
        ...['OB','OBFRONT'].map(project => ({kind:'component',label:project,run:() => projectComponents(project,controller.signal)}))];
      const results = await Promise.allSettled(jobs.map(job => job.run()));
      if (controller.signal.aborted || optionsController !== controller) return;
      const dev=[], fcrm=[], components=[];
      results.forEach((result,index) => {
        if (result.status === 'rejected') {
          const job=jobs[index];
          state.optionsWarnings.push('Не удалось загрузить ' + job.label + ': ' + (result.reason?.message || 'ошибка Jira'));
          if (job.kind === 'dev') dev.push(...state.devSprints.filter(item=>item.board === job.label));
          else if (job.kind === 'fcrm') fcrm.push(...state.fcrmSprints);
          else components.push(...state.components.filter(item=>item.project === job.label));
          return;
        }
        (jobs[index].kind === 'dev' ? dev : jobs[index].kind === 'fcrm' ? fcrm : components).push(...result.value);
      });
      state.devSprints = [...new Map(dev.map(item => [item.id,item])).values()].sort(sortSprints);
      state.fcrmSprints = [...new Map(fcrm.map(item => [item.id,item])).values()].sort(sortSprints);
      state.components = components.sort((a,b) => a.project.localeCompare(b.project) || byName(a,b));
      state.optionsLoaded = true; state.optionsLoading = false; paint();
    }
    function normalize(raw, side) {
      const key = cleanKey(raw?.key), fields = raw?.fields || {};
      if (!(side === 'left' ? devKeyPattern : fcrmKeyPattern).test(key)) return null;
      const rawLinks = fields.issuelinks;
      let linksKnown = Array.isArray(rawLinks);
      const links = [];
      for (const link of Array.isArray(rawLinks) ? rawLinks : []) {
        const target = link?.inwardIssue || link?.outwardIssue;
        const other = cleanKey(target?.key);
        if (!other) { linksKnown = false; continue; }
        if (!(side === 'left' ? fcrmKeyPattern : devKeyPattern).test(other)) continue;
        const description = String(link.inwardIssue ? link.type?.inward || '' : link.type?.outward || '').trim();
        if (!description) { linksKnown = false; continue; }
        if (!(side === 'left' ? projectTask : inProject).test(description)) continue;
        links.push({key:other,id:/^\d+$/.test(String(link.id || '')) ? String(link.id) : '',summary:String(target.fields?.summary || '')});
      }
      const rawEpic = fields[discoveredFields.epicLink || CONFIG.epicFieldId] || fields.epic?.key || '';
      const epic = cleanKey(typeof rawEpic === 'string' ? rawEpic : rawEpic?.key || rawEpic?.value || '');
      return {key,summary:String(fields.summary || key),status:String(fields.status?.name || ''),type:String(fields.issuetype?.name || ''),epic:keyPattern.test(epic) ? epic : '',linksKnown,links,raw};
    }
    async function issuePages(url, jql, signal, progress) {
      const items = [], seen = new Set(); let start = 0;
      while (true) {
        const params = new URLSearchParams({jql,fields:currentFields(),startAt:String(start),maxResults:'100'});
        const data = await json(url + '?' + params,signal);
        if (!Array.isArray(data.issues)) throw new Error('Jira вернула неполный список задач');
        if (data.startAt != null && Number(data.startAt) !== start) throw new Error('Jira вернула неверную страницу задач');
        for (const issue of data.issues) {
          if (!issue?.key) throw new Error('Jira вернула задачу без ключа');
          if (seen.has(issue.key)) throw new Error('Состав задач изменился во время загрузки. Обновите список.');
          seen.add(issue.key); items.push(issue);
        }
        start += data.issues.length;
        if (progress) progress(start,data.total);
        const total = data.total == null ? null : Number(data.total);
        if (!data.issues.length) {
          if (Number.isFinite(total) && start < total) throw new Error('Jira вернула неполный список задач');
          break;
        }
        if (data.isLast === true || (Number.isFinite(total) && start >= total) || (total === null && data.isLast == null && data.issues.length < 100)) break;
      }
      return items;
    }
    function selectionReady(side) {
      return side.mode === 'sprint' ? /^\d+$/.test(side.sprint) : keyPattern.test(side.epic);
    }
    async function fcrmEpicDescendants(epicKey, signal, progress) {
      const queue=[{key:epicKey,raw:null}], visited=new Set(), results=new Map();
      while (queue.length) {
        const next=queue.shift(), parentKey=next.key;
        if (visited.has(parentKey)) continue;
        visited.add(parentKey);
        const parent=next.raw || await json('/rest/api/2/issue/' + encodeURIComponent(parentKey) + '?fields=' + encodeURIComponent(currentFields()),signal);
        const parentType=parent.fields?.issuetype?.name;
        if (cleanKey(parent?.key) !== parentKey || !parentType || (parentKey === epicKey && !isEpic(parentType)) || !Array.isArray(parent.fields?.issuelinks)) throw new Error('Не удалось проверить состав ' + parentKey);
        const childKeys=[];
        for (const link of parent.fields.issuelinks) {
          const target=link?.inwardIssue || link?.outwardIssue, key=cleanKey(target?.key);
          if (!key) throw new Error('Jira вернула неполную связь ' + parentKey);
          if (!fcrmKeyPattern.test(key)) continue;
          const description=String(link.inwardIssue ? link.type?.inward || '' : link.type?.outward || '').trim();
          if (!description) throw new Error('Jira вернула неполную связь ' + parentKey);
          if (inProject.test(description) && !visited.has(key)) childKeys.push(key);
        }
        const raw=isEpic(parentType) ? await issuePages('/rest/agile/1.0/epic/' + encodeURIComponent(parentKey) + '/issue','project = FCRM ORDER BY updated DESC',signal,progress) : [];
        const found=new Set(raw.map(issue=>cleanKey(issue.key)));
        const missing=[...new Set(childKeys)].filter(key=>!found.has(key));
        for (let i=0;i<missing.length;i+=40) {
          const batch=missing.slice(i,i+40);
          const children=await issuePages('/rest/api/2/search','project = FCRM AND key in (' + batch.join(',') + ') ORDER BY updated DESC',signal,progress);
          const returned=new Set(children.map(issue=>cleanKey(issue.key)));
          if (batch.some(key=>!returned.has(key))) throw new Error('Не удалось получить все задачи ' + parentKey);
          raw.push(...children);
        }
        for (const issue of raw) {
          const key=cleanKey(issue?.key), type=issue?.fields?.issuetype?.name;
          if (!fcrmKeyPattern.test(key) || !type) throw new Error('Jira вернула неполные данные задачи ' + parentKey);
          if (!isEpic(type)) results.set(key,issue);
          if (!visited.has(key)) queue.push({key,raw:issue});
        }
      }
      return [...results.values()];
    }
    async function loadSide(which) {
      const side = state[which], previous = which === 'left' ? leftController : rightController;
      previous?.abort();
      const controller = new AbortController();
      if (which === 'left') leftController = controller; else rightController = controller;
      side.rows = null; side.error = ''; side.loading = false; side.progress = ''; state.error = ''; state.notice = '';
      if (which === 'left') state.selectedLeft = ''; else state.selectedRight = '';
      if (!selectionReady(side)) { paint(); return; }
      side.loading = true; paint();
      try {
        await discoverJiraIssueFields();
        if (controller.signal.aborted) return;
        const projectJql = which === 'left' ? 'project in (OB, OBFRONT)' : 'project = FCRM';
        const component = which === 'left' && /^\d+$/.test(side.component) ? ' AND component = ' + side.component : '';
        const endpoint = side.mode === 'epic' ? '/rest/agile/1.0/epic/' + encodeURIComponent(side.epic) + '/issue' : '/rest/api/2/search';
        const sprint = side.mode === 'sprint' ? ' AND sprint = ' + side.sprint : '';
        const jql = projectJql + ' AND issuetype != Epic' + sprint + component + ' ORDER BY updated DESC';
        const progress = (loaded,total) => { side.progress = 'Загружено ' + loaded + (Number.isFinite(Number(total)) && total != null ? ' из ' + total : ''); paint(); };
        const raw = which === 'right' && side.mode === 'epic' ? await fcrmEpicDescendants(side.epic,controller.signal,progress) : await issuePages(endpoint,jql,controller.signal,progress);
        if (controller.signal.aborted) return;
        if (raw.some(issue=>!issue?.fields?.issuetype?.name)) throw new Error('Jira вернула задачи без типа');
        side.rows = raw.map(issue => normalize(issue,which)).filter(issue => issue && !isEpic(issue.type));
        side.progress = '';
      } catch (error) {
        if (!controller.signal.aborted) { side.error = 'Не удалось загрузить задачи: ' + (error?.message || 'ошибка Jira'); side.rows = null; }
      } finally { if (!controller.signal.aborted) {side.loading = false; paint();} }
    }
    async function findEpics(which) {
      const side = state[which];
      const old = which === 'left' ? leftSearchController : rightSearchController; old?.abort();
      const controller = new AbortController();
      if (which === 'left') leftSearchController = controller; else rightSearchController = controller;
      const query = side.epicQuery.trim().toLocaleLowerCase();
      if (!query) { side.epicOptions=[]; side.error='Введите ключ, название или Epic Метку.'; paint(); return; }
      side.epicSearching = true; side.error = ''; side.epicOptions = []; paint();
      try {
        await discoverJiraIssueFields();
        if (controller.signal.aborted) return;
        const project = which === 'left' ? 'OBPROJECT' : 'FCRM';
        const exact = cleanKey(query);
        let list;
        if (keyPattern.test(exact) && exact.startsWith(project + '-')) {
          const fields=[...new Set(['summary','status','issuetype',discoveredFields.epicName].filter(Boolean))].join(',');
          list=[await json('/rest/api/2/issue/' + encodeURIComponent(exact) + '?fields=' + encodeURIComponent(fields),controller.signal)];
        } else list = await loadEpicSearchCatalog('project = ' + project,discoveredFields.epicName,controller.signal);
        if (controller.signal.aborted) return;
        const matches = list.filter(issue => cleanKey(issue.key).startsWith(project + '-') && isEpic(issue.fields?.issuetype?.name) && epicSearchText(issue,discoveredFields.epicName).includes(query));
        side.epicOptions = matches.slice(0,40).map(issue => ({key:cleanKey(issue.key),summary:String(issue.fields?.summary || issue.key),label:String(readName(discoveredFields.epicName ? issue.fields?.[discoveredFields.epicName] : '') || ''),status:String(issue.fields?.status?.name || '')}));
        side.epicOptions.forEach(item=>rememberEpicVisual(item.key,{label:item.label}));
        if (!side.epicOptions.length) side.error = 'Эпики не найдены.';
        else if (matches.length > 40) side.error = 'Показаны первые 40 эпиков. Уточните запрос.';
      } catch (error) { if (!controller.signal.aborted) side.error = 'Не удалось найти эпик: ' + (error?.message || 'ошибка Jira'); }
      finally { if (!controller.signal.aborted) {side.epicSearching=false; paint();} }
    }
    function visibleRows(side) {
      const query = side.query.trim().toLocaleLowerCase();
      return (side.rows || []).filter(issue => {
        const relation = !issue.linksKnown ? 'unknown' : issue.links.length ? 'linked' : 'unlinked';
        return (side.linkFilter === 'all' || side.linkFilter === relation) && (!query || [issue.key,issue.summary,issue.status,issue.epic,...issue.links.map(link=>link.key)].join(' ').toLocaleLowerCase().includes(query));
      });
    }
    function replaceRow(which, issue) {
      const side = state[which];
      if (side.rows) side.rows = side.rows.map(current => current.key === issue.key ? issue : current);
    }
    async function readIssue(key) {
      const raw = await json('/rest/api/2/issue/' + encodeURIComponent(key) + '?fields=' + encodeURIComponent(currentFields()),AbortSignal.timeout(20000));
      if (cleanKey(raw?.key) !== key || !raw.fields) throw new Error('Jira вернула неполные данные задачи');
      return raw;
    }
    async function readPair(devKey, fcrmKey) {
      if (!devKeyPattern.test(devKey) || !fcrmKeyPattern.test(fcrmKey)) throw new Error('Выберите задачу разработки и задачу FCRM');
      const [devRaw,fcrmRaw] = await Promise.all([readIssue(devKey),readIssue(fcrmKey)]);
      const dev = normalize(devRaw,'left'), fcrm = normalize(fcrmRaw,'right');
      if (!dev?.type || isEpic(dev.type) || !fcrm?.type || isEpic(fcrm.type)) throw new Error('Связь доступна между задачами, а не эпиками');
      if (!dev.linksKnown || !fcrm.linksKnown) throw new Error('Jira не вернула полные сведения о связях. Обновите задачи.');
      const left = dev.links.filter(link => link.key === fcrmKey), right = fcrm.links.filter(link => link.key === devKey);
      const ids = list => list.map(link=>link.id).sort().join(',');
      if (left.some(link=>!link.id) || right.some(link=>!link.id) || left.length !== right.length || ids(left) !== ids(right)) throw new Error('Jira вернула неоднозначное состояние связи. Обновите задачи перед повтором.');
      return {dev,fcrm,devRaw,fcrmRaw,links:left};
    }
    async function matchingLinkType() {
      await loadIssueLinkTypes();
      const types = discoveredIssueLinkTypes.filter(type => (projectTask.test(String(type.inward || '').trim()) && inProject.test(String(type.outward || '').trim())) || (projectTask.test(String(type.outward || '').trim()) && inProject.test(String(type.inward || '').trim())));
      if (types.length !== 1 || (!types[0].id && !types[0].name)) throw new Error('Не удалось однозначно определить тип связи «Задача проекта / В проекте» в Jira');
      return types[0];
    }
    async function synchronize(pair) {
      const jobs = [syncStrategyLinks(pair.fcrmRaw)];
      if (tasks.some(task => task.key === pair.fcrm.key)) jobs.push(refreshGeneratedTaskLinks(pair.fcrm.key));
      if (developmentDashboard.getState().groups.some(group => group.issues.some(issue => issue.key === pair.dev.key))) jobs.push(developmentDashboard.refreshOne(pair.dev.key));
      const result = await Promise.allSettled(jobs);
      return result.every(item => item.status === 'fulfilled');
    }
    async function link(devKey, fcrmKey) {
      devKey=cleanKey(devKey); fcrmKey=cleanKey(fcrmKey);
      if (state.busy) return;
      state.busy=true; state.error=''; state.notice='Проверяем связи в Jira…'; paint();
      try {
        let pair = await readPair(devKey,fcrmKey);
        replaceRow('left',pair.dev); replaceRow('right',pair.fcrm);
        if (pair.links.length) {state.notice='Эти задачи уже связаны.'; return;}
        const type = await matchingLinkType();
        const outward = projectTask.test(String(type.outward || '').trim());
        const payload = {type:type.id ? {id:String(type.id)} : {name:type.name},inwardIssue:{key:outward ? devKey : fcrmKey},outwardIssue:{key:outward ? fcrmKey : devKey}};
        let response;
        try { response = await fetch('/rest/api/2/issueLink',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(payload)}); }
        catch (_) { throw new Error('Jira не подтвердила запрос. Обновите задачи перед повтором.'); }
        if (!response.ok) throw new Error('Jira не создала связь (HTTP ' + response.status + ')');
        try { pair = await readPair(devKey,fcrmKey); if (!pair.links.length) throw new Error(); }
        catch (_) { throw new Error('Jira приняла запрос, но связь пока не подтверждена. Обновите задачи перед повтором.'); }
        replaceRow('left',pair.dev); replaceRow('right',pair.fcrm);
        state.notice='Связь создана.';
        if (!await synchronize(pair)) state.notice += ' Для обновления других вкладок может потребоваться обновить задачи.';
      } catch (error) { state.notice=''; state.error=error?.message || 'Не удалось создать связь'; }
      finally { state.busy=false; paint(); }
    }
    async function unlink(devKey, fcrmKey, linkId) {
      devKey=cleanKey(devKey); fcrmKey=cleanKey(fcrmKey); linkId=String(linkId || '');
      if (state.busy || !/^\d+$/.test(linkId)) return;
      state.busy=true; state.error=''; state.notice='Проверяем связь в Jira…'; paint();
      try {
        let pair = await readPair(devKey,fcrmKey);
        if (!pair.links.some(link=>link.id === linkId)) throw new Error('Эта связь уже изменилась в Jira. Обновите задачи.');
        let response;
        try { response = await fetch('/rest/api/2/issueLink/' + encodeURIComponent(linkId),{method:'DELETE',credentials:'same-origin',headers:{Accept:'application/json'}}); }
        catch (_) { throw new Error('Jira не подтвердила удаление. Обновите задачи перед повтором.'); }
        if (!response.ok) throw new Error('Jira не удалила связь (HTTP ' + response.status + ')');
        try { pair=await readPair(devKey,fcrmKey); if (pair.links.some(link=>link.id === linkId)) throw new Error(); }
        catch (_) { throw new Error('Jira приняла удаление, но ещё не подтвердила результат. Обновите задачи.'); }
        replaceRow('left',pair.dev); replaceRow('right',pair.fcrm);
        state.notice='Связь удалена.';
        if (!await synchronize(pair)) state.notice += ' Для обновления других вкладок может потребоваться обновить задачи.';
      } catch (error) {state.notice=''; state.error=error?.message || 'Не удалось удалить связь';}
      finally {state.busy=false; paint();}
    }
    function sprintOptions(items,selected) {
      return '<option value="">Выберите спринт</option>' + items.map(item => '<option value="' + escape(item.id) + '"' + (item.id === selected ? ' selected' : '') + '>' + escape((item.board ? item.board + ' · ' : '') + item.name + (item.state === 'active' ? ' · активный' : item.state === 'future' ? ' · будущий' : item.state === 'closed' ? ' · прошедший' : '')) + '</option>').join('');
    }
    function controls(which) {
      const side = state[which], disabled = state.busy ? ' disabled' : '';
      const modes = '<div class="ozon-link-modes" role="group" aria-label="Способ выбора задач">' + [['sprint','Спринт'],['epic',which === 'left' ? 'Эпик OBPROJECT' : 'Эпик FCRM']].map(([value,label]) => '<button type="button" class="ozon-ext-btn' + (side.mode === value ? '' : ' ozon-ext-btn-surface') + '" data-link-work-action="mode" data-side="' + which + '" data-value="' + value + '" aria-pressed="' + (side.mode === value) + '"' + disabled + '>' + label + '</button>').join('') + '</div>';
      if (side.mode === 'sprint') {
        const components = which === 'left' ? '<label>Компонент<select data-link-work-action="component" data-side="left"' + disabled + '><option value="">Все компоненты</option>' + ['OB','OBFRONT'].map(project => '<optgroup label="' + project + '">' + state.components.filter(item=>item.project === project).map(item=>'<option value="' + escape(item.id) + '"' + (side.component === item.id ? ' selected' : '') + '>' + escape(item.name) + '</option>').join('') + '</optgroup>').join('') + '</select></label>' : '';
        return modes + '<div class="ozon-link-controls">' + components + '<label>Спринт<select data-link-work-action="sprint" data-side="' + which + '"' + disabled + '>' + sprintOptions(which === 'left' ? state.devSprints : state.fcrmSprints,side.sprint) + '</select></label></div>';
      }
      const options = side.epicOptions.length ? '<div class="ozon-link-epic-options" role="group" aria-label="Результаты поиска эпиков">' + side.epicOptions.map((item,index) => '<button type="button" data-link-work-action="pick-epic" data-side="' + which + '" data-index="' + index + '"' + disabled + '><span class="ozon-mono">' + escape(item.key) + '</span>' + (item.label ? ' ' + epicVisualPlaceholder(item.key) : '') + '<span>' + escape(item.summary) + '</span>' + (item.status ? '<small>' + escape(item.status) + '</small>' : '') + '</button>').join('') + '</div>' : '';
      return modes + '<div class="ozon-link-epic-search"><label>Ключ, название или Epic Метка<input type="search" data-link-work-action="epic-query" data-side="' + which + '" value="' + escape(side.epicQuery) + '" placeholder="Поиск эпика"' + disabled + '></label><button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="find-epic" data-side="' + which + '"' + (state.busy || side.epicSearching ? ' disabled' : '') + '>' + (side.epicSearching ? 'Ищем…' : 'Найти') + '</button></div>' + (side.epic ? '<div class="ozon-link-selected-epic">Выбран: <a href="/browse/' + escape(side.epic) + '" target="_blank" rel="noopener noreferrer">' + escape(side.epic) + '</a> ' + epicVisualPlaceholder(side.epic) + (side.epicTitle ? ' · ' + escape(side.epicTitle) : '') + '</div>' : '') + options;
    }
    function rowHtml(issue,which,otherKeys,highlighted) {
      const selected = (which === 'left' ? state.selectedLeft : state.selectedRight) === issue.key;
      const links = issue.links.map(link => {
        const outside = otherKeys && !otherKeys.has(link.key);
        const dev = which === 'left' ? issue.key : link.key, fcrm = which === 'right' ? issue.key : link.key;
        return '<span class="ozon-link-related" title="' + escape((link.summary || link.key) + (outside ? ' · вне загруженного набора' : '')) + '"><a href="/browse/' + escape(link.key) + '" target="_blank" rel="noopener noreferrer">' + escape(link.key) + '</a>' + (outside ? '<span class="ozon-link-outside">вне выборки</span>' : '') + (link.id ? '<button type="button" class="ozon-link-remove" data-link-work-action="unlink" data-dev="' + escape(dev) + '" data-fcrm="' + escape(fcrm) + '" data-id="' + escape(link.id) + '" aria-label="Удалить связь ' + escape(dev) + ' и ' + escape(fcrm) + '" title="Удалить связь"' + (state.busy ? ' disabled' : '') + '>×</button>' : '') + '</span>';
      }).join('');
      const relation = !issue.linksKnown ? '<span class="ozon-link-unknown">Связи не проверены</span>' : links || '<span class="ozon-link-empty">Нет связи</span>';
      const epic = issue.epic ? '<span class="ozon-link-parent">Epic: <a href="/browse/' + escape(issue.epic) + '" target="_blank" rel="noopener noreferrer">' + escape(issue.epic) + '</a> ' + epicVisualPlaceholder(issue.epic) + '</span>' : '';
      return '<tr class="ozon-link-row' + (selected ? ' is-selected' : '') + (highlighted ? ' is-related' : '') + '" data-link-work-row data-side="' + which + '" data-key="' + escape(issue.key) + '" tabindex="0" aria-selected="' + selected + '" draggable="' + !state.busy + '"><td><div class="ozon-link-task"><span class="ozon-link-grip" aria-hidden="true" title="Перетащите на задачу в другой таблице">⠿</span><div class="ozon-link-task-body"><div class="ozon-link-keyline"><a class="ozon-mono" href="/browse/' + escape(issue.key) + '" target="_blank" rel="noopener noreferrer">' + escape(issue.key) + '</a>' + (issue.status ? getStatusBadgeHtml(issue.status) : '') + epic + '</div><div class="ozon-link-summary" title="' + escape(issue.summary) + '">' + escape(issue.summary) + '</div></div><button type="button" class="ozon-link-choose" data-link-work-action="choose" data-side="' + which + '" data-key="' + escape(issue.key) + '" aria-label="Выбрать ' + escape(issue.key) + '" aria-pressed="' + selected + '"' + (state.busy ? ' disabled' : '') + '>' + (selected ? 'Выбрана' : 'Выбрать') + '</button></div></td><td><div class="ozon-link-related-list">' + relation + '</div></td></tr>';
    }
    function panel(which) {
      const side = state[which], other = state[which === 'left' ? 'right' : 'left'];
      const selectedOther = which === 'left' ? state.selectedRight : state.selectedLeft;
      const otherIssue = other.rows?.find(item=>item.key === selectedOther);
      const related = new Set((otherIssue?.links || []).map(link=>link.key));
      const otherKeys = other.rows ? new Set(other.rows.map(item=>item.key)) : null;
      const rows = visibleRows(side), disabled = state.busy ? ' disabled' : '';
      const total = side.rows?.length || 0, unlinked = side.rows?.filter(issue=>issue.linksKnown && !issue.links.length).length || 0, unknown = side.rows?.filter(issue=>!issue.linksKnown).length || 0;
      const stats = side.rows ? 'Всего: ' + total + ' · без связи: ' + unlinked + (unknown ? ' · не проверены: ' + unknown : '') : 'Задачи ещё не загружены';
      const filter = '<div class="ozon-link-list-tools"><input type="search" data-link-work-action="query" data-side="' + which + '" aria-label="Поиск по загруженным задачам" placeholder="Поиск по ключу, названию или связи" value="' + escape(side.query) + '"' + disabled + '><select data-link-work-action="link-filter" data-side="' + which + '" aria-label="Фильтр по связям"' + disabled + '>' + [['all','Все'],['unlinked','Без связи'],['linked','Со связью'],['unknown','Не проверены']].map(([value,label])=>'<option value="' + value + '"' + (side.linkFilter === value ? ' selected' : '') + '>' + label + '</option>').join('') + '</select><button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="refresh" data-side="' + which + '" title="Обновить задачи из Jira"' + (state.busy || side.loading || !selectionReady(side) ? ' disabled' : '') + '>Обновить</button></div>';
      let body;
      if (side.loading) body='<div class="ozon-link-placeholder" role="status">Загружаем задачи из Jira…' + (side.progress ? ' ' + escape(side.progress) : '') + '</div>';
      else if (!side.rows) body='<div class="ozon-link-placeholder">' + (side.mode === 'sprint' ? 'Выберите спринт.' : 'Найдите и выберите эпик.') + '</div>';
      else if (!rows.length) body='<div class="ozon-link-placeholder">' + (total ? 'Нет задач по текущему фильтру.' : 'В выбранном наборе задач нет.') + '</div>';
      else body='<div class="ozon-link-scroll" data-link-work-scroll="' + which + '"><table class="ozon-link-table"><thead><tr><th>Задача</th><th>Связи</th></tr></thead><tbody>' + rows.map(issue=>rowHtml(issue,which,otherKeys,related.has(issue.key))).join('') + '</tbody></table></div>';
      return '<section class="ozon-link-panel" aria-label="' + (which === 'left' ? 'Задачи разработки' : 'Задачи FCRM') + '"><header><div><h2>' + (which === 'left' ? 'Разработка · OB / OBFRONT' : 'Продукт · FCRM') + '</h2><p>' + escape(stats) + '</p></div></header>' + controls(which) + (side.error ? '<p class="ozon-link-error" role="alert">' + escape(side.error) + '</p>' : '') + filter + body + '</section>';
    }
    function html() {
      const left = state.left.rows?.find(item=>item.key === state.selectedLeft), right = state.right.rows?.find(item=>item.key === state.selectedRight);
      const pairExists = Boolean(left?.links.some(link=>link.key === right?.key));
      const canLink = Boolean(left && right && left.linksKnown && right.linksKnown && !pairExists && !state.busy);
      const chosen = left && right ? escape(left.key) + ' ↔ ' + escape(right.key) : 'Выберите по задаче с каждой стороны';
      const warnings = state.optionsWarnings.length ? '<div class="ozon-link-warning" role="status">' + escape(state.optionsWarnings.join(' · ')) + ' <button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="retry-options"' + (state.busy ? ' disabled' : '') + '>Повторить</button></div>' : '';
      return '<section class="ozon-link-dashboard"><div class="ozon-link-heading"><div><h1>Связи задач</h1><p>Эпики используются для отбора задач. Перетащите задачу на другую таблицу или выберите по одной с каждой стороны. Зелёным отмечены связи с выбранной задачей.</p></div><div class="ozon-link-selected-pair"><span>' + chosen + '</span><button type="button" class="ozon-ext-btn" data-link-work-action="link"' + (canLink ? '' : ' disabled') + '>' + (pairExists ? 'Уже связаны' : 'Связать выбранные') + '</button></div></div>' + (state.optionsLoading ? '<p role="status" class="ozon-link-info">Загружаем спринты и компоненты…</p>' : '') + warnings + (state.error ? '<div class="ozon-link-error" role="alert">' + escape(state.error) + '</div>' : state.notice ? '<div class="ozon-link-notice" role="status">' + escape(state.notice) + '</div>' : '') + '<div class="ozon-link-workspace">' + panel('left') + panel('right') + '</div></section>';
    }
    function clearHiddenSelection(which) {
      const field=which === 'left' ? 'selectedLeft' : 'selectedRight';
      if (state[field] && !visibleRows(state[which]).some(issue=>issue.key === state[field])) state[field]='';
    }
    function select(which,key) {
      if (!state[which].rows?.some(issue=>issue.key === key)) return;
      const field = which === 'left' ? 'selectedLeft' : 'selectedRight';
      state[field] = state[field] === key ? '' : key;
      state.error=''; state.notice=''; paint();
    }
    function bind(root) {
      const container = root.querySelector('.ozon-link-dashboard');
      if (!container) return;
      let dragged = null;
      const validSide = side => side === 'left' || side === 'right';
      container.addEventListener('change',event => {
        const element = event.target.closest('[data-link-work-action]'), which = element?.dataset.side;
        if (!element || !validSide(which) || state.busy) return;
        const side = state[which], action = element.dataset.linkWorkAction;
        if (action === 'component' && which === 'left') {side.component = element.value; void loadSide(which);}
        else if (action === 'sprint') {side.sprint = element.value; void loadSide(which);}
        else if (action === 'link-filter') {side.linkFilter = element.value; clearHiddenSelection(which); paint();}
      });
      container.addEventListener('input',event => {
        const element = event.target.closest('[data-link-work-action]'), which = element?.dataset.side;
        if (!element || !validSide(which) || state.busy) return;
        if (element.dataset.linkWorkAction === 'query') {state[which].query = element.value; clearHiddenSelection(which); paint();}
        else if (element.dataset.linkWorkAction === 'epic-query') {const side=state[which]; side.epicQuery=element.value; side.epicOptions=[]; side.epicSearching=false; side.error=''; (which === 'left' ? leftSearchController : rightSearchController)?.abort(); paint();}
      });
      container.addEventListener('keydown',event => {
        const target = event.target;
        if (target.matches('[data-link-work-action="epic-query"]') && event.key === 'Enter') {event.preventDefault(); void findEpics(target.dataset.side); return;}
        const row = target.closest('[data-link-work-row]');
        if (row && target === row && (event.key === 'Enter' || event.key === ' ')) {event.preventDefault(); select(row.dataset.side,row.dataset.key);}
      });
      container.addEventListener('click',event => {
        const button = event.target.closest('[data-link-work-action]');
        if (button && button.tagName === 'BUTTON') {
          const action=button.dataset.linkWorkAction, which=button.dataset.side, side=state[which];
          if (state.busy) return;
          if (action === 'retry-options') {void loadOptions(true); return;}
          if (action === 'link') {void link(state.selectedLeft,state.selectedRight); return;}
          if (action === 'unlink') {void unlink(button.dataset.dev,button.dataset.fcrm,button.dataset.id); return;}
          if (!validSide(which)) return;
          if (action === 'choose') {select(which,button.dataset.key); return;}
          if (action === 'mode' && /^(sprint|epic)$/.test(button.dataset.value)) {side.mode=button.dataset.value; side.epicOptions=[]; side.error=''; void loadSide(which); return;}
          if (action === 'find-epic') {void findEpics(which); return;}
          if (action === 'pick-epic') {
            const item=side.epicOptions[Number(button.dataset.index)];
            if (!item) return;
            side.epic=item.key; side.epicTitle=item.summary; side.epicQuery=item.key; side.epicOptions=[]; side.error='';
            void loadSide(which); return;
          }
          if (action === 'refresh') {void loadSide(which); return;}
        }
        if (event.target.closest('a,button,input,select')) return;
        const row=event.target.closest('[data-link-work-row]');
        if (row && validSide(row.dataset.side)) select(row.dataset.side,row.dataset.key);
      });
      container.addEventListener('dragstart',event => {
        const row=event.target.closest('[data-link-work-row]');
        if (!row || state.busy || !validSide(row.dataset.side)) {event.preventDefault(); return;}
        dragged={side:row.dataset.side,key:row.dataset.key};
        if (event.dataTransfer) {event.dataTransfer.effectAllowed='link'; event.dataTransfer.setData('text/plain',dragged.key);}
        row.classList.add('is-dragging');
      });
      container.addEventListener('dragover',event => {
        const row=event.target.closest('[data-link-work-row]');
        if (!dragged || !row || row.dataset.side === dragged.side || state.busy) return;
        event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect='link';
        container.querySelectorAll('.is-drop-target').forEach(item=>{if(item!==row)item.classList.remove('is-drop-target');});
        row.classList.add('is-drop-target');
      });
      container.addEventListener('dragleave',event => {const row=event.target.closest('[data-link-work-row]'); if (row && !row.contains(event.relatedTarget)) row.classList.remove('is-drop-target');});
      container.addEventListener('drop',event => {
        const row=event.target.closest('[data-link-work-row]');
        if (!dragged || !row || row.dataset.side === dragged.side || state.busy) return;
        event.preventDefault(); event.stopPropagation();
        const dev=dragged.side === 'left' ? dragged.key : row.dataset.key;
        const fcrm=dragged.side === 'right' ? dragged.key : row.dataset.key;
        dragged=null; state.selectedLeft=dev; state.selectedRight=fcrm;
        void link(dev,fcrm);
      });
      container.addEventListener('dragend',()=>{dragged=null; container.querySelectorAll('.is-dragging,.is-drop-target').forEach(row=>row.classList.remove('is-dragging','is-drop-target'));});
    }
    function open() { void loadOptions(); for (const which of ['left','right']) { const side=state[which]; if (side.interrupted && selectionReady(side)) {side.interrupted=false; void loadSide(which);} } }
    function close() {
      for (const controller of [optionsController,leftController,rightController,leftSearchController,rightSearchController]) controller?.abort();
      state.optionsLoading=false;
      for (const side of [state.left,state.right]) {if (side.loading) side.interrupted=true; side.loading=false; side.epicSearching=false;}
    }
    return {html,bind,open,close,getState:()=>state,loadSide,loadOptions,findEpics,normalize,readPair,link,unlink};
  })();
