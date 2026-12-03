from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
def replace(a,b,n=1):
 global s
 assert s.count(a)==n,(a[:120],s.count(a));s=s.replace(a,b)
oldmodule=Path(__file__).with_name('release-3.5.227-linking-view.js').read_text(); module=Path(__file__).with_name('release-3.5.228-linking-view.js').read_text()
oldcss=Path(__file__).with_name('release-3.5.227-linking-view.css').read_text(); css=Path(__file__).with_name('release-3.5.228-linking-view.css').read_text(); assert '`' not in css and '${' not in css
replace(oldmodule,module)
replace(oldcss,css)
replace("      const token = focused?.dataset.linkWorkAction ? {action:focused.dataset.linkWorkAction,side:focused.dataset.side,key:focused.dataset.key} : null;", """      const token = focused?.dataset.linkWorkAction ? {action:focused.dataset.linkWorkAction,side:focused.dataset.side,key:focused.dataset.key,path:focused.dataset.path,id:focused.dataset.id,value:focused.dataset.value} : null;
      const fieldToken = focused?.dataset.linkWorkField ? {field:focused.dataset.linkWorkField,id:focused.dataset.id} : null;
      const groupToken = focused?.hasAttribute('data-link-group') ? {key:focused.getAttribute('data-link-group'),list:focused.closest('[data-jira-grouping]')?.dataset.jiraGrouping} : null;""")
replace("      if (rowToken) [...root.querySelectorAll('[data-link-work-row]')].find(node=>node.dataset.side===rowToken.side && node.dataset.key===rowToken.key)?.focus({preventScroll:true});", """      if (rowToken) [...root.querySelectorAll('[data-link-work-row]')].find(node=>node.dataset.side===rowToken.side && node.dataset.key===rowToken.key)?.focus({preventScroll:true});
      if (fieldToken) [...root.querySelectorAll('[data-link-work-field]')].find(node=>node.dataset.linkWorkField===fieldToken.field && node.dataset.id===fieldToken.id)?.focus({preventScroll:true});
      if (groupToken) [...root.querySelectorAll('[data-link-group]')].find(node=>node.getAttribute('data-link-group')===groupToken.key && node.closest('[data-jira-grouping]')?.dataset.jiraGrouping===groupToken.list)?.focus({preventScroll:true});""")
replace("node.dataset.linkWorkAction===token.action && node.dataset.side===token.side && node.dataset.key===token.key", "node.dataset.linkWorkAction===token.action && node.dataset.side===token.side && node.dataset.key===token.key && node.dataset.path===token.path && node.dataset.id===token.id && node.dataset.value===token.value")
p.write_text(s)
