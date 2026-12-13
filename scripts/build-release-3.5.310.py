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
files['background.js']=bg.encode()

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
adapter=(src/'wizard.js').read_text()
page+=adapter.replace('/* packaged wizard */',wizard)+chr(10)
page+=(src/'obi.js').read_text()+(src/'actions.js').read_text()+(src/'editor.js').read_text()+(src/'dashboard.js').read_text()+(src/'page.js').read_text()
files['popup.js']=(page+"\n})();}else{\n"+files['popup.js'].decode()+"\n}").encode()
version='3.5.310'
files['content.js']=js.replace('3.5.290',version).encode()
files['styles.css']+=b'\n'+(src/'styles.css').read_bytes()
manifest=json.loads(files['manifest.json'])
manifest.update(version=version)
files['manifest.json']=json.dumps(manifest,ensure_ascii=False,indent=2).encode()
with zipfile.ZipFile(root/'releases/FCRM-Chrome-3.5.310.zip','w',zipfile.ZIP_DEFLATED) as z:
    for name,data in files.items():
        z.writestr(zipfile.ZipInfo(name,(2026,12,12,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED)
archive=f'releases/FCRM-Chrome-{version}.zip'
digest=hashlib.sha256((root/archive).read_bytes()).hexdigest()
(root/'extension-version.json').write_text(json.dumps(dict(version=version,archive=archive,sha256=digest),indent=2)+'\n')

# Existing update.ps1 installations may use the compatibility URL.
(root/'FCRM-Chrome-3.3.zip').write_bytes((root/archive).read_bytes())

