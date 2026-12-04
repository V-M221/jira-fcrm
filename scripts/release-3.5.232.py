from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
for extension in ("js", "css"):
 old=Path(__file__).with_name(f"release-3.5.231-linking-view.{extension}").read_text()
 new=Path(__file__).with_name(f"release-3.5.232-linking-view.{extension}").read_text()
 assert s.count(old)==1, (extension, s.count(old))
 s=s.replace(old,new)
def replace(old,new):
 global s
 assert s.count(old)==1,(old[:160],s.count(old))
 s=s.replace(old,new)
replace('    const renderIssueTooltip = (title, detail) => {', '    const renderIssueTooltip = (title, detail, epicKey) => {')
replace("""      issueTooltip.replaceChildren(heading, body);
    };
    document.addEventListener('mouseover', (event) => {""", """      const record = epicKey ? epicVisualCache.get(epicKey) : null;
      if (record?.label) {
        const line = document.createElement('div');
        line.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;font-size:11px;color:#dce6f5;';
        const caption = document.createElement('span'); caption.textContent = 'Epic Метка:';
        const badge = document.createElement('span'); badge.textContent = record.label;
        badge.style.cssText = 'display:inline-block;max-width:100%;padding:2px 6px;border-radius:4px;overflow-wrap:anywhere;font-weight:700;';
        const appearance = record.color ? epicColorStyle(record.color) : null;
        badge.style.backgroundColor = appearance?.background || '#34445f';
        badge.style.color = appearance?.color || '#ffffff';
        line.append(caption,badge);
        issueTooltip.replaceChildren(heading,body,line);
      } else issueTooltip.replaceChildren(heading,body);
      if (issueTooltipTarget) {
        const rect=issueTooltipTarget.getBoundingClientRect(), box=issueTooltip.getBoundingClientRect();
        issueTooltip.style.left = Math.max(8,Math.min(rect.left,window.innerWidth-box.width-8)) + 'px';
        const top=rect.bottom+6+box.height <= window.innerHeight-8 ? rect.bottom+6 : rect.top-box.height-6;
        issueTooltip.style.top = Math.max(8,Math.min(top,window.innerHeight-box.height-8)) + 'px';
      }
    };
    document.addEventListener('mouseover', (event) => {""")
replace("      renderIssueTooltip(key + ' · ' + text, 'Загрузка описания…');", "      renderIssueTooltip(key + ' · ' + text, 'Загрузка описания…', key);")
replace("'?fields=summary,description', {credentials:", "'?fields=summary,description,issuetype', {credentials:")
old="""        renderIssueTooltip(key + ' · ' + (issue?.fields?.summary || text), excerpt || 'Описание отсутствует или недоступно');
      });"""
new="""        const refreshTooltip = () => {
          if (issueTooltipTarget === target && issueTooltip) renderIssueTooltip(key + ' · ' + (issue?.fields?.summary || text), excerpt || 'Описание отсутствует или недоступно', key);
        };
        refreshTooltip();
        const visual = epicVisualCache.get(key);
        if (isEpicIssueType(issue?.fields?.issuetype?.name) && (!visual?.label || !visual?.color)) {
          void loadEpicVisualBatch([key]).then(refreshTooltip).catch(()=>{});
        }
      });"""
replace(old,new)
def replace(old,new):
 global s
 assert s.count(old)==1,(old[:160],s.count(old))
 s=s.replace(old,new)
replace("      '[data-action=\"toggle-search-select\"][data-select-id^=\"table-sprint-\"]', '[data-action=\"open-ip-sprint-combo\"]',", "      '[data-action=\"toggle-search-select\"][data-select-id^=\"table-sprint-\"]', '[data-action=\"open-ip-sprint-combo\"]', '[data-action=\"edit-linked-sprint\"]',")
old="""          sprint: `<td style="color:#334155;font-weight:500;"><div class="ozon-ext-cell-singleline ozon-ext-sprint-value" title="${escapeHtml(formatSprintWithStateText(l.sprint || 'Не в спринте'))}"><span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(l.sprint || 'Не в спринте')}</span>${getSprintStateBadgeHtml(l.sprint)}</div></td>`,"""
new="""          sprint: `<td style="color:#334155;font-weight:500;">${/^(OB|OBFRONT)-[0-9]+$/i.test(l.key) ? `<button type="button" class="ozon-ext-cell-singleline ozon-ext-sprint-value ozon-linked-sprint-trigger" data-action="edit-linked-sprint" data-key="${escapeHtml(l.key)}" aria-label="Изменить спринт ${escapeHtml(l.key)}" title="${escapeHtml(formatSprintWithStateText(l.sprint || 'Не в спринте'))}"><span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(l.sprint || 'Не в спринте')}</span>${getSprintStateBadgeHtml(l.sprint)}</button>` : `<div class="ozon-ext-cell-singleline ozon-ext-sprint-value" title="${escapeHtml(formatSprintWithStateText(l.sprint || 'Не в спринте'))}"><span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(l.sprint || 'Не в спринте')}</span>${getSprintStateBadgeHtml(l.sprint)}</div>`}</td>`,"""
replace(old,new)
old="""        const development = developmentDashboard.getState();
        if (development.groups.some(group => group.issues.some(task => task.key === key))) options = development.sprints;
        else {
          const names = await loadSprintsForLinkedIssue({key,sprint:current?.name,component:resolveRealLinkedIssueComponent(issue)});
          options = names.map(name => ({id:sprintIdByName[name],name,state:getSprintStateCode(name)}));
        }"""
new="""        const names = [...new Set((Array.isArray(issue.fields?.components) ? issue.fields.components : []).map(component=>component?.name).filter(Boolean))];
        const components = names.length ? names : ['Без компонента'];
        const lists = await Promise.all(components.map(component=>loadSprintsForLinkedIssue({key,sprint:current?.name,component})));
        options = [...new Set(lists.flat())].map(name => ({id:sprintIdByName[name],name,state:getSprintStateCode(name)}));"""
replace(old,new)
replace("      const outsideDevelopment = developmentDashboard.applyPlanningField(key,kind,option);", "      const outsideDevelopment = developmentDashboard.applyPlanningField(key,kind,option);\n      if (isSprint) linkingDashboard.updateSprint(key,option,fresh.fields);")
old='''<div data-context class="component-editor-context" hidden></div><div class="ozon-sprint-current"><span>' + currentLabel + '</span><strong data-current>—</strong></div><div class="component-editor-search">'''
new='''<div data-context class="component-editor-context" hidden></div>' + (isSprint ? '<div class="ozon-sprint-current"><span>Компонент</span><strong data-current-component><span class="ozon-ext-skeleton" style="width:140px;height:12px"></span></strong></div>' : '') + '<div class="ozon-sprint-current"><span>' + currentLabel + '</span><strong data-current><span class="ozon-ext-skeleton" style="width:120px;height:12px"></span></strong></div><div class="component-editor-search">'''
replace(old,new)
replace("      const currentCell = panel.querySelector('[data-current]');\n      const fields = planningFields();", "      const currentCell = panel.querySelector('[data-current]');\n      const componentCell = panel.querySelector('[data-current-component]');\n      const fields = planningFields();")
replace("      setPending('Читаю поля задачи…');\n      const close =", """      const showLoadingOptions = () => {list.innerHTML = '<div role="status" aria-label="Загрузка вариантов">' + Array.from({length:5},(_,index)=>'<div class="ozon-planning-skeleton-row"><span class="ozon-ext-skeleton" style="width:' + (index%2 ? '58%' : '72%') + ';height:12px"></span></div>').join('') + '</div>';};
      setPending('Читаю поля задачи…'); showLoadingOptions();
      const close =""")
replace("        list.replaceChildren();\n        setPending(searchStatus);\n        try {", "        showLoadingOptions();\n        setPending(searchStatus);\n        try {")
replace("        list.replaceChildren();\n        setPending(searchStatus);\n        timer = setTimeout(loadSearchOptions,220);", "        showLoadingOptions();\n        setPending(searchStatus);\n        timer = setTimeout(loadSearchOptions,220);")
replace("          if (isAssignee && !search.value.trim()) { options = baseOptions(); renderOptions(); }\n          setMessage(error.message,true);", "          if (isAssignee && !search.value.trim()) { options = baseOptions(); renderOptions(); }\n          else list.replaceChildren();\n          setMessage(error.message,true);")
replace("          if (isSprint && isEpicIssueType(issue.fields?.issuetype?.name)) {", """          if (isSprint && componentCell) {
            const components=(Array.isArray(issue.fields?.components) ? issue.fields.components : []).map(component=>component?.name).filter(Boolean);
            componentCell.textContent=components.join(', ') || 'Без компонента';
            componentCell.title=componentCell.textContent;
          }
          if (isSprint && isEpicIssueType(issue.fields?.issuetype?.name)) {""")
replace("            setPending('Загружаем спринты…');\n            const found = await planningSprintOptions", "            setPending('Загружаем спринты…'); showLoadingOptions();\n            const found = await planningSprintOptions")
replace("          if (isSprint && isEpicIssueType(issue.fields?.issuetype?.name)) {\n", "          if (isSprint && isEpicIssueType(issue.fields?.issuetype?.name)) {\n            list.replaceChildren();\n")
replace("        } catch (error) { if (panel.isConnected) setMessage(error.message,true); }", "        } catch (error) { if (panel.isConnected) {list.replaceChildren(); currentCell.textContent='—'; if (componentCell) componentCell.textContent='Недоступен'; setMessage(error.message,true);} }")
def replace(old,new):
 global s
 assert s.count(old)==1,(old[:160],s.count(old))
 s=s.replace(old,new)
replace("""      } else if (confirmed && coverage === 'checked') {
        tone = 'success'; symbol = '✓'; message = label + ': подходит. ' + explanation;""", """      } else if (confirmed && (coverage === 'checked' || !component)) {
        tone = 'success'; symbol = '✓'; message = label + ': подходит. ' + explanation + (coverage === 'partial' && reason ? ' ' + reason : '');""")
replace("""        const recommendation = result.state !== 'unavailable' ? result.items[0] : null;
        if (recommendation && typeof recommendation.title === 'string' && typeof recommendation.reason === 'string') {
          const currentKey = operation === 'component' ? input.componentId : input.themeKey;
          const same = String(recommendation.key) === String(currentKey);
          feedback.dataset.tone = same && result.state === 'checked' ? 'positive' : 'warning';""", """        const recommendation = result.state !== 'unavailable' ? result.items[0] : null;
        let confirmedTheme = false;
        if (recommendation && typeof recommendation.title === 'string' && typeof recommendation.reason === 'string') {
          const currentKey = operation === 'component' ? input.componentId : input.themeKey;
          const same = Boolean(currentKey) && String(recommendation.key) === String(currentKey);
          confirmedTheme = operation === 'theme' && same && result.state === 'partial';
          feedback.dataset.tone = same && (result.state === 'checked' || confirmedTheme) ? 'positive' : 'warning';""")
replace("        button.hidden = result.state === 'checked';", "        button.hidden = result.state === 'checked' || confirmedTheme;")
p.write_text(s)
