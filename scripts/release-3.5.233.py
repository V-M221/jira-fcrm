from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
for extension in ("js", "css"):
 old=Path(__file__).with_name(f"release-3.5.232-linking-view.{extension}").read_text()
 new=Path(__file__).with_name(f"release-3.5.233-linking-view.{extension}").read_text()
 assert s.count(old)==1, (extension, s.count(old))
 s=s.replace(old,new)
def replace(old,new):
 global s
 assert s.count(old)==1, (old[:120],s.count(old))
 s=s.replace(old,new)
replace("  function renderStructure() {", """  function getLinkingSprintSource(trigger) {
    if (activeDashboardView !== 'linking' || trigger?.getAttribute('data-action') !== 'edit-linked-sprint') return null;
    const panel = trigger.closest('.ozon-link-dashboard .ozon-link-panel');
    const side = panel?.classList.contains('ozon-link-panel-left') ? 'left' : panel?.classList.contains('ozon-link-panel-right') ? 'right' : '';
    if (!side) return null;
    return {side, row:trigger.closest('tr[data-details-row]')?.getAttribute('data-details-row') || '', key:trigger.getAttribute('data-key') || ''};
  }
  function restoreLinkingSprintSource(source) {
    if (!source || activeDashboardView !== 'linking') return false;
    const panel = document.querySelector('#ozon-structure-root .ozon-link-dashboard .ozon-link-panel-' + source.side);
    if (!panel) return false;
    const row = source.row && [...panel.querySelectorAll('tr[data-details-row]')].find(item => item.getAttribute('data-details-row') === source.row);
    const button = row && [...row.querySelectorAll('[data-action="edit-linked-sprint"]')].find(item => item.getAttribute('data-key') === source.key);
    if (button && !button.disabled) {
      button.focus();
      if (document.activeElement === button) return true;
    }
    const search = panel.querySelector('[data-link-work-action="query"][data-side="' + source.side + '"]');
    const heading = panel.querySelector('h2');
    for (const fallback of [search,heading,panel]) {
      if (!fallback || fallback.disabled || !fallback.isConnected) continue;
      if (fallback !== search) {
        if (!fallback.hasAttribute('tabindex')) fallback.setAttribute('tabindex','-1');
        fallback.setAttribute('data-link-sprint-fallback', source.side);
      }
      fallback.focus();
      if (document.activeElement === fallback) return true;
    }
    return false;
  }

  function renderStructure() {""")
replace("""      const focused = root.contains(document.activeElement) ? document.activeElement : null;
      const token = focused?.dataset.linkWorkAction""", """      const focused = root.contains(document.activeElement) ? document.activeElement : null;
      const sprintToken = focused ? getLinkingSprintSource(focused) : null;
      const sprintFallback = focused?.getAttribute('data-link-sprint-fallback') || '';
      const token = focused?.dataset.linkWorkAction""")
replace("""      restoreAllScrollPositions(sidebarScroll);
      restoreDetailsFocus();
      positionSidebarPickers(root);
      return;
    }

    if (activeDashboardView === 'report')""", """      restoreAllScrollPositions(sidebarScroll);
      restoreDetailsFocus();
      if (sprintToken) restoreLinkingSprintSource(sprintToken);
      else if (/^(left|right)$/.test(sprintFallback)) restoreLinkingSprintSource({side:sprintFallback,row:'',key:''});
      positionSidebarPickers(root);
      return;
    }

    if (activeDashboardView === 'report')""")
replace("""      const isSprint = kind === 'sprint';
      const isAssignee = kind === 'assignee';
      const reportAction = trigger?.getAttribute('data-report-action');""", """      const isSprint = kind === 'sprint';
      const isAssignee = kind === 'assignee';
      const linkingSource = isSprint ? getLinkingSprintSource(trigger) : null;
      const reportAction = trigger?.getAttribute('data-report-action');""")
replace("""        if (planningEditor === panel) planningEditor = null;
        if (restoreFocus && trigger?.isConnected) trigger.focus({preventScroll:true});""", """        if (planningEditor === panel) planningEditor = null;
        if (restoreFocus) {
          if (linkingSource) restoreLinkingSprintSource(linkingSource);
          else if (trigger?.isConnected) trigger.focus({preventScroll:true});
        }""")
replace("""          close(false);
          renderStructure();
          showSaveToast(notice);
          if (reportAction && activeDashboardView === 'report')""", """          close(false);
          renderStructure();
          showSaveToast(notice);
          if (linkingSource) restoreLinkingSprintSource(linkingSource);
          if (reportAction && activeDashboardView === 'report')""")
replace("      const token = focused?.dataset.linkWorkAction ? {action:focused.dataset.linkWorkAction,side:focused.dataset.side,key:focused.dataset.key,path:focused.dataset.path,id:focused.dataset.id,value:focused.dataset.value} : null;", "      const token = focused?.dataset.linkWorkAction ? {action:focused.dataset.linkWorkAction,side:focused.dataset.side,key:focused.dataset.key,path:focused.dataset.path,id:focused.dataset.id,value:focused.dataset.value,row:focused.closest('tr[data-details-row]')?.getAttribute('data-details-row') || ''} : null;")
replace("      const rowToken = focused?.hasAttribute('data-link-work-row') ? {side:focused.dataset.side,key:focused.dataset.key} : null;", """      const rowToken = focused?.hasAttribute('data-link-work-row') ? {side:focused.dataset.side,key:focused.dataset.key,row:focused.getAttribute('data-details-row') || ''} : null;
      const tooltipToken = focused?.hasAttribute('data-link-tooltip') ? {kind:focused.getAttribute('data-link-tooltip'),row:focused.closest('tr[data-details-row]')?.getAttribute('data-details-row') || '',side:focused.closest('.ozon-link-panel-left') ? 'left' : 'right'} : null;""")
replace("      if (rowToken) [...root.querySelectorAll('[data-link-work-row]')].find(node=>node.dataset.side===rowToken.side && node.dataset.key===rowToken.key)?.focus({preventScroll:true});", """      if (rowToken) [...root.querySelectorAll('[data-link-work-row]')].find(node=>node.dataset.side===rowToken.side && node.dataset.key===rowToken.key && (!rowToken.row || node.getAttribute('data-details-row')===rowToken.row))?.focus({preventScroll:true});
      if (tooltipToken) {
        const row=[...root.querySelectorAll('tr[data-details-row]')].find(item=>item.getAttribute('data-details-row') === tooltipToken.row);
        const item=row && [...row.querySelectorAll('[data-link-tooltip]')].find(node=>node.getAttribute('data-link-tooltip') === tooltipToken.kind);
        if (item) item.focus({preventScroll:true});
        else restoreLinkingSprintSource({side:tooltipToken.side,row:'',key:''});
      }""")
replace("node.dataset.path===token.path && node.dataset.id===token.id && node.dataset.value===token.value);", "node.dataset.path===token.path && node.dataset.id===token.id && node.dataset.value===token.value && (!token.row || node.closest('tr[data-details-row]')?.getAttribute('data-details-row')===token.row));")
def replace(old,new):
 global s
 assert s.count(old)==1,(old[:150],s.count(old))
 s=s.replace(old,new)
replace("""          } finally { batch.forEach(key => epicVisualInFlight.delete(key)); }""", """          } finally {
            batch.forEach(key => epicVisualInFlight.delete(key));
            document.dispatchEvent(new CustomEvent('ozon-epic-visual-updated',{detail:{keys:batch}}));
          }""")
replace("""    let issueTooltip = null;
    let issueTooltipTitles = [];""", """    let issueTooltip = null;
    let issueTooltipTitles = [];
    let issueTooltipVisualUpdate = null;
    document.addEventListener('ozon-epic-visual-updated', event => {
      if (issueTooltipVisualUpdate && event.detail?.keys?.includes(issueTooltipVisualUpdate.key)) issueTooltipVisualUpdate.refresh();
    });""")
replace("""      issueTooltipTarget = target;
      if (!issueTooltip)""", """      issueTooltipTarget = target;
      issueTooltipVisualUpdate = null;
      if (!issueTooltip)""")
replace("""        const visual = epicVisualCache.get(key);
        if (isEpicIssueType(issue?.fields?.issuetype?.name) && (!visual?.label || !visual?.color)) {
          void loadEpicVisualBatch([key]).then(refreshTooltip).catch(()=>{});
        }""", """        if (isEpicIssueType(issue?.fields?.issuetype?.name)) {
          issueTooltipVisualUpdate={key,refresh:refreshTooltip};
          requestEpicVisuals([key]);
        }""")
replace("""issueTooltipTitles = []; issueTooltipTarget = null; issueTooltip?.remove(); issueTooltip = null;""", """issueTooltipTitles = []; issueTooltipTarget = null; issueTooltipVisualUpdate = null; issueTooltip?.remove(); issueTooltip = null;""")
p.write_text(s)
