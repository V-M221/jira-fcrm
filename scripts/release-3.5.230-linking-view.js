  const linkingDashboard = (function createLinkingDashboard() {
    const projectTask = /^(задача проекта|project task)$/i;
    const inProject = /^(в проекте|in project)$/i;
    const devKeyPattern = /^(OB|OBFRONT)-\d+$/;
    const fcrmKeyPattern = /^FCRM-\d+$/;
    const keyPattern = /^[A-Z][A-Z0-9_]*-\d+$/;
    const groupLabels = {left:{stream:'Стрим',epic:'Эпик',project:'Проект',sprint:'Спринт'},right:{component:'Компонент',epic:'Эпик'}};
    function savedGrouping(which, defaults) {
      try {
        const value=JSON.parse(localStorage.getItem('ozon-link-grouping-' + which + '-v1') || 'null');
        if (Array.isArray(value) && value.every(key=>Object.hasOwn(groupLabels[which],key)) && new Set(value).size === value.length) return value;
      } catch (_) {}
      return defaults;
    }
    const sideState = which => ({mode:'sprint',sprint:'',sprints:[],teams:[],components:[],epic:'',epicTitle:'',epicQuery:'',epicOptions:[],epicSearching:false,query:'',linkFilter:'all',rows:null,loading:false,error:'',expandedLinks:new Set(),collapsedSearchLinks:new Set(),grouping:savedGrouping(which,which === 'left' ? ['stream','epic'] : ['component','epic']),collapsed:new Set(),menu:'',sprintQuery:'',componentQuery:'',closedBoards:new Set(),closedLoading:false,metadataWarning:''});
    const state = {left:sideState('left'),right:sideState('right'),helpOpen:false,selectedLeft:'',selectedRight:'',optionsLoading:false,optionsLoaded:false,optionsWarnings:[],devSprints:[],fcrmSprints:[],components:[],pointsByBoard:{},busy:false,notice:'',error:''};
    try {const current=developmentDashboard.getState().teamIds || []; state.left.teams=developmentDashboard.boards().filter(board=>current.includes(String(board.name).toLowerCase())).map(board=>String(board.boardId));} catch (_) {}
    const metadataCache = new Map();
    let optionsController = null, leftController = null, rightController = null, leftSearchController = null, rightSearchController = null, closedController = null;
    function saveGrouping(which) {try {localStorage.setItem('ozon-link-grouping-' + which + '-v1',JSON.stringify(state[which].grouping));} catch (_) {}}
    const paint = () => { if (activeDashboardView === 'linking') renderStructure(); };
    const escape = value => escapeHtml(String(value ?? ''));
    const cleanKey = value => String(value || '').trim().toUpperCase();
    const readName = value => typeof value === 'string' ? value : value?.value || value?.name || '';
    const byName = (a,b) => String(a.name || '').localeCompare(String(b.name || ''),'ru',{numeric:true});
    const activeRank = sprint => ({active:0,future:1,backlog:2,closed:3}[String(sprint.state || '').toLowerCase()] ?? 4);
    const sortSprints = (a,b) => activeRank(a)-activeRank(b) || ((a.state === 'closed' ? -1 : 1) * ((Date.parse(a.startDate || '') || 0)-(Date.parse(b.startDate || '') || 0))) || byName(a,b);
    const isEpic = value => /^(epic|эпик)$/i.test(String(value || '').trim());
    function currentFields() {
      return [...new Set(['summary','status','issuetype','project','components','issuelinks','sprint','closedSprints',discoveredFields.sprint || CONFIG.sprintFieldId,discoveredFields.epicLink || CONFIG.epicFieldId,...Object.values(state.pointsByBoard)].filter(Boolean))].join(',');
    }
    async function json(url, signal) {
      const response = await fetch(url,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal});
      if (!response.ok) throw new Error('Jira ответила HTTP ' + response.status);
      return response.json();
    }
    async function boardSprints(board, signal, states = 'active,future,closed') {
      let start = 0;
      const values = [];
      while (true) {
        const params = new URLSearchParams({state:states,startAt:String(start),maxResults:'50'});
        const page = await json('/rest/agile/1.0/board/' + encodeURIComponent(board.id) + '/sprint?' + params,signal);
        if (!Array.isArray(page.values)) throw new Error('Jira не вернула список спринтов');
        for (const sprint of page.values) {
          if (sprint?.id && sprint.name && String(sprint.originBoardId || '') === String(board.id)) values.push({id:String(sprint.id),name:String(sprint.name),state:String(sprint.state || '').toLowerCase(),startDate:sprint.startDate || '',board:board.name,boardId:String(board.id)});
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
      const jobs = [...devBoards.map(board => ({kind:'dev',label:board.name,run:() => boardSprints(board,controller.signal,'active,future')})),
        {kind:'fcrm',label:'FCRM',run:() => boardSprints(fcrmBoard,controller.signal)},
        ...['OB','OBFRONT'].map(project => ({kind:'component',label:project,run:() => projectComponents(project,controller.signal)})),
        ...devBoards.map(board=>({kind:'points',label:board.name,boardId:board.id,run:async()=>{const config=await json('/rest/agile/1.0/board/' + encodeURIComponent(board.id) + '/configuration',controller.signal); const field=String(config.estimation?.field?.fieldId || ''); return /^customfield_\d+$/.test(field) ? field : '';}}))];
      const results = await Promise.allSettled(jobs.map(job => job.run()));
      if (controller.signal.aborted || optionsController !== controller) return;
      const dev=[], fcrm=[], components=[];
      results.forEach((result,index) => {
        if (result.status === 'rejected') {
          const job=jobs[index];
          state.optionsWarnings.push('Не удалось загрузить ' + job.label + ': ' + (result.reason?.message || 'ошибка Jira'));
          if (job.kind === 'dev') dev.push(...state.devSprints.filter(item=>item.board === job.label));
          else if (job.kind === 'fcrm') fcrm.push(...state.fcrmSprints);
          else if (job.kind === 'component') components.push(...state.components.filter(item=>item.project === job.label));
          return;
        }
        if (jobs[index].kind === 'points') {
          state.pointsByBoard[jobs[index].boardId]=result.value;
          if (!result.value) state.optionsWarnings.push('Для ' + jobs[index].label + ' не настроено поле оценки');
        } else (jobs[index].kind === 'dev' ? dev : jobs[index].kind === 'fcrm' ? fcrm : components).push(...result.value);
      });
      const closed = state.devSprints.filter(item=>item.state === 'closed' && state.left.closedBoards.has(String(item.boardId)));
      const backlogs = devBoards.map(board=>({id:'backlog-' + board.id,name:'Бэклог · ' + board.name,state:'backlog',board:board.name,boardId:board.id,isBacklog:true}));
      state.devSprints = [...new Map([...dev,...closed,...backlogs].map(item => [item.id,item])).values()].sort(sortSprints);
      state.fcrmSprints = [...new Map(fcrm.map(item => [item.id,item])).values()].sort(sortSprints);
      state.components = components.sort((a,b) => a.project.localeCompare(b.project) || byName(a,b));
      for (const item of [...metadataCache.values()]) if (item.raw) remember(item.raw);
      for (const side of [state.left,state.right]) {
        const rows=side.rows;
        if (rows?.length) void enrichRows(rows,controller.signal).then(complete=>{
          if (!controller.signal.aborted && side.rows === rows) {side.metadataWarning=complete ? '' : 'Не удалось получить часть сведений о связанных задачах или эпиках.'; paint();}
        }).catch(()=>{});
      }
      state.optionsLoaded = true; state.optionsLoading = false; paint();
    }
    function parseSprint(value) {
      if (value && typeof value === 'object') return {id:String(value.id || ''),name:String(value.name || ''),state:String(value.state || '').toLowerCase(),startDate:value.startDate || '',boardId:String(value.originBoardId || value.boardId || value.rapidViewId || '')};
      if (typeof value !== 'string') return null;
      const get = name => new RegExp('(?:\\[|,)' + name + '=([^,\\]]*)').exec(value)?.[1];
      const id=get('id'), name=get('name');
      return id || name ? {id:String(id || ''),name:String(name || ''),state:String(get('state') || '').toLowerCase(),startDate:get('startDate') || '',boardId:String(get('originBoardId') || get('rapidViewId') || '')} : (!value.includes('com.atlassian') && !/^\d+$/.test(value) ? {id:'',name:value,state:'',startDate:'',boardId:''} : null);
    }
    function latestSprint(history, options = state.devSprints) {
      return history.flat().filter(Boolean).map(parseSprint).filter(sprint=>sprint && (sprint.id || sprint.name)).map(sprint=>{
        const known=options.find(item=>String(item.id) === sprint.id);
        return known ? {...known,...sprint,name:sprint.name || known.name,state:sprint.state || known.state,startDate:sprint.startDate || known.startDate,boardId:sprint.boardId || known.boardId || ''} : sprint;
      }).sort((a,b)=>{
        const active=Number(/^(active|future)$/.test(a.state))-Number(/^(active|future)$/.test(b.state));
        if (active) return active;
        const aa=Date.parse(a.startDate || ''), bb=Date.parse(b.startDate || '');
        return Number.isFinite(aa) && Number.isFinite(bb) && aa !== bb ? aa-bb : (Number(a.id)||0)-(Number(b.id)||0);
      }).at(-1) || null;
    }
    function rawHistory(fields) {
      return [fields?.[discoveredFields.sprint || CONFIG.sprintFieldId],fields?.closedSprints,fields?.sprint].flat().filter(Boolean);
    }
    function readPoints(fields, sprint) {
      const board=String(sprint?.boardId || ''), configured=state.pointsByBoard[board] || '';
      const boards=developmentDashboard.boards().map(item=>String(item.boardId));
      const allKnown=boards.length > 0 && boards.every(id=>Boolean(state.pointsByBoard[id]));
      const unique=[...new Set(boards.map(id=>state.pointsByBoard[id]).filter(Boolean))];
      const field=configured || (!board && allKnown && unique.length === 1 ? unique[0] : '');
      if (!field || !Object.hasOwn(fields,field)) return {known:false,value:null};
      const raw=fields[field];
      if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())) return {known:true,value:null};
      const value=typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
      return Number.isFinite(value) ? {known:true,value} : {known:false,value:null};
    }
    function metadata(raw) {
      const fields=raw?.fields || {}, sprintField=discoveredFields.sprint || CONFIG.sprintFieldId;
      const sprintKnown=Boolean(raw?.__matchingSprint || (sprintField && Object.hasOwn(fields,sprintField)) || Object.hasOwn(fields,'sprint') || Object.hasOwn(fields,'closedSprints')); 
      const stream=fields.customfield_24000, sprint=raw.__matchingSprint || latestSprint(rawHistory(fields),[...state.devSprints,...state.fcrmSprints]);
      return {key:cleanKey(raw?.key),summary:String(fields.summary || ''),status:String(fields.status?.name || ''),type:String(fields.issuetype?.name || ''),sprint,sprintKnown,points:readPoints(fields,sprint),stream:typeof stream === 'string' ? stream : String(stream?.value || stream?.name || ''),streamKnown:Object.hasOwn(fields,'customfield_24000'),raw};
    }
    function remember(raw) {
      const key=cleanKey(raw?.key), loaded=state.left.rows?.find(issue=>issue.key === key);
      const hint=loaded?.raw?.__matchingSprint, actual=latestSprint(rawHistory(raw?.fields || {}),state.devSprints);
      if (!raw.__matchingSprint && hint && (String(actual?.id || '') === String(hint.id) || (hint.isBacklog && !/^(active|future)$/.test(actual?.state || '')))) raw={...raw,__matchingSprint:hint};
      const item=metadata(raw), previous=metadataCache.get(item.key);
      if (!item.key) return;
      if (previous) {
        if (!Object.hasOwn(raw.fields || {},'summary')) item.summary=previous.summary;
        if (!Object.hasOwn(raw.fields || {},'status')) item.status=previous.status;
        if (!Object.hasOwn(raw.fields || {},'issuetype')) item.type=previous.type;
        if (!item.streamKnown && previous.streamKnown) {item.stream=previous.stream;item.streamKnown=true;}
      }
      metadataCache.set(item.key,item);
    }
    function decorateIssue(issue) {
      const epic=issue.epic ? metadataCache.get(issue.epic) : null;
      issue.epicTitle=epic?.summary || '';
      const ownPoints=readPoints(issue.raw?.fields || {},issue.sprint);
      issue.points=ownPoints.known ? ownPoints : metadataCache.get(issue.key)?.points || ownPoints;
      issue.stream=epic?.stream || '';
      issue.streamKnown=!issue.epic || Boolean(epic?.streamKnown);
      issue.epics=[...new Set([issue.epic,...issue.themeParents.filter(key=>isEpic(metadataCache.get(key)?.type))].filter(Boolean))];
      issue.links.forEach(link=>{
        const data=metadataCache.get(link.key);
        link.status=data?.status || link.status || '';
        link.sprint=data?.sprint || null;
        link.sprintKnown=Boolean(data?.sprintKnown);
        link.summary=data?.summary || link.summary || '';
        link.points=data?.points || {known:false,value:null};
      });
      return issue;
    }
    function normalize(raw, side) {
      const key = cleanKey(raw?.key), fields = raw?.fields || {};
      if (!(side === 'left' ? devKeyPattern : fcrmKeyPattern).test(key)) return null;
      const rawLinks = fields.issuelinks;
      let linksKnown = Array.isArray(rawLinks);
      const links = [], themeParents=[];
      for (const link of Array.isArray(rawLinks) ? rawLinks : []) {
        const target = link?.inwardIssue || link?.outwardIssue;
        const other = cleanKey(target?.key);
        if (!other) { linksKnown = false; continue; }
        const description = String(link.inwardIssue ? link.type?.inward || '' : link.type?.outward || '').trim();
        if (side === 'right' && fcrmKeyPattern.test(other) && projectTask.test(description)) themeParents.push(other);
        if (!(side === 'left' ? fcrmKeyPattern : devKeyPattern).test(other)) continue;
        if (!description) { linksKnown = false; continue; }
        if (!(side === 'left' ? projectTask : inProject).test(description)) continue;
        links.push({key:other,id:/^\d+$/.test(String(link.id || '')) ? String(link.id) : '',summary:String(target.fields?.summary || ''),status:String(target.fields?.status?.name || '')});
      }
      const rawEpic = fields[discoveredFields.epicLink || CONFIG.epicFieldId] || fields.epic?.key || '';
      const epic = cleanKey(typeof rawEpic === 'string' ? rawEpic : rawEpic?.key || rawEpic?.value || '');
      const names=Array.isArray(fields.components) ? fields.components.map(component=>String(component?.name || '').trim()).filter(Boolean) : [];
      const sprint=raw.__matchingSprint || latestSprint(rawHistory(fields),[...state.devSprints,...state.fcrmSprints]);
      remember(raw);
      return decorateIssue({key,summary:String(fields.summary || key),status:String(fields.status?.name || ''),type:String(fields.issuetype?.name || ''),project:String(fields.project?.key || key.split('-')[0]),components:[...new Set(names)],epic:keyPattern.test(epic) ? epic : '',themeParents,epics:[],sprint,linksKnown,links,raw});
    }
    async function enrichRows(rows, signal, progress) {
      const keys=[...new Set(rows.flatMap(row=>[!row.points?.known && devKeyPattern.test(row.key) ? row.key : '',row.epic,...row.themeParents,...row.links.map(link=>link.key)]).filter(Boolean))];
      const fields=[...new Set(['summary','status','issuetype','project','components','sprint','closedSprints','customfield_24000',discoveredFields.sprint || CONFIG.sprintFieldId,discoveredFields.epicLink || CONFIG.epicFieldId,...Object.values(state.pointsByBoard)].filter(Boolean))].join(',');
      const linkedKeys=new Set(rows.flatMap(row=>row.links.map(link=>link.key)));
      const streamKeys=new Set(rows.filter(row=>devKeyPattern.test(row.key) && row.epic).map(row=>row.epic));
      let cursor=0, failed=false;
      await Promise.all(Array.from({length:Math.min(3,Math.ceil(keys.length/50))},async()=>{
        while(cursor < keys.length) {
          const batch=keys.slice(cursor,cursor+50); cursor+=50;
          try {
            const found=await issuePages('/rest/api/2/search','key in (' + batch.join(',') + ')',signal,null,fields);
            found.forEach(remember);
            if(found.length !== batch.length || found.some(issue=>{const info=metadata(issue);return !issue.fields || (linkedKeys.has(info.key) && (!Object.hasOwn(issue.fields,'status') || !info.sprintKnown)) || (streamKeys.has(info.key) && !info.streamKnown);} )) failed=true;
          } catch(error) {if(signal.aborted) throw error; failed=true;}
          if(progress) progress(Math.min(cursor,keys.length),keys.length);
        }
      }));
      rows.forEach(decorateIssue);
      return !failed;
    }
    async function issuePages(url, jql, signal, progress, fields = currentFields()) {
      const items = [], seen = new Set(); let start = 0;
      while (true) {
        const params = new URLSearchParams({jql,fields,startAt:String(start),maxResults:'100'});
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
    async function loadClosedSprints() {
      const side=state.left, boards=developmentDashboard.boards().filter(board=>side.teams.includes(String(board.boardId)) && !side.closedBoards.has(String(board.boardId)));
      if (!boards.length || side.closedLoading || state.optionsLoading) return;
      closedController?.abort(); const controller=new AbortController(); closedController=controller;
      side.closedLoading=true; side.error=''; paint();
      const results=await Promise.allSettled(boards.map(board=>boardSprints({id:String(board.boardId),name:board.name},controller.signal,'closed')));
      if (controller.signal.aborted) return;
      results.forEach((result,index)=>{
        if (result.status === 'fulfilled') {state.devSprints.push(...result.value);side.closedBoards.add(String(boards[index].boardId));}
        else side.error='Не удалось загрузить прошедшие спринты: ' + (result.reason?.message || 'ошибка Jira');
      });
      state.devSprints=[...new Map(state.devSprints.map(item=>[item.id,item])).values()].sort(sortSprints);
      side.closedLoading=false; paint();
    }
    function invalidateLeftSelection() {
      leftController?.abort(); state.left.rows=null; state.left.loading=false; state.left.error=''; state.selectedLeft=''; state.error=''; state.notice='';
    }
    async function loadDevSelection(side,signal,progress) {
      const chosen=side.sprints.map(id=>state.devSprints.find(item=>item.id === id));
      if (chosen.some(item=>!item || !side.teams.includes(String(item.boardId)))) throw new Error('Выберите доступные спринты команд');
      const components=side.components.filter(id=>/^\d+$/.test(id));
      const jql='project in (OB, OBFRONT) AND issuetype != Epic' + (components.length ? ' AND component in (' + components.join(',') + ')' : '') + ' ORDER BY updated DESC';
      const unique=new Map();
      for (let index=0;index<chosen.length;index++) {
        const sprint=chosen[index], board=encodeURIComponent(sprint.boardId);
        const endpoint=sprint.isBacklog ? '/rest/agile/1.0/board/' + board + '/backlog' : '/rest/agile/1.0/board/' + board + '/sprint/' + encodeURIComponent(sprint.id) + '/issue';
        const issues=await issuePages(endpoint,jql,signal,progress);
        for (const issue of issues) {
          const key=cleanKey(issue.key), existing=unique.get(key);
          const history=[...rawHistory(issue.fields),...(sprint.isBacklog ? [] : [sprint])];
          if (existing) {existing.history.push(...history);if(sprint.isBacklog)existing.backlogs.push(sprint.id);}
          else unique.set(key,{raw:issue,history,backlogs:sprint.isBacklog ? [sprint.id] : []});
        }
      }
      const selected=new Map(chosen.map(sprint=>[String(sprint.id),sprint])), rows=[];
      for (const item of unique.values()) {
        const latest=latestSprint(item.history,state.devSprints);
        const current=latest && /^(active|future)$/.test(latest.state);
        const destination=!current && item.backlogs.length ? item.backlogs[0] : String(latest?.id || '');
        const sprint=selected.get(destination);
        if (sprint) rows.push({...item.raw,__matchingSprint:sprint});
      }
      return rows;
    }
    function selectionReady(side) {
      return side.mode === 'sprint' ? (side === state.left ? side.sprints.length > 0 : /^\d+$/.test(side.sprint)) : keyPattern.test(side.epic);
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
      side.rows = null; side.error = ''; side.metadataWarning=''; side.loading = false; side.progress = ''; state.error = ''; state.notice = '';
      if (which === 'left') state.selectedLeft = ''; else state.selectedRight = '';
      if (!selectionReady(side)) { paint(); return; }
      side.loading = true; paint();
      try {
        await discoverJiraIssueFields();
        if (controller.signal.aborted) return;
        const projectJql = which === 'left' ? 'project in (OB, OBFRONT)' : 'project = FCRM';
        const componentIds = which === 'left' && side.mode === 'sprint' ? side.components.filter(id=>/^\d+$/.test(id)) : [];
        const component = componentIds.length ? ' AND component in (' + componentIds.join(',') + ')' : '';
        const endpoint = side.mode === 'epic' ? '/rest/agile/1.0/epic/' + encodeURIComponent(side.epic) + '/issue' : '/rest/api/2/search';
        const sprint = side.mode === 'sprint' ? ' AND sprint = ' + side.sprint : '';
        const jql = projectJql + ' AND issuetype != Epic' + sprint + component + ' ORDER BY updated DESC';
        const progress = (loaded,total) => { side.progress = 'Загружено ' + loaded + (Number.isFinite(Number(total)) && total != null ? ' из ' + total : ''); paint(); };
        const raw = which === 'left' && side.mode === 'sprint' ? await loadDevSelection(side,controller.signal,progress) : which === 'right' && side.mode === 'epic' ? await fcrmEpicDescendants(side.epic,controller.signal,progress) : await issuePages(endpoint,jql,controller.signal,progress);
        if (controller.signal.aborted) return;
        if (raw.some(issue=>!issue?.fields?.issuetype?.name)) throw new Error('Jira вернула задачи без типа');
        const rows=raw.map(issue => normalize(issue,which)).filter(issue => issue && !isEpic(issue.type));
        side.progress='Загружаем статусы, спринты и оценки связанных задач…'; paint();
        const pointsRevision=JSON.stringify(state.pointsByBoard);
        let complete=await enrichRows(rows,controller.signal);
        if (controller.signal.aborted) return;
        if (pointsRevision !== JSON.stringify(state.pointsByBoard)) complete=await enrichRows(rows,controller.signal);
        if (controller.signal.aborted) return;
        side.rows=rows; side.metadataWarning=complete ? '' : 'Не удалось получить часть сведений о связанных задачах или эпиках.';
        for (const other of [state.left,state.right]) if (other !== side) other.rows?.forEach(decorateIssue);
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
        return (side.linkFilter === 'all' || side.linkFilter === relation) && (!query || [issue.key,issue.summary,issue.status,issue.epic,...issue.links.flatMap(link=>[link.key,link.summary])].join(' ').toLocaleLowerCase().includes(query));
      });
    }
    function replaceRow(which, issue) {
      const side = state[which];
      if (side.rows) side.rows = side.rows.map(current => current.key === issue.key ? issue : current);
    }
    function updateIssue(raw) {
      const key=cleanKey(raw?.key);
      if (!fcrmKeyPattern.test(key) || !raw?.fields) return;
      const current=state.right.rows?.find(item=>item.key === key);
      const prior=current?.raw || metadataCache.get(key)?.raw || {key,fields:{}};
      const merged={...prior,...raw,key,fields:{...(prior.fields || {}),...raw.fields}};
      const updated=normalize(merged,'right');
      if (!updated) return;
      if (current) state.right.rows=state.right.rows.map(item=>item.key === key ? updated : item);
      const fullLinks=Array.isArray(raw.fields.issuelinks) && updated.linksKnown;
      if (state.left.rows) for (const row of state.left.rows) {
        if (fullLinks && row.linksKnown) {
          const replacements=updated.links.filter(link=>link.key === row.key).map(link=>({key,id:link.id,summary:updated.summary,status:updated.status}));
          row.links=[...row.links.filter(link=>link.key !== key),...replacements];
        }
        if (row.links.some(link=>link.key === key)) decorateIssue(row);
      }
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
      decorateIssue(dev); decorateIssue(fcrm);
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
    function menuButton(which,menu,label,disabled=false,extra='') {
      const open=state[which].menu === menu;
      return '<button type="button" class="ozon-ext-toolbar-trigger ozon-link-menu-trigger" data-link-work-action="menu" data-side="' + which + '" data-value="' + menu + '" aria-label="' + escape((menu === 'relation' ? 'Фильтр по связям: ' : menu === 'sprints' ? 'Спринт: ' : '') + label) + '" aria-expanded="' + open + '" aria-haspopup="true"' + (disabled ? ' disabled' : '') + '><span class="ozon-ext-toolbar-label">' + escape(label) + '</span>' + extra + '<span class="ozon-ext-toolbar-chevron" aria-hidden="true"></span></button>';
    }
    function controls(which) {
      const side=state[which], disabled=state.busy || state.optionsLoading, open=name=>side.menu === name;
      const modes='<div class="ozon-link-modes" role="group" aria-label="Способ выбора задач">' + [['sprint','Спринт'],['epic',which === 'left' ? 'Эпик OBPROJECT' : 'Эпик FCRM']].map(([value,label])=>'<button type="button" class="ozon-ext-btn' + (side.mode === value ? '' : ' ozon-ext-btn-surface') + '" data-link-work-action="mode" data-side="' + which + '" data-value="' + value + '" aria-pressed="' + (side.mode === value) + '"' + (state.busy ? ' disabled' : '') + '>' + label + '</button>').join('') + '</div>';
      if (side.mode === 'sprint') {
        if (which === 'right') {
          const selected=state.fcrmSprints.find(item=>item.id === side.sprint);
          const matches=state.fcrmSprints.filter(item=>item.name.toLocaleLowerCase().includes(side.sprintQuery.toLocaleLowerCase().trim()));
          const popup=open('sprints') ? '<div class="ozon-ext-combo-popover ozon-ext-toolbar-popover ozon-link-popover" role="dialog" aria-label="Выбор спринта FCRM"><input type="search" data-link-work-action="sprint-query" data-side="right" aria-label="Поиск спринта" placeholder="Поиск спринта…" value="' + escape(side.sprintQuery) + '"><div class="ozon-link-options" data-link-work-scroll="right-sprint-menu">' + (matches.length ? matches.map(item=>'<button type="button" class="ozon-ext-combo-item' + (item.id === side.sprint ? ' active' : '') + '" data-link-work-action="pick-sprint" data-side="right" data-id="' + escape(item.id) + '"><span>' + escape(item.name) + '</span>' + sprintStateIcon(item.state) + '</button>').join('') : '<p class="ozon-link-menu-empty">Спринты не найдены</p>') + '</div></div>' : '';
          return '<div class="ozon-link-modebar">' + modes + '<div class="ozon-ext-toolbar-combo ozon-link-menu-host">' + menuButton('right','sprints',selected?.name || 'Выберите спринт',disabled,selected ? sprintStateIcon(selected.state) : '') + popup + '</div></div>';
        }
        const boards=developmentDashboard.boards().map(board=>({id:String(board.boardId),name:board.name}));
        const teamNames=boards.filter(board=>side.teams.includes(board.id)).map(board=>board.name);
        const teams=open('teams') ? '<div class="ozon-ext-combo-popover ozon-ext-toolbar-popover ozon-dev-popover ozon-link-popover" role="dialog" aria-label="Выбор команд">' + boards.map(board=>'<label class="ozon-dev-team-option"><input type="checkbox" data-link-work-field="team" data-id="' + escape(board.id) + '"' + (side.teams.includes(board.id) ? ' checked' : '') + '><span class="ozon-dev-team-name">' + escape(board.name) + '</span></label>').join('') + '<button type="button" class="ozon-ext-btn" data-link-work-action="close-menu" data-side="left">Готово</button></div>' : '';
        const filtered=state.devSprints.filter(item=>side.teams.includes(String(item.boardId)) && item.name.toLocaleLowerCase().includes(side.sprintQuery.toLocaleLowerCase().trim()));
        const needClosed=side.teams.some(id=>!side.closedBoards.has(id));
        const sprints=open('sprints') ? '<div class="ozon-ext-combo-popover ozon-dev-popover ozon-dev-sprints ozon-link-popover" role="dialog" aria-label="Выбор спринтов"><div class="ozon-dev-editor-head"><strong>Выбор спринтов</strong><button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="close-menu" data-side="left" aria-label="Закрыть">✕</button></div><input type="search" data-link-work-action="sprint-query" data-side="left" aria-label="Поиск спринта" placeholder="Поиск спринта…" value="' + escape(side.sprintQuery) + '"><div class="ozon-dev-sprint-list ozon-link-options" data-link-work-scroll="left-sprint-menu">' + (filtered.length ? filtered.map(item=>'<label class="ozon-dev-sprint-option"><input type="checkbox" data-link-work-field="sprint" data-id="' + escape(item.id) + '"' + (side.sprints.includes(item.id) ? ' checked' : '') + '><span>' + escape(item.name) + '</span>' + sprintStateIcon(item.state) + '</label>').join('') : '<p class="ozon-link-menu-empty">Спринты не найдены</p>') + '</div><div class="ozon-dev-popover-footer">' + (needClosed ? '<button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="closed-sprints" data-side="left"' + (side.closedLoading ? ' disabled' : '') + '>' + (side.closedLoading ? 'Загружаем…' : 'Показать прошедшие') + '</button>' : '') + '<button type="button" class="ozon-ext-btn" data-link-work-action="close-menu" data-side="left">Готово</button></div></div>' : '';
        const components=state.components.filter(item=>[item.name,item.project].join(' ').toLocaleLowerCase().includes(side.componentQuery.toLocaleLowerCase().trim()));
        const componentPopup=open('components') ? '<div id="ozon-link-component-options" class="ozon-ext-combo-popover ozon-ext-toolbar-popover ozon-link-popover" role="dialog" aria-label="Выбор компонентов"><div class="ozon-link-options" data-link-work-scroll="left-component-menu">' + (components.length ? components.map(item=>'<label class="ozon-dev-sprint-option"><input type="checkbox" data-link-work-field="component" data-id="' + escape(item.id) + '"' + (side.components.includes(item.id) ? ' checked' : '') + '><span>' + escape(item.name) + ' <small>· ' + escape(item.project) + '</small></span></label>').join('') : '<p class="ozon-link-menu-empty">Компоненты не найдены</p>') + '</div><div class="ozon-dev-popover-footer">' + (side.components.length ? '<button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="clear-components" data-side="left">Сбросить</button>' : '') + '<button type="button" class="ozon-ext-btn" data-link-work-action="close-menu" data-side="left">Готово</button></div></div>' : '';
        return '<div class="ozon-link-modebar">' + modes + '<div class="ozon-ext-toolbar-combo ozon-link-menu-host">' + menuButton('left','teams','Команда: ' + (teamNames.join(', ') || 'выберите'),disabled) + teams + '</div><div class="ozon-ext-toolbar-combo ozon-link-menu-host">' + menuButton('left','sprints',side.sprints.length ? 'Спринтов выбрано: ' + side.sprints.length : 'Выберите спринты',disabled || !side.teams.length) + sprints + '</div><div class="ozon-ext-toolbar-combo ozon-link-menu-host ozon-link-component-picker"><svg class="ozon-link-component-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg><input type="search" class="ozon-link-component-input" data-link-work-action="component-query" data-side="left" role="combobox" aria-label="Компоненты: поиск и выбор" aria-haspopup="dialog" aria-expanded="' + open('components') + '" aria-controls="ozon-link-component-options" placeholder="' + (side.components.length ? 'Компонентов: ' + side.components.length : 'Все компоненты') + '" value="' + escape(side.componentQuery) + '"' + (disabled ? ' disabled' : '') + '>' + componentPopup + '</div><button type="button" class="ozon-ext-btn" data-link-work-action="load" data-side="left"' + (disabled || side.loading || !selectionReady(side) ? ' disabled' : '') + '>Загрузить задачи</button></div>';
      }
      const options=side.epicOptions.length ? '<div class="ozon-link-epic-options" role="group" aria-label="Результаты поиска эпиков">' + side.epicOptions.map((item,index)=>'<button type="button" data-link-work-action="pick-epic" data-side="' + which + '" data-index="' + index + '"' + (state.busy ? ' disabled' : '') + '><span class="ozon-mono">' + escape(item.key) + '</span>' + (item.label ? ' ' + epicVisualPlaceholder(item.key) : '') + '<span>' + escape(item.summary) + '</span>' + (item.status ? '<small>' + escape(item.status) + '</small>' : '') + '</button>').join('') + '</div>' : '';
      return '<div class="ozon-link-modebar">' + modes + '<div class="ozon-link-epic-search"><input type="search" data-link-work-action="epic-query" data-side="' + which + '" aria-label="Ключ, название или Epic Метка" value="' + escape(side.epicQuery) + '" placeholder="Ключ, название или Epic Метка"' + (state.busy ? ' disabled' : '') + '><button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="find-epic" data-side="' + which + '"' + (state.busy || side.epicSearching ? ' disabled' : '') + '>' + (side.epicSearching ? 'Ищем…' : 'Найти') + '</button></div></div>' + (side.epic ? '<div class="ozon-link-selected-epic">Выбран: <a href="/browse/' + escape(side.epic) + '" target="_blank" rel="noopener noreferrer">' + escape(side.epic) + '</a> ' + epicVisualPlaceholder(side.epic) + (side.epicTitle ? ' · ' + escape(side.epicTitle) : '') + '</div>' : '') + options;
    }
    function groupingMenu(which) {
      const side=state[which];
      const menu=side.menu === 'grouping' ? '<div class="ozon-ext-combo-popover ozon-ext-toolbar-popover ozon-dev-popover ozon-link-popover" role="dialog" aria-label="Настройка группировки">' + jiraGroupingUi.html('linking-' + which,side.grouping,groupLabels[which],'data-link-group') + '<button type="button" class="ozon-ext-btn" data-link-work-action="close-menu" data-side="' + which + '">Готово</button></div>' : '';
      return '<div class="ozon-ext-toolbar-combo ozon-link-menu-host ozon-link-grouping-host">' + menuButton(which,'grouping','Группировка',state.busy) + menu + '</div>';
    }
    function relationFilter(which) {
      const side=state[which],options=[['all','Все'],['unlinked','Без связи'],['linked','Со связью'],['unknown','Нет данных о связях']];
      const selected=options.find(([value])=>side.linkFilter === value)?.[1] || 'Все';
      const popup=side.menu === 'relation' ? '<div class="ozon-ext-combo-popover ozon-ext-toolbar-popover ozon-link-popover ozon-link-relation-options" role="listbox" aria-label="Фильтр по связям">' + options.map(([value,label])=>'<button type="button" role="option" aria-selected="' + (side.linkFilter === value) + '" class="ozon-ext-combo-item' + (side.linkFilter === value ? ' active' : '') + '" data-link-work-action="relation" data-side="' + which + '" data-value="' + value + '"><span>' + label + '</span>' + (value === 'unknown' ? '<small>Jira не вернула полные сведения о связях</small>' : '') + '</button>').join('') + '</div>' : '';
      return '<div class="ozon-ext-toolbar-combo ozon-link-menu-host">' + menuButton(which,'relation',selected,state.busy) + popup + '</div>';
    }
    function amount(value) {return Number(value).toLocaleString('ru-RU',{maximumFractionDigits:2});}
    function pointsSummary(rows,which) {
      const entries=new Map(); let unknownLinks=0;
      for (const row of rows) {
        if (which === 'left') entries.set(row.key,{project:row.project,points:row.points || {known:false,value:null}});
        else {
          if (!row.linksKnown) unknownLinks++;
          for (const link of row.links) if (devKeyPattern.test(link.key)) entries.set(link.key,{project:link.key.split('-')[0],points:link.points || {known:false,value:null}});
        }
      }
      const aggregate=project=>{
        const values=[...entries.values()].filter(item=>!project || item.project === project);
        const assessed=values.filter(item=>item.points.known && item.points.value !== null);
        const missing=values.filter(item=>item.points.known && item.points.value === null).length;
        const unknown=values.filter(item=>!item.points.known).length;
        const sum=assessed.reduce((total,item)=>total + item.points.value,0);
        const text=assessed.length ? amount(sum) + ' SP' + (missing || unknown || unknownLinks ? ' + ?' : '') : '—';
        return {text,detail:[missing ? missing + ' без оценки' : '',unknown ? unknown + ' с недоступной оценкой' : '',unknownLinks ? unknownLinks + ' задач без данных о связях' : ''].filter(Boolean).join(', ')};
      };
      if(which === 'left') {const result=aggregate('');return '<span class="ozon-link-points" title="' + escape(result.detail || 'Сумма оценок задач') + '">Σ ' + escape(result.text) + '</span>';}
      return '<span class="ozon-link-points">' + ['OB','OBFRONT'].map(project=>{const result=aggregate(project); return '<span title="' + escape(result.detail || 'Сумма оценок уникальных связанных задач ' + project) + '">' + project + ': ' + escape(result.text) + '</span>';}).join(' · ') + '</span>';
    }
    function rowPoints(issue,which) {
      if (which === 'right') return pointsSummary([issue],which);
      const item=issue.points || {known:false,value:null};
      return '<span class="ozon-link-points" title="' + (item.known ? (item.value === null ? 'Оценка не указана' : 'Оценка задачи') : 'Оценка недоступна') + '">SP: ' + (item.known && item.value !== null ? escape(amount(item.value)) : '—') + '</span>';
    }
    function groupValues(issue,dimension) {
      if (dimension === 'stream') return [!issue.streamKnown ? 'Стрим недоступен' : issue.stream || 'Без стрима'];
      if (dimension === 'project') return [issue.project || 'Без проекта'];
      if (dimension === 'sprint') return [issue.sprint?.name || 'Не в спринте'];
      if (dimension === 'component') return issue.components.length ? issue.components : ['Без компонента'];
      if (dimension === 'epic') return issue.epics.length ? issue.epics : ['Без эпика'];
      return ['Не указано'];
    }
    function groupTitle(dimension,value) {
      if (dimension === 'stream') return ({'Стрим 1':'Продукты','Стрим 2':'Внепроектное','Стрим 3':'Проектное','Стрим 4':'Технострим','Стрим 5':'Роузи'}[value] || value);
      if (dimension === 'epic' && keyPattern.test(value)) {const name=metadataCache.get(value)?.summary; return value + (name ? ' · ' + name : '');}
      return value;
    }
    function allGroupPaths(rows,which) {
      const side=state[which], paths=[];
      function visit(items,index,path) {
        if (index >= side.grouping.length) return;
        const dimension=side.grouping[index], buckets=new Map();
        for (const issue of items) for (const key of groupValues(issue,dimension)) {if (!buckets.has(key)) buckets.set(key,[]);buckets.get(key).push(issue);}
        for (const [key,children] of buckets) {const next=[...path,[dimension,key]];paths.push(JSON.stringify(next));visit(children,index+1,next);}
      }
      visit(rows,0,[]);
      return paths;
    }
    function groupToggleButton(which,rows) {
      const side=state[which],first=side.grouping[0];
      const top=first ? [...new Set(rows.flatMap(issue=>groupValues(issue,first)))].map(key=>JSON.stringify([[first,key]])) : [];
      const closed=Boolean(top.length && top.every(path=>side.collapsed.has(path)));
      const label=closed ? 'Развернуть всё' : 'Свернуть всё';
      const path=closed ? 'M6 6l6 6 6-6M6 12l6 6 6-6' : 'M6 18l6-6 6 6M6 12l6-6 6 6';
      return '<button type="button" class="ozon-ext-btn ozon-ext-btn-surface ozon-link-toggle-groups" data-link-work-action="toggle-groups" data-side="' + which + '" aria-label="' + label + '" title="' + label + '"' + (!top.length || state.busy ? ' disabled' : '') + '><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg><span>' + label + '</span></button>';
    }
    function groupedRows(rows,which,otherKeys,related) {
      const side=state[which];
      function level(items,index,path) {
        if(index >= side.grouping.length) return items.map(issue=>rowHtml(issue,which,otherKeys,related.has(issue.key),path)).join('');
        const dimension=side.grouping[index], buckets=new Map();
        for(const issue of items) for(const key of groupValues(issue,dimension)) {if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(issue);}
        return [...buckets.entries()].sort(([a],[b])=>a.localeCompare(b,'ru',{numeric:true})).map(([key,children])=>{
          const groupPath=JSON.stringify([...path,[dimension,key]]), expanded=!side.collapsed.has(groupPath), title=groupTitle(dimension,key);
          const toggle=jiraGroupingUi.treeToggle(expanded,title,{'data-link-work-action':'toggle-group','data-side':which,'data-path':groupPath});
          const label=groupLabels[which][dimension] + ': ' + title;
          const unique=[...new Map(children.map(item=>[item.key,item])).values()];
          return '<tr class="ozon-link-group" data-link-work-group data-side="' + which + '" data-path="' + escape(groupPath) + '"><td colspan="2"><div class="ozon-link-group-line" style="padding-left:' + (index * 14) + 'px">' + toggle + '<strong title="' + escape(label) + '">' + escape(label) + '</strong><span class="ozon-link-group-count">' + unique.length + ' задач</span>' + pointsSummary(unique,which) + '</div></td></tr>' + (expanded ? level(children,index+1,[...path,[dimension,key]]) : '');
        }).join('');
      }
      return level(rows,0,[]);
    }
    function matchingRelatedLink(side,issue) {
      const query=side.query.trim().toLocaleLowerCase();
      return query ? issue.links.find(link=>[link.key,link.summary].join(' ').toLocaleLowerCase().includes(query)) : null;
    }
    function relationsExpanded(side,issue) {
      return side.expandedLinks.has(issue.key) || Boolean(matchingRelatedLink(side,issue) && !side.collapsedSearchLinks.has(issue.key));
    }
    function relationCount(count) {
      const end=count%10, last=count%100;
      return count + ' ' + (end === 1 && last !== 11 ? 'связь' : end >= 2 && end <= 4 && (last < 12 || last > 14) ? 'связи' : 'связей');
    }
    function detailsButton(key,which) {
      return fcrmKeyPattern.test(key) ? '<button type="button" class="ozon-ext-inner-ctrl ozon-ext-open-sb-btn ozon-link-details" data-link-work-action="details" data-details-trigger data-side="' + which + '" data-key="' + escape(key) + '" aria-expanded="false" title="Открыть детали ' + escape(key) + '">Детали</button>' : '';
    }
    function rowHtml(issue,which,otherKeys,highlighted,path) {
      const source=JSON.stringify([which,...path,issue.key]);
      const side=state[which], selected=(which === 'left' ? state.selectedLeft : state.selectedRight) === issue.key;
      const expanded=relationsExpanded(side,issue), match=matchingRelatedLink(side,issue);
      const preview=(match ? [match] : issue.links.slice(0,2)).map(link=>link.key).join(', ');
      const unknown=!issue.linksKnown ? '<span class="ozon-link-unknown" title="Jira не вернула полные сведения о связях">Нет данных о связях</span>' : '';
      const relation=issue.links.length ? '<div class="ozon-link-relation-head"><button type="button" class="ozon-link-relation-toggle" data-link-work-action="toggle-links" data-side="' + which + '" data-key="' + escape(issue.key) + '" aria-expanded="' + expanded + '" aria-label="' + (expanded ? 'Свернуть' : 'Развернуть') + ' связи ' + escape(issue.key) + '"><span aria-hidden="true">' + (expanded ? '▾' : '▸') + '</span> ' + relationCount(issue.links.length) + '</button><span class="ozon-link-relation-preview" title="' + escape(preview) + '">' + escape(preview) + '</span>' + (issue.links.length === 1 ? detailsButton(issue.links[0].key,which) : '') + '</div>' + unknown : unknown || '<span class="ozon-link-empty">Нет связи</span>';
      const children=expanded ? issue.links.map(link=>{
        const outside=otherKeys && !otherKeys.has(link.key);
        const dev=which === 'left' ? issue.key : link.key, fcrm=which === 'right' ? issue.key : link.key;
        const sprint=link.sprintKnown ? (link.sprint?.name ? (link.sprint.state === 'closed' ? 'Последний: ' : '') + link.sprint.name : 'Не в спринте') : 'Спринт недоступен';
        const status=link.status ? getStatusBadgeHtml(link.status) : '<span class="ozon-link-related-muted">Нет статуса</span>';
        const points=which === 'right' ? '<span class="ozon-link-related-points" title="' + (!link.points?.known ? 'Оценка недоступна' : link.points.value === null ? 'Оценка не указана' : 'Оценка задачи') + '">SP: ' + (link.points?.known && link.points.value !== null ? escape(amount(link.points.value)) : '—') + '</span>' : '';
        return '<tr class="ozon-link-relation-child" data-details-row="' + escape(JSON.stringify([which,...path,issue.key,link.key])) + '"><td colspan="2"><div class="ozon-link-related"><span class="ozon-link-child-indent" aria-hidden="true">↳</span><a href="/browse/' + escape(link.key) + '" target="_blank" rel="noopener noreferrer">' + escape(link.key) + '</a>' + detailsButton(link.key,which) + '<span class="ozon-link-related-summary" title="' + escape(link.summary || link.key) + '">' + escape(link.summary || '') + '</span><span class="ozon-link-related-status" title="' + escape(link.status || 'Статус недоступен') + '">' + status + '</span><span class="ozon-link-related-sprint" title="' + escape(sprint) + '">' + (link.sprint?.state ? sprintStateIcon(link.sprint.state) : '') + '<span>' + escape(sprint) + '</span></span>' + points + (outside ? '<span class="ozon-link-outside-icon" role="img" title="За пределами загруженной второй таблицы" aria-label="Вне выборки">↗</span>' : '') + (link.id ? '<button type="button" class="ozon-link-remove" data-link-work-action="unlink" data-dev="' + escape(dev) + '" data-fcrm="' + escape(fcrm) + '" data-id="' + escape(link.id) + '" aria-label="Удалить связь ' + escape(dev) + ' и ' + escape(fcrm) + '" title="Удалить связь"' + (state.busy ? ' disabled' : '') + '>×</button>' : '') + '</div></td></tr>';
      }).join('') : '';
      const epic=issue.epic ? '<span class="ozon-link-parent">Epic: <a href="/browse/' + escape(issue.epic) + '" target="_blank" rel="noopener noreferrer">' + escape(issue.epic) + '</a> ' + epicVisualPlaceholder(issue.epic) + '</span>' : '';
      return '<tr class="ozon-link-row' + (issue.linksKnown && !issue.links.length ? ' is-unlinked' : '') + (selected ? ' is-selected' : '') + (highlighted ? ' is-related' : '') + '" data-link-work-row data-details-row="' + escape(source) + '" data-side="' + which + '" data-key="' + escape(issue.key) + '" tabindex="0" aria-selected="' + selected + '" draggable="' + !state.busy + '"><td><div class="ozon-link-task"><span class="ozon-link-grip" aria-hidden="true" title="Перетащите на задачу в другой таблице">⠿</span><div class="ozon-link-task-body"><div class="ozon-link-keyline"><a class="ozon-mono" href="/browse/' + escape(issue.key) + '" target="_blank" rel="noopener noreferrer">' + escape(issue.key) + '</a>' + detailsButton(issue.key,which) + (issue.status ? getStatusBadgeHtml(issue.status) : '') + epic + rowPoints(issue,which) + '</div><div class="ozon-link-summary" title="' + escape(issue.summary) + '">' + escape(issue.summary) + '</div></div><button type="button" class="ozon-link-choose" data-link-work-action="choose" data-side="' + which + '" data-key="' + escape(issue.key) + '" aria-label="Выбрать ' + escape(issue.key) + '" aria-pressed="' + selected + '"' + (state.busy ? ' disabled' : '') + '>' + (selected ? 'Выбрана' : 'Выбрать') + '</button></div></td><td>' + relation + '</td></tr>' + children;
    }
    function panel(which) {
      const side=state[which], other=state[which === 'left' ? 'right' : 'left'];
      const selectedOther=which === 'left' ? state.selectedRight : state.selectedLeft;
      const otherIssue=other.rows?.find(item=>item.key === selectedOther);
      const related=new Set((otherIssue?.links || []).map(link=>link.key));
      const otherKeys=other.rows ? new Set(other.rows.map(item=>item.key)) : null;
      const rows=visibleRows(side), disabled=state.busy ? ' disabled' : '';
      const total=side.rows?.length || 0, unlinked=side.rows?.filter(issue=>issue.linksKnown && !issue.links.length).length || 0, unknown=side.rows?.filter(issue=>!issue.linksKnown).length || 0;
      const stats=side.rows ? 'Всего: ' + total + ' · без связи: ' + unlinked + (unknown ? ' · нет данных: ' + unknown : '') : 'Задачи ещё не загружены';
      const filter='<div class="ozon-link-list-tools"><input type="search" data-link-work-action="query" data-side="' + which + '" aria-label="Поиск по загруженным задачам" placeholder="Поиск по ключу, названию или связи" value="' + escape(side.query) + '"' + disabled + '>' + relationFilter(which) + groupingMenu(which) + groupToggleButton(which,rows) + '<button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="refresh" data-side="' + which + '" title="Обновить задачи из Jira"' + (state.busy || side.loading || !selectionReady(side) ? ' disabled' : '') + '>Обновить</button></div>';
      let body;
      if(side.loading) body='<div class="ozon-link-placeholder" role="status">Загружаем задачи из Jira…' + (side.progress ? ' ' + escape(side.progress) : '') + '</div>';
      else if(!side.rows) body='<div class="ozon-link-placeholder">' + (side.mode === 'sprint' ? (which === 'left' ? 'Выберите команды, спринты и нажмите «Загрузить задачи».' : 'Выберите спринт.') : 'Найдите и выберите эпик.') + '</div>';
      else if(!rows.length) body='<div class="ozon-link-placeholder">' + (total ? 'Нет задач по текущему фильтру.' : 'В выбранном наборе задач нет.') + '</div>';
      else body='<div class="ozon-link-scroll" data-link-work-scroll="' + which + '"><table class="ozon-link-table"><thead><tr><th>Задача</th><th>Связи</th></tr></thead><tbody>' + groupedRows(rows,which,otherKeys,related) + '</tbody></table></div>';
      return '<section class="ozon-link-panel ozon-link-panel-' + which + '" aria-label="' + (which === 'left' ? 'Задачи разработки' : 'Задачи FCRM') + '"><header><div><h2>' + (which === 'left' ? 'Разработка · OB / OBFRONT' : 'Продукт · FCRM') + '</h2><p>' + escape(stats) + '</p></div>' + (side.rows ? pointsSummary(side.rows,which) : '') + '</header>' + controls(which) + (side.error ? '<p class="ozon-link-error" role="alert">' + escape(side.error) + '</p>' : '') + (side.metadataWarning ? '<p class="ozon-link-warning" role="status">' + escape(side.metadataWarning) + '</p>' : '') + filter + body + '</section>';
    }
    function html() {
      const left=state.left.rows?.find(item=>item.key === state.selectedLeft), right=state.right.rows?.find(item=>item.key === state.selectedRight);
      const pairExists=Boolean(left?.links.some(link=>link.key === right?.key));
      const canLink=Boolean(left && right && left.linksKnown && right.linksKnown && !pairExists && !state.busy);
      const chosen=left && right ? escape(left.key) + ' ↔ ' + escape(right.key) : 'Выберите по задаче с каждой стороны';
      const warnings=state.optionsWarnings.length ? '<div class="ozon-link-warning" role="status">' + escape(state.optionsWarnings.join(' · ')) + ' <button type="button" class="ozon-ext-btn ozon-ext-btn-surface" data-link-work-action="retry-options"' + (state.busy ? ' disabled' : '') + '>Повторить</button></div>' : '';
      const help='<details class="ozon-link-help"' + (state.helpOpen ? ' open' : '') + '><summary>Как пользоваться</summary><ol><li>Слева выберите команды, спринты и при необходимости компоненты; справа — спринт FCRM. Вместо спринта можно найти эпик.</li><li>Оранжевым выделены задачи без связи. Фильтр «Без связи» оставит только их; «Нет данных о связях» означает, что Jira не вернула полные сведения; обновите список или проверьте доступ.</li><li>Перетащите задачу на другую таблицу или выберите по одной и нажмите «Связать выбранные». Новая связь добавится к существующим; крестик удаляет конкретную связь.</li><li>Зелёная полоса отмечает задачи, связанные с выбранной; значок ↗ рядом со связью означает, что задачи нет в загруженной второй таблице. Чтобы посмотреть связанные задачи, раскройте счётчик связей в строке.</li><li>Группировки можно включать и менять местами. Справа оценки считаются отдельно по проектам и без повторного подсчёта одной связанной задачи в группе; «+ ?» означает неполную сумму.</li></ol></details>';
      return '<section class="ozon-link-dashboard"><div class="ozon-link-heading"><div><h1>Связи задач</h1><p>1. Выберите задачи с двух сторон · 2. Найдите задачи без связи · 3. Перетащите или выберите пару</p>' + help + '</div><div class="ozon-link-selected-pair"><span>' + chosen + '</span><button type="button" class="ozon-ext-btn" data-link-work-action="link"' + (canLink ? '' : ' disabled') + '>' + (pairExists ? 'Уже связаны' : 'Связать выбранные') + '</button></div></div>' + (state.optionsLoading ? '<p role="status" class="ozon-link-info">Загружаем спринты и компоненты…</p>' : '') + warnings + (state.error ? '<div class="ozon-link-error" role="alert">' + escape(state.error) + '</div>' : state.notice ? '<div class="ozon-link-notice" role="status">' + escape(state.notice) + '</div>' : '') + '<div class="ozon-link-workspace">' + panel('left') + panel('right') + '</div></section>';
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
      const closeMenus = () => {if (state.left.menu === 'components') state.left.componentQuery=''; state.left.menu=state.right.menu='';};
      container.querySelector('.ozon-link-help')?.addEventListener('toggle',event=>{state.helpOpen=event.target.open;});
      jiraGroupingUi.bind(container,(order,listId)=>{
        const which=listId === 'linking-left' ? 'left' : listId === 'linking-right' ? 'right' : '';
        if (!which || state.busy || !order.every(key=>Object.hasOwn(groupLabels[which],key))) return;
        state[which].grouping=order; state[which].collapsed.clear(); saveGrouping(which); paint();
      });
      container.addEventListener('change',event => {
        if (state.busy) return;
        const group=event.target.closest('[data-link-group]');
        if (group) {
          const list=group.closest('[data-jira-grouping]')?.dataset.jiraGrouping;
          const which=list === 'linking-left' ? 'left' : list === 'linking-right' ? 'right' : '', key=group.getAttribute('data-link-group');
          if (!which || !Object.hasOwn(groupLabels[which],key)) return;
          const side=state[which]; side.grouping=group.checked ? [...new Set([...side.grouping,key])] : side.grouping.filter(item=>item!==key);
          side.collapsed.clear(); saveGrouping(which); paint(); return;
        }
        const field=event.target.closest('[data-link-work-field]');
        if (!field) return;
        const side=state.left,id=String(field.dataset.id || ''),kind=field.dataset.linkWorkField;
        if (kind === 'team') {
          if (!developmentDashboard.boards().some(board=>String(board.boardId)===id)) return;
          side.teams=field.checked ? [...new Set([...side.teams,id])] : side.teams.filter(value=>value!==id);
          side.sprints=[]; invalidateLeftSelection();
        } else if (kind === 'sprint') {
          if (!state.devSprints.some(item=>item.id===id && side.teams.includes(String(item.boardId)))) return;
          side.sprints=field.checked ? [...new Set([...side.sprints,id])] : side.sprints.filter(value=>value!==id);
          invalidateLeftSelection();
        } else if (kind === 'component') {
          if (!state.components.some(item=>item.id===id)) return;
          side.components=field.checked ? [...new Set([...side.components,id])] : side.components.filter(value=>value!==id);
          invalidateLeftSelection();
        }
        paint();
      });
      container.addEventListener('input',event => {
        const element = event.target.closest('[data-link-work-action]'), which = element?.dataset.side;
        if (!element || !validSide(which) || state.busy) return;
        if (element.dataset.linkWorkAction === 'query') {state[which].query = element.value; state[which].collapsedSearchLinks.clear(); clearHiddenSelection(which); paint();}
        else if (element.dataset.linkWorkAction === 'epic-query') {const side=state[which]; side.epicQuery=element.value; side.epicOptions=[]; side.epicSearching=false; side.error=''; (which === 'left' ? leftSearchController : rightSearchController)?.abort(); paint();}
        else if (element.dataset.linkWorkAction === 'sprint-query') {state[which].sprintQuery=element.value; paint();}
        else if (element.dataset.linkWorkAction === 'component-query') {closeMenus(); state[which].menu='components'; state[which].componentQuery=element.value; paint();}
      });
      container.addEventListener('keydown',event => {
        const target = event.target;
        if (event.key === 'Escape' && (state.left.menu || state.right.menu)) {event.preventDefault(); closeMenus(); paint(); return;}
        if (target.matches('[data-link-work-action="component-query"]') && (event.key === 'ArrowDown' || event.key === 'Enter') && state.left.menu !== 'components' && !state.busy && !state.optionsLoading) {event.preventDefault(); closeMenus(); state.left.menu='components'; paint(); return;}
        if (target.matches('[data-link-work-action="epic-query"]') && event.key === 'Enter') {event.preventDefault(); void findEpics(target.dataset.side); return;}
        const row = target.closest('[data-link-work-row]');
        if (row && target === row && (event.key === 'Enter' || event.key === ' ')) {event.preventDefault(); select(row.dataset.side,row.dataset.key);}
      });
      container.addEventListener('click',event => {
        const button = event.target.closest('[data-link-work-action]');
        const wasOpen=Boolean(state.left.menu || state.right.menu);
        const closeOnOutside=wasOpen && !event.target.closest('.ozon-link-menu-host');
        if (closeOnOutside) closeMenus();
        if (button?.tagName === 'INPUT' && button.dataset.linkWorkAction === 'component-query' && !state.busy && !state.optionsLoading) {if (state.left.menu !== 'components') {closeMenus(); state.left.menu='components'; paint();} return;}
        if (button && button.tagName === 'BUTTON') {
          const action=button.dataset.linkWorkAction, which=button.dataset.side, side=state[which];
          if (state.busy) return;
          if (action === 'retry-options') {void loadOptions(true); return;}
          if (action === 'link') {void link(state.selectedLeft,state.selectedRight); return;}
          if (action === 'unlink') {void unlink(button.dataset.dev,button.dataset.fcrm,button.dataset.id); return;}
          if (!validSide(which)) return;
          if (action === 'menu') {const next=side.menu === button.dataset.value ? '' : button.dataset.value; closeMenus(); side.menu=next; paint(); if(next === 'sprints') document.querySelector?.('[data-link-work-action="sprint-query"][data-side="' + which + '"]')?.focus({preventScroll:true}); return;}
          if (action === 'close-menu') {closeMenus(); paint(); return;}
          if (action === 'relation') {if (/^(all|unlinked|linked|unknown)$/.test(button.dataset.value)) {side.linkFilter=button.dataset.value;side.menu='';clearHiddenSelection(which);paint();} return;}
          if (action === 'toggle-group') {const path=button.dataset.path || ''; if(side.collapsed.has(path)) side.collapsed.delete(path); else side.collapsed.add(path); paint(); return;}
          if (action === 'toggle-groups') {
            const rows=visibleRows(side),first=side.grouping[0],top=first ? [...new Set(rows.flatMap(issue=>groupValues(issue,first)))].map(key=>JSON.stringify([[first,key]])) : [];
            const closed=Boolean(top.length && top.every(path=>side.collapsed.has(path)));
            side.collapsed=closed ? new Set() : new Set(allGroupPaths(side.rows || [],which)); paint(); return;
          }
          if (action === 'details') {
            const key=button.dataset.key || '', issue=side.rows?.find(item=>item.key === key) || side.rows?.flatMap(item=>item.links).find(link=>link.key === key);
            if (issue && fcrmKeyPattern.test(key)) void openSharedFcrmDetails(issue,button);
            return;
          }
          if (action === 'toggle-links') {const key=button.dataset.key || '', issue=side.rows?.find(item=>item.key === key); if (!issue) return; if (relationsExpanded(side,issue)) {side.expandedLinks.delete(key); if (matchingRelatedLink(side,issue)) side.collapsedSearchLinks.add(key);} else {side.expandedLinks.add(key); side.collapsedSearchLinks.delete(key);} paint(); return;}
          if (action === 'pick-sprint' && which === 'right') {if (!state.fcrmSprints.some(item=>item.id===button.dataset.id)) return;side.sprint=button.dataset.id;side.menu='';void loadSide(which);return;}
          if (action === 'closed-sprints' && which === 'left') {void loadClosedSprints();return;}
          if (action === 'clear-components' && which === 'left') {side.components=[];invalidateLeftSelection();paint();return;}
          if (action === 'load' && which === 'left') {closeMenus();void loadSide(which);return;}
          if (action === 'choose') {select(which,button.dataset.key); return;}
          if (action === 'mode' && /^(sprint|epic)$/.test(button.dataset.value)) {side.mode=button.dataset.value; closeMenus(); side.epicOptions=[]; side.error=''; void loadSide(which); return;}
          if (action === 'find-epic') {void findEpics(which); return;}
          if (action === 'pick-epic') {
            const item=side.epicOptions[Number(button.dataset.index)];
            if (!item) return;
            side.epic=item.key; side.epicTitle=item.summary; side.epicQuery=item.key; side.epicOptions=[]; side.error='';
            void loadSide(which); return;
          }
          if (action === 'refresh') {void loadSide(which); return;}
        }
        if (event.target.closest('a,button,input,select,summary')) {if (closeOnOutside) paint(); return;}
        const group=event.target.closest('[data-link-work-group]');
        if (group && validSide(group.dataset.side)) {const side=state[group.dataset.side],path=group.dataset.path || ''; if(side.collapsed.has(path)) side.collapsed.delete(path); else side.collapsed.add(path); paint(); return;}
        const row=event.target.closest('[data-link-work-row]');
        if (row && validSide(row.dataset.side)) select(row.dataset.side,row.dataset.key); else if(wasOpen) paint();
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
      for (const controller of [optionsController,leftController,rightController,leftSearchController,rightSearchController,closedController]) controller?.abort();
      state.optionsLoading=false;
      for (const side of [state.left,state.right]) {if (side.loading) side.interrupted=true; side.loading=false; side.epicSearching=false; side.closedLoading=false; side.menu=''; side.componentQuery='';}
    }
    return {html,bind,open,close,getState:()=>state,loadSide,loadOptions,findEpics,normalize,readPair,link,unlink,updateIssue};
  })();
