from pathlib import Path
import hashlib,json,zipfile
root=Path(__file__).resolve().parents[1]
src=root/'src/fcrm'
base=root/'releases/FCRM-Chrome-3.5.290.zip'
assert hashlib.sha256(base.read_bytes()).hexdigest()=='10fc99af141da45e1b045e1419e19f02f9c362502b1d128d19519df5df3ac26d'
with zipfile.ZipFile(base) as z:
    files={name:z.read(name) for name in z.namelist()}
js=files['content.js'].decode()
def patch(old,new):
    global js
    assert js.count(old)==1,old
    js=js.replace(old,new)
patch("const tabs = [['product','Продуктовый бэклог']", "const tabs = [['fcrm','FCRM'],['product','Продуктовый бэклог']")
patch("const view = button.getAttribute('data-dashboard-view');","""const view = button.getAttribute('data-dashboard-view');
      if(view==='fcrm'){
        chrome.runtime.sendMessage({type:'fcrm:open-dashboard'});
        return;
      }""")
files['background.js']+=b"""
chrome.runtime.onMessage.addListener((message,sender)=>{
  if(message?.type==='fcrm:open-dashboard' && sender.id===chrome.runtime.id && sender.url?.startsWith('https://jit.o3.ru/secure/RapidBoard.jspa')){
    chrome.tabs.create({url:chrome.runtime.getURL('popup.html#fcrm')});
  }
});
"""
files['popup.html']=files['popup.html'].replace(b'<div class="desc">',b'<a class="btn" target="_blank" rel="noopener" href="popup.html#fcrm">FCRM</a><div class="desc">')
# Accept only this extension's own top-level dashboard in addition to the Jira board.
bg=files['background.js'].decode()
def bgpatch(old,new):
    global bg
    assert bg.count(old)==1,old
    bg=bg.replace(old,new)
bgpatch('function isBoardSender(sender) {',"""function dashboardSender(sender){
  return sender.id===chrome.runtime.id && sender.frameId===0 && Number.isInteger(sender.tab?.id)
    && [chrome.runtime.getURL('popup.html#fcrm'),chrome.runtime.getURL('popup.html')].includes(sender.url);
}
function isBoardSender(sender) {
  if(dashboardSender(sender))return true;""")
bgpatch('createThreadReferenceRouter(api, jiraTabId, validate) {','createThreadReferenceRouter(api, jiraTabId, validate, dashboard=false) {')
assert bg.count('createThreadReferenceRouter(chrome, sender.tab.id, validateThreadReference)')==3
bg=bg.replace('createThreadReferenceRouter(chrome, sender.tab.id, validateThreadReference)','createThreadReferenceRouter(chrome, sender.tab.id, validateThreadReference, dashboardSender(sender))')
bgpatch('return (await send(jiraTabId)) ??',"""if(dashboard){
              try{
                const res=await fetch(url.href,{credentials:'include',redirect:'error',cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});
                if(!res.ok)return {reason:'Jira · HTTP '+res.status};
                return {data:await res.json()};
              }catch{return {reason:'Не удалось получить данные Jira'}}
            }
            return (await send(jiraTabId)) ??""")
bg=bg[:bg.index('            if (input.urls !== undefined &&')]+bg[bg.index('            for (const key of keys)\n                threadSourceKeys.add(key);'):]
bgpatch('else if (!input || !Array.isArray(input.urls) || !input.urls.length || input.urls.length > 10',"""if(threadSourceKeys.size && input.urls===undefined)input.urls=[];
        if (!input || !Array.isArray(input.urls) || (!threadSourceKeys.size&&!input.urls.length) || input.urls.length > 10""")
bgpatch("const urls = threadSourceKeys.size ? [] : [...new Set(input.urls.map", "const urls = [...new Set(input.urls.map")
bgpatch('sourceIssues.length ? [] : await readThreadSources(urls);','urls.length ? await readThreadSources(urls) : [];')
bgpatch('const sourceText = sourceIssues.length ? sourceIssues.map', 'const sourceText = [sourceIssues.map')
bgpatch(r""".join('\n\n') :
            sources.flatMap(source => source.posts.map(post => post.message)).join('\n');""",r""".join('\n\n'),
            sources.flatMap(source => source.posts.map(post => post.message)).join('\n')].filter(Boolean).join('\n\n');""")
bgpatch("const subjectTitles = sourceIssues.length ? sourceIssues.map(source => source.title) :\n                [previous?.summary,", "const subjectTitles = [...sourceIssues.map(source=>source.title),previous?.summary,")
bgpatch('из тредов chatZone (sources) или выбранных командных задач Jira', 'из тредов chatZone (sources) и/или выбранных командных задач Jira')
bgpatch('const res=await fetch(url.href,','const res=await jiraFetch(url.href,')
transport=(src/'jira-transport.js').read_text()
bg+='\n'+transport
files['issue-enhance.js']+=b'\n;'+(src/'jira-session.js').read_bytes()
bgpatch("const managedCompletion = mode === 'thread'","const managedCompletion = mode === 'thread_summary' || mode === 'thread'")
bgpatch("&& !verifiesDraft && !isTicketSearch)","&& !verifiesDraft && !isTicketSearch && mode !== 'thread_summary')")
bgpatch("    if (promptPreview)\n        return JSON.stringify({ system: systemPrompt", """    if(mode==='thread_summary'){
        const prompt=summaryPrompt(JSON.parse(approvedDescription).posts);
        systemPrompt=prompt.system;userPrompt=prompt.user;
    }
    if (promptPreview)
        return JSON.stringify({ system: systemPrompt""")
bgpatch("        const answer = String(text || '').trim();\n        if (mode === 'thread')","""        const answer = String(text || '').trim();
        if(mode==='thread_summary')return answer;
        if (mode === 'thread')""")
bgpatch("  if (message?.type === 'o3ds:thread-status') {","""  if(message?.type==='fcrm:summarize'){
    if(!dashboardSender(sender)||!requestId)return;
    const stage=value=>threadPhases.set(tabRequest,value);
    chrome.storage.local.get(TOKEN_KEY).then(s=>summarizeThread(message.url,message.issueKey,s[TOKEN_KEY]||null,stage))
      .then(result=>sendResponse({ok:true,...result}),e=>sendResponse({ok:false,error:e.message||'Не удалось подготовить резюме.'}))
      .finally(()=>threadPhases.delete(tabRequest));
    return true;
  }
  if(message?.mode==='thread_summary')return;
  if (message?.type === 'o3ds:thread-status') {""")
bgpatch("      {title:'Обсуждения chatZone', variants:[","""      {title:'Веб-ссылки', variants:[
        {label:'При раскрытии раздела',text:'Для каждого треда chatZone готовится резюме из 3–4 предложений и список основных участников.',prompts:[['thread-summary','Резюме треда chatZone']]}
      ]},
      {title:'Обсуждения chatZone', variants:[""")
bgpatch("        {label:'Из chatZone',", """        {label:'Из Jira и chatZone', text:'Учитываются оба набора источников и проверяются точные совпадения.', prompts:[['thread-mixed','Общий черновик']]},
        {label:'Из chatZone',""")
bgpatch("    {scenario:'Создание FCRM', id:'thread-chat',","""    {scenario:'Карточка FCRM',id:'thread-summary',title:'Резюме треда chatZone',description:'В расширении читаем переписку и сопоставляем авторов с профилями. DeepSeek получает тексты с условными обозначениями авторов.',buttons:['Веб-ссылки','Повторить'],phase:'При раскрытии веб-ссылок',mode:'thread_summary',input:{posts:[{author:'A1',message:'Оператору нужна история обращений по диспутам.'},{author:'A2',message:'Добавим историю в карточку клиента.'}]}},
    {scenario:'Создание FCRM',id:'thread-mixed',title:'Черновик по Jira и chatZone',description:'Общий черновик по обоим источникам.',buttons:['Подготовить черновик'],phase:'При заполнении обоих полей',mode:'thread',key:'FCRM',input:{...thread,sourceIssueKeys:['OB-1']}},
    {scenario:'Создание FCRM', id:'thread-chat',""")
bg+='\n'+(src/'thread-summary.js').read_text()
bgpatch('    function parseFcrmRanking(text) {',"""    function shortText(value,limit){
        if(typeof value!=='string'||/[<>]|https?:\\/\\//i.test(value))return '';
        return Array.from(new Intl.Segmenter('ru',{granularity:'sentence'}).segment(value.replace(/\\s+/g,' ').trim())).slice(0,limit).map(x=>x.segment).join('').trim();
    }
    function parseFcrmRanking(text) {""")
bgpatch('includes(kind) || !reason || reason.length > 180 || /[<>]', 'includes(kind) || !reason || reason.length > 480 || /[<>]')
bgpatch('key: candidate.key, title: candidate.title, status: candidate.status, kind, reason,',"""key:candidate.key,title:candidate.title,status:candidate.status,kind,
                    reason:shortText(reason,2),summary:shortText(item.summary,3).slice(0,700)||shortText(candidate.description,3).slice(0,480),
                    confidence:['high','medium','low'].includes(item.confidence)?item.confidence:null,""")
bgpatch("reason: 'Jira подтверждает прямую связь «Дублирует» с исходной задачей.',","""confirmed:true,confidence:'confirmed',summary:shortText(candidate.description,3).slice(0,480),
                reason:'В Jira уже есть прямая связь «Дублирует». Повторно связывать задачи не нужно.',""")
bgpatch('"kind":"duplicate","reason":"Кратко объясни совпадение"', '"kind":"duplicate","summary":"Резюме","reason":"Обоснование","confidence":"high"')
bgpatch('Причина до 180 символов. Названия', 'summary — суть задачи кандидата в 1–3 предложениях до 600 символов. reason — ровно два предложения до 450 символов. Укажи конкретное сходство, затем подтверждающую деталь или различие. confidence — уверенность в классификации high, medium или low по полноте доказательств. Названия')
bgpatch('summary до 300 знаков, reason до 180.', 'summary — суть треда в 1–3 предложениях до 450 знаков. reason — ровно два предложения до 400 знаков. Объясни сходство и укажи подтверждающую деталь или различие. confidence — уверенность в классификации high, medium или low по полноте доказательств.')
bgpatch('"reason":"признак сходства","matchType"', '"reason":"признак сходства","confidence":"high","matchType"')
bgpatch('fcrm-discussions/5.', 'fcrm-discussions/6.')
bgpatch('До 5 подтверждающих сообщений на тред;', 'Для каждого треда укажи от 1 до 5 подтверждающих сообщений. Если подходит сам корневой пост, укажи его в evidence. Не выдумывай сообщения.')
bgpatch('сообщения. все сообщения в заданном интервале', 'сообщения. Все сообщения в заданном интервале')
start=bg.index('function parseDiscussionResult(')
end=bg.index('const TOKEN_KEY =',start)
bg=bg[:start]+(src/'discussion-results.js').read_text()+'\n'+bg[end:]
bgpatch('let fcrmCompared = 0;', 'let fcrmCompared = 0, restarted = false;')
bgpatch('checked: fcrmCompared, candidateSearch:', 'checked: fcrmCompared, restarted, candidateSearch:')
bgpatch('const threadDeadline = Date.now() + 165000;', 'let threadDeadline = Date.now() + 165000;')
bgpatch('const userMessageId = createId();',"""const maxDeadline=threadDeadline+95000;
    for(let attempt=0;attempt<2;attempt++){
    const userMessageId = createId();""")
bgpatch('    catch (error) {\n        if (comparesDuplicates) {',"""    catch (error) {
        if(error?.discussionCode==='stalled' && chatId && (searchesDiscussions||comparesDuplicates)){
            const stopped=await stopTemporarySearch(TASKS_URL,chatId,headers);
            if(stopped && attempt===0){
                restarted=true;threadDeadline=Math.min(maxDeadline, Date.now()+165000);
                onStage?.('recovering');
                continue;
            }
            if(!stopped)error=discussionError('stop_failed');
        }
        if (comparesDuplicates) {""")
bgpatch('    }\n};\nfunction discussionError(', '    }\n    }\n};\n'+(src/'search-recovery.js').read_text()+'\nfunction discussionError(')
bgpatch('  let sawTask = false;', '  const stalled=searchStallDetector();\n  let sawTask = false;')
bgpatch('      const awaitingTask = sawTask && !taskFinished;',"""      const awaitingTask = sawTask && !taskFinished;
      if(stalled(message)&&!taskFinished)throw discussionError('stalled');""")
bgpatch("    case 'timeout': return 'DeepSeek", """    case 'stalled': return 'DeepSeek повторно завис. Поиск остановлен.';
    case 'stop_failed': return 'DeepSeek не подтвердил остановку. Новая сессия не запущена.';
    case 'timeout': return 'DeepSeek""")
bgpatch("const reason = error?.discussionCode === 'auth' ?", """const reason = ['stalled','stop_failed'].includes(error?.discussionCode) ? discussionFailureReason(error) : error?.discussionCode === 'auth' ?""")
bgpatch("fcrmDirectMatches.length ? 'partial' : 'unavailable', [...fcrmSearchErrors, reason]", """'unavailable', [...fcrmSearchErrors, reason]""")
bgpatch("Дай key и одну конкретную причину до 180 символов.","Дай key, confidence (high, medium или low) и одну конкретную причину reason до 180 символов.")
bgpatch("duplicates.set(key, { key, title: match.title,", "duplicates.set(key, { key, confidence:['high','medium','low'].includes(proposal.confidence)?proposal.confidence:null, title: match.title,")
bgpatch('"reason":"краткая причина до 240 знаков"', '"reason":"краткая причина до 240 знаков","confidence":"high | medium | low"')
bgpatch('items.set(item.key, { key: item.key, title: item.title,', "items.set(item.key, { key: item.key, confidence:['high','medium','low'].includes(value.confidence)?value.confidence:null, title: item.title,")
# Resolve a link to a reply even when the thread response omits the root.
a=bg.index("        const result = await Promise.all(urls.map(async (rawUrl) => {",bg.index('async function readThreadSources'))
b=bg.index('            const posts = Object.values(body.posts)',a)
bg=bg[:a]+"""        const result = await Promise.all(urls.map(async (rawUrl,index) => {
            const read=optional?(endpoint,options)=>fetch(endpoint,{...options,signal:AbortSignal.timeout(5500)}):readWithRetry;
            const {rootId,canonicalUrl,posts:records}=await chatZoneSource(rawUrl,index+1,read);
            const body={posts:records};
"""+bg[b:]
bgpatch("        threadSourceUrls = sources.map(source => source.url);","""        if(!promptPreview)onStage?.('context');
        threadSourceUrls = sources.map(source => source.url);""")
bgpatch("errorCode:message.startsWith('THREAD_INPUT_INVALID: ') ? 'THREAD_INPUT_INVALID' : undefined","errorCode:err?.threadCode||(message.startsWith('THREAD_INPUT_INVALID: ') ? 'THREAD_INPUT_INVALID' : undefined)")
bgpatch("throw new Error('DeepSeek не подтвердил доступ (HTTP ' + code + '). Проверьте вход и настройки токена.');","""throw Object.assign(new Error(code===401?'DeepSeek не подтвердил вход (401). Проверьте вкладку DeepSeek и настройки токена.':'DeepSeek отклонил запрос (403). Проверьте доступ к модели.'),{threadCode:'DEEPSEEK_ACCESS'});""")
bgpatch("                if (result?.url !== url)\n                    throw new Error('Ссылка не ведёт к корню треда.');","                if (!result?.posts?.length) throw new Error('Пустой тред.');")
bg+='\n'+(src/'chatzone-source.js').read_text()
bgpatch("onStage, readThreadReference) {","""onStage, readThreadReference, batch) {
    const fullSearch = mode === 'search_fcrm' && !!batch;""")
bgpatch('.slice(0, 30).flatMap((link)', '.slice(0, fullSearch ? Infinity : 30).flatMap((link)')
bgpatch("const duplicateKeysToRead = duplicateKeys.filter","const duplicateKeysToRead = fullSearch ? [] : duplicateKeys.filter")
bgpatch("if (duplicateKeys.length > duplicateKeysToRead","if (!fullSearch && (duplicateKeys.length > duplicateKeysToRead")
bgpatch("neighbors.some(ref => ref.status !== 'read'))","neighbors.some(ref => ref.status !== 'read')))")
bgpatch("if (explicitKeys.length) plans.push", """if(fullSearch){
            for(let i=0;i<explicitKeys.length;i+=12)
                plans.push({category:'keys',cap:12,filter:'key in ('+explicitKeys.slice(i,i+12).join(',')+')'});
        } else if (explicitKeys.length) plans.push""")
bgpatch("!explicitKeys.slice(0, 12).includes","!explicitKeys.includes")
bgpatch("const candidateLimit = 48;", "const candidateLimit = fullSearch ? Infinity : 48;")
bgpatch("const search = new URLSearchParams({ jql, fields, maxResults: String(cap) });","""const search = new URLSearchParams({ jql, fields, maxResults: String(cap) });
            if(fullSearch)return loadDuplicatePages('https://jit.o3.ru/rest/api/2/search?'+search,readThreadReference);""")
bgpatch("const [focused, broad, catalog, neighbors]", """const fallback=fullSearch&&plans.at(-1)?.category==='fallback'?plans.pop():null;
        const [focused, broad, catalog, neighbors]""")
bgpatch("function relationsTo(key) {","""if(fallback&&!focused.some((page,i)=>plans[i].category!=='keys'&&page?.issues.some(row=>
            row?.fields?.summary&&!options.excludeKeys?.has(row.key)&&!row.fields.labels?.includes('fcrm_umb_epic')))){
            plans.push(fallback);
            focused.push(await query(jiraScope,fallback.filter,fallback.cap));
        }
        function relationsTo(key) {""")
bgpatch("return async (endpoint) => {","return async (endpoint,page) => {")
bgpatch("if(dashboard){","""if(dashboard){
              if(page&&url.pathname==='/rest/api/2/search'&&Number.isSafeInteger(page.startAt)&&page.startAt>=0){
                url.searchParams.set('startAt',String(page.startAt));
                url.searchParams.set('maxResults','100');
                url.searchParams.set('fields','summary,description,components,labels,issuetype,status');
              }""")
bgpatch("        else {\n            const source = readThreadReference ?", """        else if(batch?.candidates){
            fcrmSearchCandidates=batch.candidates;
            fcrmSearchCoverage='checked';
            userPrompt=JSON.stringify({source:batch.source,candidates:batch.candidates.map(c=>({...c,title:scrubSourceUrls(c.title)}))});
        }
        else {
            const source = readThreadReference ?""")
bgpatch("if (!fcrmSearchCandidates.length ||", """if(batch?.collect)return {source:{key,title:scrubSourceUrls(source.title),description:source.content||''},
                candidates:fcrmSearchCandidates,confirmed:fcrmDirectMatches,coverage:fcrmSearchCoverage};
            if (!fcrmSearchCandidates.length ||""")
bgpatch("return completeDeepseekChat(message.issueKey, message.mode,", """if(message.mode==='search_fcrm'&&message.paged===true&&dashboardSender(sender))
        return runFcrmPage(sender.tab.id,message,part=>completeDeepseekChat(message.issueKey,'search_fcrm',token,'{}',prompt,undefined,'',false,undefined,readThreadReference,part));
      return completeDeepseekChat(message.issueKey, message.mode,""")
bg+='\n'+(src/'duplicate-search.js').read_text()
files['background.js']=bg.encode()

# Apply the same draft behaviour to Jira and the standalone wizard.
patch("return !discussionStale && !discussionLoading && discussionQuery === discussionQueryFor(readDraft());",
      "return !discussionLoading && step === 2 && Boolean(draft);")
patch("button.disabled = addDisabled;", "button.disabled = addDisabled || selected || selectedDiscussions.size >= 10;")
patch("discussionStatus.textContent = 'Поиск по предыдущему черновику. Обновите поиск, чтобы учесть правки.';",
      """discussionStatus.textContent = discussionItems.length
        ? 'Черновик изменился. Найденные обсуждения можно добавить или обновить поиск.'
        : 'Черновик изменился. Обновите поиск обсуждений.';""")
# Run the same full comparison on entering a ready draft and on explicit retry.
patch("      earlyRetry.hidden = !result.summary;", """      const compare = draftReady();
      earlyRetry.hidden = !compare;""")
patch("progressHtml(retry ? 'Проверяю кандидатов в Jira и DeepSeek…'", "progressHtml(compare ? 'Проверяю кандидатов в Jira и DeepSeek…'")
patch("          const input = retry ? writeInput()", """          if (serial !== earlySerial || step !== 2 || !panel.isConnected) return;
          const input = compare ? writeInput()""")
patch("prior ? null : threadWriter.inspect(input).catch(() => null),", "prior && !compare ? null : threadWriter.inspect(input).catch(() => null),")
patch("retry ? fetchDraftAdvice('duplicates',input,requestSnapshot.componentName) : previous",
      "compare ? fetchDraftAdvice('duplicates',input,requestSnapshot.componentName) : previous")
patch("if (retry && fingerprint !== JSON.stringify(readDraft())) {", "if (compare && fingerprint !== JSON.stringify(readDraft())) {")
patch("const suggestions = advice?.state === 'checked' ? advice.items : keepDuplicateMatches(previousSuggestions,advice?.items || []);",
      "const suggestions = retry && advice?.state === 'checked' ? advice.items : keepDuplicateMatches(previousSuggestions,advice?.items || []);")
patch("if (retry) earlyCompared = {result,fingerprint,advice:{...advice,items:suggestions}};",
      "if (compare) earlyCompared = {result,fingerprint,advice:{...advice,items:suggestions}};")
patch("const checked = prior || combineDuplicates(jira || {state:'ready',issues:[]},suggestions);",
      "const checked = combineDuplicates(jira || prior || {state:'ready',issues:[]},suggestions);")
patch("summary.addEventListener('input', () => { if (!busy && !pendingWrite && !created && step === 2) queueEarlyDuplicates(draft, true); });",
      "for (const field of [summary,description]) field.addEventListener('input', () => { if (!busy && !pendingWrite && !created && step === 2) queueEarlyDuplicates(draft, true); });")
patch("}, wait ? 340 : 0);", "}, wait ? 800 : 0);")
patch("        checkedInput = {...input};", """        clearEarlyDuplicates();
        checkedInput = {...input};""")
# Keep the wizard's early duplicate actions synchronized with the editable link list.
patch('earlyMatches?.querySelectorAll(\'button\').forEach(button => { button.disabled = locked; });',"""syncDuplicateButtons(locked);""")
patch('    function stageLink(item) {',"""    function syncDuplicateButtons(locked = busy || Boolean(pendingWrite || created)) {
      for (const button of earlyMatches.querySelectorAll('[data-duplicate-key]')) {
        const selected = selectedIssueLinks.has(button.dataset.duplicateKey);
        button.textContent = selected ? 'В списке связей' : 'В список связей';
        button.disabled = locked || selected;
      }
    }
    function stageLink(item, kind='related') {""")
patch("const entry = linkEdits.get(item.key) || {...item,kind:'related'};", "const entry = linkEdits.get(item.key) || {...item,kind};")
patch("if (linkEdits.size >= 10 && !linkEdits.has(item.key))", "if ((selectedIssueLinks.size >= 10 || linkEdits.size >= 10) && !linkEdits.has(item.key))")
patch("existing:result.sourceIssues?.length > 1 ? 'Есть FCRM для исходных задач. Соответствия видны на следующем шаге.' : 'По этому источнику уже есть задача. Откройте её карточку.',",
      "existing:'По источнику уже есть задача. Для отдельной задачи можно добавить её в список связей.',")
patch("          const exactKeys = new Set(checked.state === 'existing' ? checked.issues.map(match => match.key) : []);", "")
patch("&& !exactKeys.has(match.key) && result.summary", "&& result.summary")
patch("              move.textContent = 'В список связей';","              move.dataset.duplicateKey = match.key;")
patch("if (stageLink({...match,title:match.title || match.key})) move.textContent = 'В списке связей';", """if (!stageLink({...match,title:match.title || match.key}, match.kind==='related'?'related':'duplicate')) {
                  linkStatus.scrollIntoView({block:'nearest'});
                }""")
patch('          earlyMatches.append(...retained);','          earlyMatches.append(...retained);\n          syncDuplicateButtons();')
patch("    const earlyRetry = earlyDuplicates?.querySelector('[data-thread-early-retry]');","""    const earlyRetry = earlyDuplicates?.querySelector('[data-thread-early-retry]');
    const earlyHead = document.createElement('div');
    earlyHead.className='ozon-ext-section-head fc-early-head';
    const earlyTitle=earlyDuplicates.querySelector('h4');
    earlyTitle.classList.remove('ozon-ext-section-head');
    earlyHead.append(earlyTitle,earlyRetry);
    earlyDuplicates.prepend(earlyHead);""")
patch("          if (coverage === 'unavailable' && !advice?.reason)", """          if (coverage === 'partial' && Number.isInteger(advice?.checked)) notes.push('Сравнено задач Jira · '+advice.checked+'.');
          if (coverage === 'unavailable' && !advice?.reason)""")
patch("earlyStatus.textContent = [...notes,stateMessage].filter(Boolean).join(' ');","""earlyStatus.textContent = [...notes,stateMessage,!matches.length&&!retained.length&&coverage==='partial'?'Среди проверенных задач совпадений нет.':''].filter(Boolean).join(' ');""")
patch("      discussionProgress.hidden = !discussionLoading;", """      discussionProgress.hidden = !discussionLoading;
      discussionProgress.replaceChildren();
      if(discussionLoading){
        const bar=document.createElement('progress');
        bar.setAttribute('aria-label','Поиск обсуждений chatZone');
        discussionProgress.removeAttribute('aria-hidden');
        discussionProgress.append(bar);
      }""")
patch("sourceUrls:draft.urls},175000);","sourceUrls:draft.urls},285000);")
patch("if (result?.state === 'unavailable' && Number.isInteger(result.nextHours)", "if (Number.isInteger(result?.nextHours)")
patch('        discussionItems = [...items.values()];',"""        const currentCount=items.size;
        if(result?.ok && Array.isArray(result.additional)){
          for(const entry of result.additional.slice(0,24)){
            const item=readDiscussionItem(entry);
            if(item && item.evidence.length && !items.has(item.id))items.set(item.id,{...item,older:true});
          }
        }
        discussionItems = [...items.values()];""")
patch("        if (!result?.ok || !['checked','partial'].includes(result.state)) {","""        if (discussionItems.length>currentCount) {
          discussionFailed = Boolean(reason);
          discussionStatus.textContent = 'За выбранный период · '+currentCount+'   Раньше · '+(discussionItems.length-currentCount)+(reason?' · '+reason:'');
        } else if (!result?.ok || !['checked','partial'].includes(result.state)) {""")
patch("        meta.textContent = [item.matchLabel, item.channel, time,", """        if(item.older)row.dataset.older='true';
        meta.textContent = [item.older?'Раньше выбранного периода':'',item.matchLabel, item.channel, time,""")
# Keep the visual steps in sync with the existing source, draft and write transaction.
patch("    function setStep(number, moveFocus = true) {", """    const journey=[
      ['Исходные данные','Источники, тип и компонент'],
      ['Проверка дублей','Совпадения в Jira и DeepSeek'],
      ['Уточнения','Ответы на вопросы DeepSeek'],
      ['Черновик','Описание, тематика и связи'],
      ['Проверка и создание','Проверка полей и запись в Jira']
    ];
    const rail=stageLabels[0].parentElement;
    const journeyNodes=journey.map(([title,hint],i)=>{
      const li=document.createElement('li');
      li.dataset.threadStageLabel=String(i+1);
      li.innerHTML='<span class="ozon-thread-step-marker" aria-hidden="true">'+(i+1)+'</span><div><strong>'+title+'</strong><small>'+hint+'</small></div>';
      return li;
    });
    rail.after(draftNav);
    rail.replaceChildren(...journeyNodes);
    function journeyStep(index){
      journeyNodes.forEach((entry,i)=>{
        entry.dataset.stepState=i<index?'complete':i===index?'active':'future';
        if(i===index)entry.setAttribute('aria-current','step');
        else entry.removeAttribute('aria-current');
      });
    }
    function setStep(number, moveFocus = true) {
      journeyStep(number===1?0:number===2?(initialClarification?2:3):4);""")
patch("      preflight.hidden = false;\n      form.hidden = true;", "      preflight.hidden = false;\n      journeyStep(1);\n      form.hidden = true;")
patch("          requestSnapshot = input;", "          requestSnapshot = input;\n          journeyStep(1);")
patch("      initialClarification = !result.summary && !draft;", "      initialClarification = !result.summary && !draft;\n      journeyStep(!result.summary&&result.question?2:3);")
patch("      const relations = relationSnapshot();\n      const previousDraft", "      if(clarification) journeyStep(2);\n      const relations = relationSnapshot();\n      const previousDraft")
patch("      say(sourceProgress);","      say('Подбираю тематики в Jira…','progress');")
patch("say(progress[value.phase]);","say(progress[value.phase],'progress');")
patch("      say('Проверяю точные совпадения в Jira и возможные дубли через DeepSeek…');","      say('Проверяю точные совпадения в Jira и возможные дубли через DeepSeek…','progress');")
patch("      const records = items.filter(item => item && item.name);","      const records = items.filter(item => item && item.name && fcVisibleComponent(item));")
patch("  async function loadIssueCreateComponents(projectKey, refresh = false) {","""  function fcVisibleComponent(c){
    return c && ![c.archived,c.isArchived,c.deleted,c.isDeleted].some(v=>v===true||v===1||v==='true');
  }
  async function loadIssueCreateComponents(projectKey, refresh = false) {""")
patch("loadIssueCreateMeta('FCRM'),loadIssueCreateComponents('FCRM',true)","loadIssueCreateMeta('FCRM'),loadActiveAdviceComponents({}).then(data=>data.components)")
patch("    let selectedTheme = null;", """    let selectedTheme = null, changeComponent=null;
    const themeCard=themeCurrent.closest('section');
    function promptTheme(){
      themeClear.hidden=false;
      themeCard.scrollIntoView({block:'center'});
      if(themeMenu.hidden)themeToggle.click();
      say('Выберите тематику или подтвердите «Без тематики».','warning');
    }""")
patch("      themeClear.hidden = !item;", """      themeClear.hidden = !item && manual;
      if(manual && !item)themeCurrent.textContent='Без тематики';
      if(manual && step===2)say(item?'Тематика выбрана.':'Задача будет создана без тематики.');""")
patch("      else void checkTask(writeInput());","      else if(!selectedTheme&&!themeOverridden)promptTheme();\n      else void checkTask(writeInput());")
patch("        const componentPicker = makeSelect('component',components,'Выберите компонент','Поиск компонента');","""        const componentPicker = makeSelect('component',components,'Выберите компонент','Поиск компонента');
        changeComponent=key=>{
          const item=components.find(c=>c.id===String(key));
          if(!item)return false;
          componentPicker.select(item.id);
          componentPicker.sync();
          requestSnapshot={...requestSnapshot,componentName:item.name,componentId:item.id};
          loadSearchThemes=null;
          return true;
        };""")
start=js.index('    function renderAdviceField(value,operation,input,componentName) {')
end=js.index('    function renderDuplicateAdvice(result)',start)
js=js[:start]+"""    function renderAdviceField(value,operation,input,componentName) {
      const isTheme=operation==='theme';
      const container=document.createElement('div');
      container.className='fc-confirm-advice';
      const control=(label,action)=>{
        const b=document.createElement('button');
        b.type='button';b.textContent=label;b.onclick=action;
        return b;
      };
      const valid=()=>step===3&&checkedInput===input&&container.isConnected&&!pendingWrite&&!created;
      const current=document.createElement(isTheme?'button':'span');
      current.textContent=value;
      if(isTheme){
        current.type='button';current.title='Изменить тематику';
        current.onclick=()=>{if(valid()&&!busy){edit.click();promptTheme()}};
      }
      const note=document.createElement('div');
      note.className='fc-advice-note';note.dataset.threadAdviceResult=operation;
      const badge=control('Проверяем…',()=>{
        if(badge.dataset.state==='error')return check();
        note.hidden=!note.hidden;
        badge.setAttribute('aria-expanded',String(!note.hidden));
      });
      badge.className='fc-advice';badge.dataset.threadAdvice=operation;
      badge.setAttribute('aria-live','polite');
      container.append(current,badge,note);
      async function check(){
        if(!valid())return;
        note.hidden=true;note.replaceChildren();badge.setAttribute('aria-expanded','false');
        badge.disabled=true;badge.dataset.state='pending';badge.textContent='Проверяем…';
        const result=await fetchDraftAdvice(operation,input,componentName,valid);
        if(!valid())return;
        badge.disabled=false;
        const item=result.state!=='unavailable'&&result.items?.[0];
        const same=item&&String(item.key)===String(isTheme?input.themeKey:input.componentId);
        badge.dataset.state=!item?'error':same?'ok':'suggest';
        badge.textContent=!item?'Повторить':same?'✓ Подходит':'Не подходит';
        const label=item?(isTheme?item.key+' · ':'')+item.title:'';
        const detail=[item&&!same&&'Рекомендуется '+label,item?.reason,result.reason].filter(Boolean).join(' · ');
        badge.title=detail||'Повторить проверку';
        note.textContent=detail+' ';
        if(item&&!same){
          const apply=control('Применить',()=>{
            if(!valid()||busy)return;
            if(isTheme){
              if(selectedIssueLinks.has(item.key)){say('Сначала снимите отдельную связь с '+item.key+' в черновике.','warning');return}
              setTheme(item,true);
            }else if(!changeComponent(item.key)){
              say('Компонент недоступен. Обновите список компонентов.','warning');return;
            }
            void checkTask(writeInput());
          });
          apply.dataset.applyAdvice=operation;
          note.append(apply);
        }
        note.append(control('Повторить',check));
      }
      return {container,check};
    }
"""+js[end:]
patch("selectedTheme ? themeLabel(selectedTheme) : 'Не выбрана','theme',input","selectedTheme ? themeLabel(selectedTheme) : 'Без тематики','theme',input")
patch("      edit.disabled = busy;","      edit.disabled = busy;\n      for(const b of finalFields.querySelectorAll('.fc-confirm-advice button:not(.fc-advice)'))b.disabled=locked;")
patch("    if (descriptionEdit) descriptionEdit.onclick = () => viewDescription(true, true);","""    if(descriptionEdit){
      descriptionEdit.textContent='Редактировать';
      descriptionEdit.title='Редактировать описание в Jira Wiki';
      descriptionEdit.onclick=()=>{
        if(descriptionEdit.disabled)return;
        viewDescription(true,true);
        description.style.height='auto';
        description.style.height=Math.min(description.scrollHeight+6,Math.max(220,innerHeight*.55))+'px';
      };
      descriptionView.title='Двойной клик для редактирования';
      descriptionView.ondblclick=e=>{if(!e.target.closest('a'))descriptionEdit.click()};
    }""")
patch('aria-label="Ключ или ссылка Jira" placeholder="Ключ или ссылка Jira"', 'aria-label="Ключ Jira или ссылка Jira / chatZone" placeholder="Ключ Jira или ссылка на задачу или тред chatZone"')
patch("      let key = linkField.value.trim().toUpperCase();","""      const post=chatZonePostLink(linkField.value.trim());
      if(post){
        if(selectedDiscussions.has(post.id)||(requestSnapshot.urls||[]).some(url=>chatZonePostLink(url)?.id===post.id)){
          linkStatus.textContent='Этот тред уже добавлен.';return;
        }
        if(selectedDiscussions.size>=10){linkStatus.textContent='Можно добавить до 10 обсуждений chatZone.';return}
        selectedDiscussions.set(post.id,discussionItems.find(item=>item.id===post.id)||{...post,title:post.url});
        linkField.value='';
        linkStatus.textContent='Тред добавлен в связи черновика.';
        renderDiscussionSelections();
        return;
      }
      let key = linkField.value.trim().toUpperCase();""")
patch("linkStatus.textContent = 'Введите ключ Jira, например FCRM-1234, или ссылку на задачу.';", "linkStatus.textContent = 'Введите ключ Jira, ссылку на задачу или на сообщение chatZone.';")
# A compact paged catalogue also works on Jira installations without statusCategory in JQL.
patch("    let loadThemeTree = null;", """    let loadThemeTree = null;
    const knownThemes=new Map();
    function loadCatalogue(){
      if(loadThemeTree)return loadThemeTree;
      const snapshot=requestSnapshot;
      const job=(async()=>{
        for(let startAt=0;startAt<5000;){
          const params=new URLSearchParams({jql:'project = FCRM AND labels = fcrm_umb_epic ORDER BY key ASC',fields:'summary,status,components,description',startAt,maxResults:100});
          const response=await fetch('/rest/api/2/search?'+params,{credentials:'same-origin',signal:AbortSignal.timeout(12000)});
          if(!response.ok)throw Error('Jira '+response.status);
          const data=await response.json();
          if(snapshot!==requestSnapshot||!panel.isConnected)return false;
          if(!Array.isArray(data.issues))throw Error('Jira');
          for(const {key,fields:f} of data.issues){
            if(!/^FCRM-\\d+$/.test(key)||!f?.summary||f.status?.statusCategory?.key==='done')continue;
            knownThemes.set(key,{key,title:f.summary,parents:[],milestone:isFcrmThemeMilestone(f.summary),
              description:String(f.description||'').slice(0,1600),components:(f.components||[]).filter(fcVisibleComponent).map(c=>c.name).filter(Boolean)});
          }
          startAt+=data.issues.length;
          if(!themeMenu.hidden)paintThemes(false);
          if(!data.issues.length||!data.total||startAt>=data.total)return true;
        }
        return false;
      })().catch(()=>false);
      loadThemeTree=job;
      job.then(ok=>{if(!ok&&loadThemeTree===job)loadThemeTree=null});
      return job;
    }""")
patch('      loadThemeTree = null;\n', '      loadThemeTree = null;\n      knownThemes.clear();\n')
start=js.index('    function sourceThemes() {')
end=js.index('    function themeLabel(item)',start)
js=js[:start]+"""    async function sourceThemes(){
      const ready=await loadCatalogue();
      if(!ready&&!knownThemes.size){
        const fallback=await findThemes('',requestSnapshot.componentName).catch(()=>[]);
        for(const t of fallback)knownThemes.set(t.key,t);
      }
      catalogUnavailable=!ready&&!knownThemes.size;
      const rank=t=>Number(t.components?.includes(requestSnapshot.componentName)||false);
      return [...knownThemes.values()].filter(t=>!t.milestone).sort((a,b)=>rank(b)-rank(a)).slice(0,25);
    }
    // Read the inverse links on milestones, not all the issues under each theme.
    async function loadParents(){
      if(loadSearchThemes)return loadSearchThemes;
      const groups=[...knownThemes.values()].filter(t=>t.milestone);
      if(!groups.length)return true;
      const job=(async()=>{
        for(let i=0;i<groups.length;i+=40){
          const batch=groups.slice(i,i+40);
          const params=new URLSearchParams({jql:'project = FCRM AND key in ('+batch.map(g=>g.key).join(',')+')',fields:'issuelinks',maxResults:batch.length});
          const response=await fetch('/rest/api/2/search?'+params,{credentials:'same-origin',signal:AbortSignal.timeout(10000)});
          if(!response.ok)throw Error('Jira');
          const data=await response.json();
          if(!Array.isArray(data.issues))return false;
          for(const issue of data.issues){
            const parent=batch.find(t=>t.key===issue.key);
            if(!parent||knownThemes.get(parent.key)!==parent)continue;
            for(const l of issue.fields?.issuelinks||[]){
              const key=(l.inwardIssue||l.outwardIssue)?.key;
              const relation=l.inwardIssue?l.type?.inward:l.type?.outward;
              const child=knownThemes.get(key);
              if(child&&!child.milestone&&/^(в проекте|in project)$/i.test(relation||'')&&!child.parents.some(p=>p.key===parent.key))
                child.parents.push({key:parent.key,title:parent.title});
            }
          }
        }
        return true;
      })().catch(()=>false);
      loadSearchThemes=job;
      job.then(ok=>{if(!ok&&job===loadSearchThemes)loadSearchThemes=null});
      return job;
    }
"""+js[end:]
patch("fields:'summary,description,components,issuelinks',maxResults:String(limit)", "fields:'summary,description,components',maxResults:String(limit)")
patch("          requestSnapshot = input;\n          journeyStep(1);","          requestSnapshot = input;\n          void loadCatalogue();\n          journeyStep(1);")
start=js.index('    function queueThemeSearch() {')
end=js.index("    themeToggle.addEventListener",start)
js=js[:start]+"""    function paintThemes(done,failed=false){
      const query=themeInput.value.trim(),terms=themeTerms(query);
      const exact=/^FCRM-\\d+$/i.test(query)?query.toUpperCase():'';
      const matches=item=>exact?item.key===exact:terms.every(t=>themeLabel(item).toLocaleLowerCase('ru').includes(t));
      const items=[...knownThemes.values()].filter(item=>matches(item)||item.parents?.some(matches));
      themeResults.replaceChildren();
      renderThemeTree(items,Boolean(query));
      themeStatus.textContent=failed?(items.length?'Загружена часть каталога.':'Каталог Jira недоступен.'):!done?'Загружаю тематики…':items.length?'':'Подходящих тематик нет.';
      if(failed){
        const retry=document.createElement('button');retry.type='button';retry.textContent='Повторить';
        retry.onclick=queueThemeSearch;themeStatus.append(' ',retry);
      }
    }
    function queueThemeSearch(){
      clearTimeout(themeSearchTimer);
      const serial=++themeSearchSerial;
      const query=themeInput.value.trim();
      paintThemes(false);
      themeSearchTimer=setTimeout(async()=>{
        const ok=await loadCatalogue();
        const active=()=>serial===themeSearchSerial&&!themeMenu.hidden&&panel.isConnected;
        if(!active())return;
        if(!ok){
          const rows=await findThemes(query,'',50).catch(()=>null);
          if(!active())return;
          for(const item of rows||[])knownThemes.set(item.key,item);
        }
        paintThemes(true,!ok);
        if(ok&&await loadParents()&&active())paintThemes(true);
      },query?150:0);
    }
"""+js[end:]
patch("      matchLabel:discussionMatchLabel(item.matchType), reason:read(item.reason, 240),","      confidence:item.confidence,matchLabel:discussionMatchLabel(item.matchType), reason:read(item.reason, 240),")
patch("    function renderDuplicateReference(item) {","""    function confidenceBadge(item){
      const label=document.createElement('span');
      const value=item.confirmed?'confirmed':item.confidence;
      const title=new Map([['high','высокая'],['medium','средняя'],['low','низкая'],['confirmed','подтверждено Jira']]);
      label.dataset.confidence=title.has(value)?value:'unknown';
      label.textContent='Уверенность · '+(title.get(value)||'нет оценки');
      return label;
    }
    function renderDuplicateReference(item) {""")
patch("      return header;\n    }\n\n    function combineDuplicates","      header.append(confidenceBadge(item));\n      return header;\n    }\n\n    function combineDuplicates")
patch("        copy.append(title);\n        if (meta.textContent)", "        copy.append(title,confidenceBadge(item));\n        if (meta.textContent)")
patch("        matches.set(item.key,{...item,...jira,reason});","        matches.set(item.key,{...item,...jira,confidence:item.confidence||jira?.confidence,reason});")
patch("            copy.appendChild(renderDuplicateReference(match));","            copy.appendChild(renderDuplicateReference(checked.state==='existing'&&checked.issues.some(x=>x.key===match.key)?{...match,confirmed:true}:match));")
start=js.index("    function renderDuplicateAdvice(result) {")
end=js.index('    function showFinalFields()',start)
js=js[:start]+"""    function renderDuplicateAdvice(result) {
      duplicateAdvice.hidden=false;
      duplicateAdvice.textContent=result.state==='unavailable'?'DeepSeek не проверил дубли. Повторите проверку.':
        result.items?.length?'':result.state==='partial'&&!result.checked?'Не удалось сравнить задачи. Повторите проверку.':'Среди проверенных задач совпадений нет.';
      duplicateAdvice.hidden=!duplicateAdvice.textContent;
    }
"""+js[end:]
patch("        renderDuplicateAdvice(advice);","""        renderDuplicateAdvice(advice);
        if(result.issues?.length&&advice.state!=='unavailable')duplicateAdvice.hidden=true;""")
patch("          if (coverage === 'partial' && Number.isInteger(advice?.checked)) notes.push('Сравнено задач Jira · '+advice.checked+'.');","")
patch("candidate => candidate.name === component.name","candidate => candidate.id&&component.id ? String(candidate.id)===String(component.id) : !!component.name&&candidate.name===component.name")
patch("error.code === 'THREAD_REQUIRED_FIELD' || error.code === 'THREAD_DUPLICATE'", "['THREAD_REQUIRED_FIELD','THREAD_DUPLICATE','THREAD_LINK_INVALID','THREAD_THEME_INVALID'].includes(error.code)")
patch("          else if (coverage === 'partial') notes.push('Проверена часть кандидатов. Возможны пропущенные совпадения.');","")
patch("          else if (coverage === 'checked' && advice?.checked) notes.push('Сравнено задач Jira: ' + advice.checked + '.');","")
patch("    function syncDuplicateButtons(locked = busy || Boolean(pendingWrite || created)) {","""    function resultIcon(control,label,path){
      control.title=label;
      control.setAttribute('aria-label',label);
      control.classList.add('fc-result-icon');
      control.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
      return control;
    }
    function linkIcon(button,selected){
      resultIcon(button,selected?'В списке связей':'В список связей',selected?'M4 12l5 5L20 6':'M10 13a5 5 0 0 0 7 .5l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-4 4a5 5 0 0 0 7 7l2-2');
    }
    function syncDuplicateButtons(locked = busy || Boolean(pendingWrite || created)) {""")
js=js.replace("button.textContent = selected ? 'В списке связей' : 'В список связей';","linkIcon(button,selected);")
start=js.index("        links.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 12px;';",js.index("    function renderDiscussionResults()"))
end=js.index("        const add = document.createElement('button');",start)
js=js[:start]+"""        links.className='fc-hit-actions';
        title.replaceChildren(linkFor(item.url,item.title));
        if(item.evidence[0])links.append(resultIcon(linkFor(item.evidence[0].url,'Открыть сообщение'),'Открыть сообщение','M14 3h7v7M21 3L10 14M10 5H4v15h15v-6'));
"""+js[end:]
patch('        row.append(copy,add);\n        discussionResults.append(row);','        links.append(add);row.append(copy,links);\n        discussionResults.append(row);')
patch("state.filterComponents = data.map((item) => item.name).filter(Boolean);","state.filterComponents = data.filter(fcVisibleComponent).map((item) => item.name).filter(Boolean);")
patch("...components.map((item) => ({ value: String(item.id), label: item.name }))", "...components.filter(fcVisibleComponent).map((item) => ({ value: String(item.id), label: item.name }))")
patch("!components.some(item => String(item.id) === componentId)", "!components.some(item => fcVisibleComponent(item)&&String(item.id) === componentId)")
patch("!allowedComponents.some(item => String(item.id) === componentId)", "!allowedComponents.some(item => fcVisibleComponent(item)&&String(item.id) === componentId)")
patch("if (detail.archived === false && detail.deleted !== true) active.set", "if (detail.archived === false && fcVisibleComponent(detail)) active.set")
patch("if (component.archived === false) active.set", "if (component.archived === false || component.isArchived === false) active.set")
patch("const queue = unresolved.slice(0,120), results = new Map();","const queue = unresolved.slice(), results = new Map();")
patch("        const railItem = stageLabels[index];\n","")
start=js.index("        railItem.dataset.stepState = state;")
end=js.index("      });\n      const active = steps[step - 1];",start)
js=js[:start]+"""        item.querySelector('[data-thread-step-body]').hidden = state !== 'active';
"""+js[end:]
patch("          setStep(1, false);\n          progressActive = false;", "          setStep(1, false);\n          journeyStep(1);\n          progressActive = false;")

a=js.index('      const hint = error.toLowerCase();',js.index('    function modelFailure(response)'))
b=js.index("      if (/формат",a)
js=js[:a]+"""      if(response?.errorCode==='DEEPSEEK_ACCESS'||response?.errorCode?.startsWith('CHATZONE_'))return error;
      const hint=error.toLowerCase();
      if(error.startsWith('Треды слишком длинные')||error.startsWith('В треде нет доступных'))return error;
      if(/chatzone|тред/.test(hint))return 'Не удалось прочитать тред chatZone. Проверьте ссылку и повторите подготовку.';
      if(/deepseek/.test(hint)&&/401|403/.test(hint))return 'DeepSeek отклонил запрос. Проверьте доступ к модели.';
      if(/тайм|время ожидания|дождаться|timeout/.test(hint))return 'DeepSeek не ответил вовремя. Повторите подготовку.';
"""+js[b:]
patch("        source:sourceProgress,","""        source:sourceProgress,
        context:'Проверяю связанные задачи и ищу совпадения в Jira…',""")
patch("        if (progressActive && progress[value.phase]) say(progress[value.phase],'progress');","""        if(progressActive&&progress[value.phase]&&status.textContent!==progress[value.phase]){
          if(step===1&&value.phase==='context')journeyStep(1);
          say(progress[value.phase],'progress');
        }""")
patch("          void loadCatalogue();\n          journeyStep(1);","          void loadCatalogue();\n          journeyStep(sourceIssueKeys?.length?1:0);")
patch("        clearPreflight();\n        say(error?.message || 'Не удалось прочитать исходную задачу Jira.', 'error');","        clearPreflight();\n        journeyStep(0);\n        say(error?.message || 'Не удалось прочитать исходную задачу Jira.', 'error');")
patch("        say(error.message, 'error');\n      } finally {\n        progressActive = false;", """        journeyStep(step===1?0:initialClarification?2:3);
        nextFocus=status;
        say(error.message, 'error');
      } finally {
        progressActive = false;""")
patch("        const themes = await sourceThemes();","        const themes = await sourceThemes();\n        say(sourceProgress,'progress');")
def section(start,end):
    a=js.index(start)
    return js[a:js.index(end,a)]
page="if(location.hash==='#fcrm'){(()=>{\n"
page+=section('const CONFIG = {','\n};')+'\n};\n'
page+=section('const widgetTheme =','  ensureGoogleFontsLoaded();')
page+=section('const jiraPriorityService =','  const jiraGroupingUi =')
page+=section('function parseSprint(value)','    function sprintValue(fields)')
page+='const strategicDashboard={parseSprint};\n'
page+=section("function getLinkedProjectGroupMeta(","function getPriorityBadgeClass(")
page+=section('function getPrioritySortWeight(', 'function parseTaskCreatedTimestamp(')
# Use the packaged three-step wizard and its transactional writer, including link recovery.
wizard=''.join(section(a,b) for a,b in [
 ('  const renderAnswerMarkup =','  function isTargetBoardPage('),
 ('  const renderBadge =','  const reviewRowClass ='),
 ('  function requestFromExtension(', '  const sidebarAdvice ='),
 ('  function chatZonePostLink(','  function parseTicketSearchResponse('),
 ('  function isFcrmThemeMilestone(','  function generationIconHtml('),
 ('  function escapeHtml(s)', '  function formatDate(iso)'),
 ('  const doneByStatus =','  /**'+chr(10)+'   * Нейтральный тег'),
 ('  function fetchProjectComponents(', '  async function ensureProjectComponentsLoaded('),
 ('  function fcVisibleComponent(', '  function getIssueCreateType('),
 ('  const widgetDeepseek =', "  window.addEventListener('focus', () => refreshDeepseekReadiness(true))")
])
def adapt(old,new):
    global wizard
    assert wizard.count(old)==1,old
    wizard=wizard.replace(old,new)
adapt("if (startSidebarAdviceChecks() || (isStructureVisible && isSidebarOpen)) renderStructure();"+chr(10)+"      else paintDeepseekReadiness();","paintDeepseekReadiness();")
wizard=wizard[:wizard.index('    document.querySelectorAll(deepseekBoardActions)')]+wizard[wizard.index("    document.getElementById('ozon-thread-sidebar')?.updateDeepseekControls"): ]
adapt(" ? '/browse/' + encodeURIComponent(key)", " ? 'https://jit.o3.ru/browse/' + encodeURIComponent(key)")
adapt('      created = result;',"""      created = result;
      if(result.key&&!result.existing)onCreated(result.key).catch(()=>notice('Задача создана. Обновите таблицу.'));""")
adapt('      if (busy || requestSnapshot || pendingWrite || created) panel.hidden = true;',"""      if (!busy && !pendingWrite && !created && (requestSnapshot || threadUrls.value.trim() || sourceIssueField.value.trim() || form.elements.additionalInfo.value.trim() || form.elements.issueType.value || form.elements.component.value)) {
        return confirmExit(panel,()=>{clearEarlyDuplicates();draftNavigationObserver.disconnect();panel.remove();launcher.focus()});
      }
      if (busy || pendingWrite && !created || created?.linkFailures?.length) panel.hidden = true;""")
adapt('    document.body.appendChild(panel);',"""    host.closest('#ozon-structure-root').appendChild(panel);
    bindWizard(panel,()=>!created&&(busy||requestSnapshot||threadUrls.value.trim()||sourceIssueField.value.trim()||form.elements.additionalInfo.value.trim()));""")
adapt("const panel = document.createElement('aside');","const panel = document.createElement('dialog');")
adapt("panel.className = 'ozon-ext-sidebar';","panel.className = 'ozon-ext-sidebar fc-wizard';")
adapt('created?.linkFailures?.length) panel.hidden = true;', 'created?.linkFailures?.length) {panel.hidden=true;panel.close()}')
adapt("const minimum = () => Math.min(560, window.innerWidth);","const minimum = () => Math.min(420, window.innerWidth);")
adapt(section('    function createThreadPicker(', '    function renderDraftLinks()'), '')
adapt("form.querySelectorAll('[data-thread-picker] button')","form.querySelectorAll('[data-thread-picker] select,[data-thread-picker] .obi-compact-select-trigger')")
adapt('      syncDraftNavigation();'+chr(10)+'      if (moveFocus)',"      syncDraftNavigation();panel.querySelector('.ozon-ext-sidebar-body').scrollTop=0;"+chr(10)+"      if (moveFocus)")
# Keep Jira and chatZone inputs independent throughout preview and creation.
wizard=wizard[:wizard.index('<fieldset class="ozon-thread-source-choice">')]+"""<p class="fc-source-note">Добавьте треды chatZone, задачи Jira или оба источника сразу.</p>' +
      '"""+wizard[wizard.index('<div data-thread-thread-source>'):]
adapt('name="urls" rows="3" required','name="urls" rows="2"')
adapt('data-thread-jira-source hidden','data-thread-jira-source')
adapt('name="sourceIssue" rows="3"','name="sourceIssue" rows="2"')
wizard=wizard[:wizard.index('    function syncSourceFields()')]+"""    const syncSourceFields=()=>Boolean(sourceIssueField.value.trim());
    let applySourceMode=syncSourceFields;
"""+wizard[wizard.index('    panel.prefillJiraSource ='):]
adapt("source.sourceMode.value === 'jira' && ","")
adapt("source.sourceMode.value = 'jira';","")
adapt("form.elements.sourceMode?.value === 'jira'","syncSourceFields()")
adapt("const mode = form.elements.sourceMode.value;", "const mode = syncSourceFields()?'jira':'thread';")
adapt('for (const radio of form.elements.sourceMode) radio.onchange = () => {','sourceIssueField.oninput = () => {')
adapt("const jiraMode = values.get('sourceMode') === 'jira';","const jiraMode=syncSourceFields();")
adapt("const urls = jiraMode ? [] : Array.from","const urls = Array.from")
adapt("if (!jiraMode && (!urls.length || urls.length > 10))","if(!jiraMode&&!urls.length){say('Добавьте хотя бы один тред chatZone или задачу Jira.', 'error');return} if(urls.length>10)")
adapt("const sourceProgress = jiraSourceKeys().length ?", "const sourceProgress = jiraSourceKeys().length && requestSnapshot.urls.length ? 'Читаю задачи Jira и треды chatZone…' : jiraSourceKeys().length ?")
adapt("!Array.isArray(urls) || urls.length ||","!Array.isArray(urls) || urls.length>10 ||")
adapt("return Promise.all(keys.map(async (key) => ({ kind: 'jira'", "const jiraItems=await Promise.all(keys.map(async (key) => ({ kind: 'jira'")
adapt("marker: 'fcrm_jira_' + await digest(key) })));","marker: 'fcrm_jira_' + await digest(key) })));\n            return urls.length ? jiraItems.concat(await normalizeSources(urls)) : jiraItems;")
wizard=wizard.replace('sources.map(readJiraSource)',"sources.filter(x=>x.kind==='jira').map(readJiraSource)")
adapt('async function findJiraMatches(journal, sources, sourceFields) {',"""async function findJiraMatches(journal, sources, sourceFields) {
        const threads=sources.filter(x=>x.kind==='thread');
        if(threads.length){
            const jira=sources.filter(x=>x.kind==='jira');
            const [matches,other]=await Promise.all([findJiraMatches(journal,jira,sourceFields),findExistingIssues(journal,threads,true)]);
            const threadKeys=new Set(other.map(x=>x.key));
            matches.exactProvenance=matches.exactProvenance.filter(x=>threadKeys.has(x.key));
            matches.issues=[...new Map([...matches.issues,...other].map(x=>[x.key,x])).values()];
            return matches;
        }""")
adapt('for (const source of sources) {\n                const referenceOnly',"""for (const source of sources.filter(x=>x.kind==='jira')) {
                const referenceOnly""")
adapt('const threads = jira ? [] : sources;', "const threads = sources.filter(x=>x.kind==='thread');")
adapt('const keys = sources.map(source => source.id);',"const keys = sources.filter(x=>x.kind==='jira').map(source => source.id);")
adapt('sources.some(source => !compareKeys(selected[source.id]',"sources.some(source => source.kind==='jira' && !compareKeys(selected[source.id]")
adapt('preflightMatches.childElementCount ? [] : checked.issues || []',"(checked.issues || []).filter(x=>!preflightMatches.childElementCount||!Object.values(checked.existingBySource||{}).flat().includes(x.key))")
adapt('const links = sources.map((source, index) => source.kind', "let threadNumber=0; const links = sources.map(source => source.kind")
adapt("'* [Тред chatZone ' + (index + 1)", "'* [Тред chatZone ' + (++threadNumber)")
suggest=section('  const makeLabelSuggestions =','  const bindLabelSuggestions =')
page+=suggest.replace('input.value = suggestions[index];','input.value = suggestions[index]; input.setCustomValidity("");').replace('input.value = suggestions[index]; input.setCustomValidity("");\n        close();','input.value = suggestions[index]; input.setCustomValidity("");\n        close(); input.form?.requestSubmit();')
page+=transport+'\n'
# Share the original read-only sidebar/wizard checks, including active component validation.
page+="const projectComponentRequests=new Map(),projectComponentRecords=new Map();"+chr(10)
for start,end in [('  function requestFromExtension(', '  const sidebarAdvice ='),
                  ('  function fetchProjectComponents(', '  async function ensureProjectComponentsLoaded('),
                  ('  function fcVisibleComponent(', '  async function loadIssueCreateMeta(')]:
    shared=section(start,end)
    assert wizard.count(shared)==1
    page+=shared+chr(10)
    wizard=wizard.replace(shared,'')
adapter=(src/'wizard.js').read_text()
page+=adapter.replace('/* packaged wizard */',wizard)+chr(10)
page+=(src/'obi.js').read_text()+(src/'development.js').read_text()+(src/'actions.js').read_text()+(src/'editor.js').read_text()+(src/'dashboard.js').read_text()+(src/'page.js').read_text()
files['popup.js']=(page+"\n})();}else{\n"+files['popup.js'].decode()+"\n}").encode()
files['update.ps1']=(root/'scripts/update.ps1').read_bytes()
version='3.5.331'
files['content.js']=js.replace('3.5.290',version).encode()
files['styles.css']+=b'\n'+(src/'styles.css').read_bytes()
manifest=json.loads(files['manifest.json'])
manifest.update(version=version)
files['manifest.json']=json.dumps(manifest,ensure_ascii=False,indent=2).encode()
with zipfile.ZipFile(root/'releases/FCRM-Chrome-3.5.331.zip','w',zipfile.ZIP_DEFLATED) as z:
    for name,data in files.items():
        z.writestr(zipfile.ZipInfo(name,(2026,12,12,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED)
archive=f'releases/FCRM-Chrome-{version}.zip'
digest=hashlib.sha256((root/archive).read_bytes()).hexdigest()
(root/'extension-version.json').write_text(json.dumps(dict(version=version,archive=archive,sha256=digest),indent=2)+'\n')

# Existing update.ps1 installations may use the compatibility URL.
(root/'FCRM-Chrome-3.3.zip').write_bytes((root/archive).read_bytes())

