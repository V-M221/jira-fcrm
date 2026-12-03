from pathlib import Path
import sys
p=Path(sys.argv[1])
s=p.read_text()
def replace(old,new,count=1):
 global s
 n=s.count(old)
 if n!=count: raise Exception(f'expected {count}, found {n}: {old[:140]}')
 s=s.replace(old,new)
css=r'''      styleEl.textContent += `
.ozon-epic-visual[hidden] {display:none!important}
.ozon-epic-visual {display:inline-flex;align-items:center;vertical-align:middle;box-sizing:border-box;min-width:0;max-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:16px;border-radius:4px;padding:0 5px;font-size:10px;font-weight:600;background:#e8edf5;color:#42526e;pointer-events:none;flex:none}
.ozon-epic-visual.is-swatch {width:12px;height:12px;padding:0;border-radius:3px}
.ozon-planning-option-key .ozon-epic-visual {max-width:175px;margin:0 2px}
.ozon-sprint-state-icon {display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;flex:0 0 16px;width:16px;height:16px;border-radius:50%;color:#52657e;background:#e6edf5}
.ozon-sprint-state-icon[data-sprint-state="active"] {color:#16803c;background:#dcf7e6}
.ozon-sprint-state-icon[data-sprint-state="future"] {color:#075ec9;background:#deedff}
.ozon-sprint-state-icon[data-sprint-state="closed"] {color:#66768b;background:#e9edf2}
.ozon-sprint-state-icon svg {display:block;width:12px;height:12px}
`;
'''
replace('      document.head.appendChild(styleEl);',css+'      document.head.appendChild(styleEl);')
replace('    epicName: null,\n    storyPoints: null,','    epicName: null,\n    epicColor: null,\n    storyPoints: null,')
replace("        discoveredFields.epicName = fieldId('gh-epic-label', /^(epic name|epic label|epic метка|метка эпика|название эпика|имя эпика)$/) || discoveredFields.epicName;", "        discoveredFields.epicName = fieldId('gh-epic-label', /^(epic name|epic label|epic метка|метка эпика|название эпика|имя эпика)$/) || discoveredFields.epicName;\n        discoveredFields.epicColor = fieldId('gh-epic-color', /^(epic colou?r|epic цвет|цвет эпика|цвет эпик метки)$/) || discoveredFields.epicColor;")
old='''  function getSprintStateBadgeHtml(sprintName, code = getSprintStateCode(sprintName)) {
    const label = getSprintStateLabelRu(code);
    return label ? renderBadge(escapeHtml(label), code.toLowerCase()) : '';
  }'''
new='''  function sprintStateIcon(state) {
    const key = String(state || '').toLowerCase();
    const icons = {
      active: ['Активный спринт', '<path d="M9 6.5 16 12l-7 5.5z" fill="currentColor" stroke="none"/>'],
      future: ['Будущий спринт', '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3.2 2"/>'],
      closed: ['Прошедший спринт', '<circle cx="12" cy="12" r="8"/><path d="m8.3 12 2.5 2.5 4.9-5"/>'],
      backlog: ['Бэклог', '<path d="M5 6.5h14v11H5zM5 13h4l1.5 2h3l1.5-2h4"/>']
    };
    const entry = icons[key];
    return entry ? '<span class="ozon-sprint-state-icon" data-sprint-state="' + key + '" role="img" title="' + entry[0] + '" aria-label="' + entry[0] + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + entry[1] + '</svg></span>' : '';
  }
  function getSprintStateBadgeHtml(sprintName, code = getSprintStateCode(sprintName)) {
    return sprintStateIcon(code);
  }'''
replace(old,new)
replace("badge(stateName(sprint.state), sprint.state)","sprintStateIcon(sprint.state)",2)
replace("badge(stateName(first.sprint.state), first.sprint.state)","sprintStateIcon(first.sprint.state)")
replace("badge(stateName(sp.state), sp.state)","sprintStateIcon(sp.state)")
replace("badge(stateName(item.state), item.state)","sprintStateIcon(item.state)")
replace("renderBadge(node.sprint.state === 'active' ? 'Активный' : node.sprint.state === 'future' ? 'Будущий' : 'Прошедший', node.sprint.state === 'active' ? 'done' : node.sprint.state === 'future' ? 'progress' : 'todo')","sprintStateIcon(node.sprint.state)")
replace("getSprintStateBadgeHtml(name) || renderBadge('Бэклог','todo')","getSprintStateBadgeHtml(name) || sprintStateIcon('backlog')")
replace('getSprintStateBadgeHtml(sprintName) || renderBadge("Бэклог", "todo")','getSprintStateBadgeHtml(sprintName) || sprintStateIcon("backlog")')
# Decorate rows on all dashboards, and on the partial product table update.
replace('      decorateSingleIssueRefresh(root);','      decorateSingleIssueRefresh(root);\n      decorateEpicVisuals(root);',3)
replace('    decorateSingleIssueRefresh(root);\n    animateDashboardSurfaces(root);','    decorateSingleIssueRefresh(root);\n    decorateEpicVisuals(root);\n    animateDashboardSurfaces(root);')
replace('          decorateSingleIssueRefresh(tbody);','          decorateSingleIssueRefresh(tbody);\n          decorateEpicVisuals(tbody);')
# Preserve ordinary text while a real Jira color is being fetched for the editor options.
replace("          const secondaryText = !isSprint && option.id && (!isAssignee || option.id !== option.name) ? '<small class=\"ozon-planning-option-key\">' + escapeHtml([option.id,labelText && labelText !== option.name ? labelText : '',...(option.fields?.components || []).map(component => component.name)].filter(Boolean).join(' · ')) + '</small>' : '';", """          if (!isSprint && !isAssignee && option.id) rememberEpicVisual(option.id, {label:labelText});
          const epicVisual = !isSprint && !isAssignee && option.id ? epicVisualPlaceholder(option.id) : '';
          const componentText = (option.fields?.components || []).map(component => component.name).filter(Boolean).join(' · ');
          const secondaryText = !isSprint && option.id && (!isAssignee || option.id !== option.name) ? '<small class=\"ozon-planning-option-key\">' + escapeHtml(option.id) + (epicVisual ? ' · ' + epicVisual : '') + (componentText ? ' · ' + escapeHtml(componentText) : '') + '</small>' : '';""")
replace("        }).join('') : '<p>Ничего не найдено</p>';\n      }\n\n      const searchStatus", "        }).join('') : '<p>Ничего не найдено</p>';\n        if (!isSprint && !isAssignee) decorateEpicVisuals(list);\n      }\n\n      const searchStatus")
replace("            currentCell.textContent = current.id && current.name !== current.id ? current.id + ' · ' + current.name : current.name;", "            currentCell.textContent = current.id && current.name !== current.id ? current.id + ' · ' + current.name : current.name;\n            if (id) { currentCell.insertAdjacentHTML('beforeend', ' ' + epicVisualPlaceholder(id)); decorateEpicVisuals(currentCell); }")
replace("                currentCell.textContent = current.name === id ? id : id + ' · ' + current.name;", "                currentCell.textContent = current.name === id ? id : id + ' · ' + current.name;\n                currentCell.insertAdjacentHTML('beforeend', ' ' + epicVisualPlaceholder(id)); decorateEpicVisuals(currentCell);")
snippet=Path(__file__).with_name('release-3.5.226-epic-visuals.js').read_text()
marker='  function decorateSingleIssueRefresh(root) {'
replace(marker,snippet+'\n'+marker)
replace("renderBadge(String(sp.state).toLowerCase() === 'active' ? 'Активный' : 'Будущий', String(sp.state).toLowerCase() === 'active' ? 'done' : 'progress')","sprintStateIcon(sp.state)")
replace("    const stateName = (value) => ({ active: 'Активный', future: 'Будущий', closed: 'Прошедший', backlog: 'Бэклог' }[value] || value);\n","")
replace("    const sprintBadge = (status) => status === 'active' ? renderBadge('Активный', 'active') : status === 'closed' ? renderBadge('Закрытый', 'closed') : '';","    const sprintBadge = (status) => sprintStateIcon(status);")
p.write_text(s)
