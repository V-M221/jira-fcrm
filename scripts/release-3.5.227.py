from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
def replace(old,new,count=1):
 global s
 n=s.count(old)
 if n!=count: raise Exception(f'expected {count}, found {n}: {old[:120]}')
 s=s.replace(old,new)
replace('        const extra = Object.entries(attributes).map(([name, value]) => \' \' + name + \'="\' + escape(value) + \'"\').join(\'\');','        const extra = typeof attributes === \'string\' ? (attributes ? \' \' + attributes : \'\') : Object.entries(attributes || {}).map(([name, value]) => \' \' + name + \'="\' + escape(value) + \'"\').join(\'\');')
css=Path(__file__).with_name('release-3.5.227-linking-view.css').read_text(); assert '`' not in css and '${' not in css
replace('      document.head.appendChild(styleEl);','      styleEl.textContent += `\n'+css+'`;\n      document.head.appendChild(styleEl);')
replace("dismissEditor, getState: () => state, planningFields:","dismissEditor, getState: () => state, boards: () => teams.map(({name,boardId}) => ({name,boardId})), planningFields:")
module=Path(__file__).with_name('release-3.5.227-linking-view.js').read_text()
replace('  function renderDashboardNavigation() {',module+'\n  function renderDashboardNavigation() {')
replace("['development','Команды разработки'],['strategy'", "['development','Команды разработки'],['linking','Связи задач'],['strategy'")
replace("      if (activeDashboardView === 'report') sprintReport.cancel();\n      developmentDashboard.cancel({preserveMarkers:true});", "      if (activeDashboardView === 'report') sprintReport.cancel();\n      if (activeDashboardView === 'linking') linkingDashboard.close();\n      developmentDashboard.cancel({preserveMarkers:true});")
replace("      if (view === 'product') prepareProductFilters();", "      if (view === 'product') prepareProductFilters();\n      if (view === 'linking') linkingDashboard.open();")
marker="""    if (activeDashboardView === 'report') {
      const top = root.querySelector('.ozon-report-scroll')?.scrollTop || 0;"""
insert="""    if (activeDashboardView === 'linking') {
      const scrolls = Object.fromEntries([...root.querySelectorAll('[data-link-work-scroll]')].map(node => [node.dataset.linkWorkScroll,node.scrollTop]));
      const focused = root.contains(document.activeElement) ? document.activeElement : null;
      const token = focused?.dataset.linkWorkAction ? {action:focused.dataset.linkWorkAction,side:focused.dataset.side,key:focused.dataset.key} : null;
      const rowToken = focused?.hasAttribute('data-link-work-row') ? {side:focused.dataset.side,key:focused.dataset.key} : null;
      const caret = focused && /^(INPUT|TEXTAREA)$/.test(focused.tagName) ? [focused.selectionStart,focused.selectionEnd] : null;
      root.innerHTML = renderDashboardNavigation() + linkingDashboard.html();
      bindDashboardNavigation(root);
      linkingDashboard.bind(root);
      paintEpicVisuals(root);
      requestEpicVisuals([...root.querySelectorAll('[data-epic-visual]')].map(node=>node.dataset.epicVisual));
      root.querySelectorAll('[data-link-work-scroll]').forEach(node => {node.scrollTop=scrolls[node.dataset.linkWorkScroll] || 0;});
      if (rowToken) [...root.querySelectorAll('[data-link-work-row]')].find(node=>node.dataset.side===rowToken.side && node.dataset.key===rowToken.key)?.focus({preventScroll:true});
      if (token) {
        const next=[...root.querySelectorAll('[data-link-work-action]')].find(node=>node.dataset.linkWorkAction===token.action && node.dataset.side===token.side && node.dataset.key===token.key);
        next?.focus({preventScroll:true});
        if (next && caret && caret[0] != null) try {next.setSelectionRange(caret[0],caret[1]);} catch (_) {}
      }
      return;
    }

"""
replace(marker,insert+marker)
p.write_text(s)
