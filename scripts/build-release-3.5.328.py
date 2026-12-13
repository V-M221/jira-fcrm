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
 ('  async function loadIssueCreateComponents(', '  function getIssueCreateType('),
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
adapt("jiraSourceKeys().join(', ') || 'Тредов: ' + requestSnapshot.urls.length","[jiraSourceKeys().join(', '),requestSnapshot.urls.length?'Тредов: '+requestSnapshot.urls.length:''].filter(Boolean).join(' · ')")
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
                  ('  async function loadIssueCreateComponents(', '  async function loadIssueCreateMeta(')]:
    shared=section(start,end)
    assert wizard.count(shared)==1
    page+=shared+chr(10)
    wizard=wizard.replace(shared,'')
adapter=(src/'wizard.js').read_text()
page+=adapter.replace('/* packaged wizard */',wizard)+chr(10)
page+=(src/'obi.js').read_text()+(src/'development.js').read_text()+(src/'actions.js').read_text()+(src/'editor.js').read_text()+(src/'dashboard.js').read_text()+(src/'page.js').read_text()
files['popup.js']=(page+"\n})();}else{\n"+files['popup.js'].decode()+"\n}").encode()
files['update.ps1']=(root/'scripts/update.ps1').read_bytes()
version='3.5.328'
files['content.js']=js.replace('3.5.290',version).encode()
files['styles.css']+=b'\n'+(src/'styles.css').read_bytes()
manifest=json.loads(files['manifest.json'])
manifest.update(version=version)
files['manifest.json']=json.dumps(manifest,ensure_ascii=False,indent=2).encode()
with zipfile.ZipFile(root/'releases/FCRM-Chrome-3.5.328.zip','w',zipfile.ZIP_DEFLATED) as z:
    for name,data in files.items():
        z.writestr(zipfile.ZipInfo(name,(2026,12,12,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED)
archive=f'releases/FCRM-Chrome-{version}.zip'
digest=hashlib.sha256((root/archive).read_bytes()).hexdigest()
(root/'extension-version.json').write_text(json.dumps(dict(version=version,archive=archive,sha256=digest),indent=2)+'\n')

# Existing update.ps1 installations may use the compatibility URL.
(root/'FCRM-Chrome-3.3.zip').write_bytes((root/archive).read_bytes())

