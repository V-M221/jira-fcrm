from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
for extension in ("js", "css"):
 old=Path(__file__).with_name(f"release-3.5.229-linking-view.{extension}").read_text()
 new=Path(__file__).with_name(f"release-3.5.230-linking-view.{extension}").read_text()
 assert s.count(old)==1, (extension, s.count(old))
 s=s.replace(old,new)
def replace(old,new):
 global s
 assert s.count(old)==1,(old[:150],s.count(old))
 s=s.replace(old,new)
replace("    if (activeDashboardView === 'linking') {\n      const scrolls =", "    if (activeDashboardView === 'linking') {\n      const sidebarScroll = captureAllScrollPositions();\n      const restoreDetailsFocus = saveDetailsFocus();\n      const scrolls =")
replace("      root.innerHTML = renderDashboardNavigation() + linkingDashboard.html();\n      bindDashboardNavigation(root);\n      linkingDashboard.bind(root);", """      root.innerHTML = renderDashboardNavigation() + linkingDashboard.html();
      root.querySelector('.ozon-link-dashboard')?.insertAdjacentHTML('beforeend',taskDetailsSidebar.html());
      bindDashboardNavigation(root);
      linkingDashboard.bind(root);
      taskDetailsSidebar.bind(root);""")
replace("""        if (next && caret && caret[0] != null) try {next.setSelectionRange(caret[0],caret[1]);} catch (_) {}
      }
      return;
    }

    if (activeDashboardView === 'report')""", """        if (next && caret && caret[0] != null) try {next.setSelectionRange(caret[0],caret[1]);} catch (_) {}
      }
      restoreAllScrollPositions(sidebarScroll);
      restoreDetailsFocus();
      positionSidebarPickers(root);
      return;
    }

    if (activeDashboardView === 'report')""")
replace("            syncStrategyIssue(rawIssue);\n            if (forceFromJira)", "            syncStrategyIssue(rawIssue);\n            linkingDashboard.updateIssue(rawIssue);\n            if (forceFromJira)")
replace("        syncStrategyIssue({key:issueKey,fields:{status}});\n        developmentDashboard", "        syncStrategyIssue({key:issueKey,fields:{status}});\n        linkingDashboard.updateIssue({key:issueKey,fields:{status}});\n        developmentDashboard")
p.write_text(s)
