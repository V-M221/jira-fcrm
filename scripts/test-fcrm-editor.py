"""Run against the packaged popup. Intercept every request, including writes."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse,parse_qs
import os,json,zipfile
root=Path(__file__).resolve().parents[1]
archive=zipfile.ZipFile(root/'releases/FCRM-Chrome-3.5.331.zip')
def make(i,name,component='CRM',epic=False):
 return dict(key='FCRM-'+str(i),fields=dict(summary=name,components=[dict(id='1',name=component)],issuetype=dict(name='Epic' if epic else 'Task'),labels=['fcrm_umb_epic'] if epic else [],issuelinks=[],status=dict(name='Анализ',statusCategory=dict(key='indeterminate')),priority=dict(name='High'),description='Исходное описание',customfield_42=0))
items=[make(1,'Обращения',epic=True),make(2,'Пример'),make(3,'Чат',epic=True),make(4,'Диспуты','Другое',True)]
items[0]['fields'].update(customfield_61='Клиенты',customfield_62='ghx-label-4')
items[2]['fields'].update(customfield_20100='OBPROJECT-13060',customfield_61='Переписка',customfield_62={'key':'ghx-label-3'})
dev=make(5,'Разработка');dev['key']='OB-5'
dev['fields'].update(components=[dict(id='21',name='CS'),dict(id='22',name='QA')],sprint=dict(name='CS #76',state='active',id=73,originBoardId=6197),assignee=dict(name='devuser',displayName='Разработчик'),project=dict(key='OB'),customfield_10006='OBPROJECT-13060')
ob=make(60,'Платформа',epic=True);ob['key']='OBPROJECT-13060'
ob['fields'].update(customfield_61='Метка OB',customfield_62='ghx-label-4')
links=dict(inward='Задача проекта',outward='В проекте',name='Hierarchy')
f=items[1]['fields']
web=[]
f.update(description='Длинное описание задачи. '*45,assignee=dict(name='anna',displayName='Анна Р',avatarUrls={'24x24':'/photo'}),customfield_14201=[dict(displayName='Иван И')],reporter=dict(displayName='Ольга С',avatarUrls={'48x48':'/missing'}),customfield_10006='FCRM-1',issuelinks=[dict(id='10',type=links,outwardIssue=dev)])
items[2]['fields']['customfield_10006']='FCRM-1'
db={x['key']:x for x in items+[dev]}
db['FTD-31']=dict(key='FTD-31',fields=dict(project=dict(key='FTD'),summary='Макет',issuelinks=[],issuetype=dict(name='Task')))
writes=[];errors=[];catalog=[];reject_delete=False;simulate_login=False;simulate_delete_loss=False
dev_test=os.getenv('FCRM_DEV_TEST')
retry_pair=[]
def route(r):
 u=urlparse(r.request.url)
 path=u.path;params=parse_qs(u.query)
 def send(data):return r.fulfill(json=data)
 if u.hostname=='mock.test':
  filename=path[1:]
  return r.fulfill(body=archive.read(filename),content_type={'popup.html':'text/html; charset=utf-8','popup.js':'application/javascript; charset=utf-8','styles.css':'text/css'}[filename])
 if path.endswith('/comment'):
  start=int(params['startAt'][0])
  assert params['orderBy']==['-created']
  bodies=['[~anna] Задача возвращена на *доработку*.\nПереведите задачу на проверку.',
          'Вопросы по _{color:#DE350B}добавляем СБП{color}_.\nh1. GROUP_OPERATION_TYPE_C2C_PARTNER\n* Уточнить {color:#DE350B}CREDIT_CARD_SBER_QR{color}\n* [Описание|https://example.org/doc]',
          '<img src=x onerror=alert(1)>\n{code}*текст*{code}\n||Код||Тип||\n|1|СБП|']
  return send(dict(total=21,startAt=start,comments=[dict(id=i,author=dict(displayName='Анна Романова',avatarUrls={'48x48':'/large-avatar'} if i%3==0 else {'24x24':'/missing'} if i%3==1 else {}),created='2026-12-10T12:00:00Z',body=bodies[i] if i<len(bodies) else 'Сообщение '+str(i)) for i in range(start,min(21,start+int(params['maxResults'][0])))]))
 if path=='/large-avatar':return r.fulfill(content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#287be0"/><circle cx="600" cy="425" r="220" fill="white"/><circle cx="600" cy="1160" r="465" fill="white"/></svg>')
 if path=='/photo':return r.fulfill(content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>')
 if path=='/missing':return r.fulfill(status=404)
 if dev_test:
  if path.endswith('/components') and not '/FCRM/' in path:return send([dict(id='13',name='CS'),dict(id='14',name='bank crm'),dict(id='15',name='Old',archived=True)])
  if path=='/rest/api/2/issue' and r.request.method=='POST':
   value=r.request.post_data_json['fields']
   project=value['project']['key']
   assert project in ['OB','OBFRONT','FTD'] and value['issuetype']['id']=='3'
   assert value['components'][0]['id']==('14' if project=='FTD' else '13')
   writes.append((path,value))
   new=project+'-81'
   db[new]=dict(key=new,fields={**value,'issuelinks':[],'issuetype':{'name':'Задача'},'priority':{'name':'High'},'components':[dict(id='14',name='bank crm') if project=='FTD' else dict(id='13',name='CS')],'status':{'name':'Открыт'}})
   return send(dict(key=new))
  if path.endswith('issueLink') and r.request.method=='POST':
   data=r.request.post_data_json
   assert data['inwardIssue']['key']=='FCRM-2' and data['type']['name']=='Hierarchy'
   new=data['outwardIssue']['key']
   if new=='OBFRONT-81' and not retry_pair:
    retry_pair.append(new);return r.fulfill(status=403,json={'errorMessages':['Отказ Jira']})
   f['issuelinks'].append(dict(id=str(120+len(writes)),type=links,outwardIssue=db[new]))
   if new=='FTD-81':return r.abort('failed')
   return r.fulfill(status=204)
 if path.endswith('/project/FCRM/components'):return send([dict(id='1',name='CRM',archived=False),dict(id='3',name='Архив',archived=True),dict(id='4',name='Удалён',deleted=True)])
 if path.endswith('/issuetypes/2'):return send(dict(values=[dict(fieldId=x) for x in ('summary','description','components')]))
 if '/createmeta/' in path:return send(dict(values=[dict(id=str(i),name=n) for i,n in zip([1,3,2,4,5,6],['История','Задача','Ошибка','Улучшение','Epic','Заявка'])]))
 if '/remotelink' in path:
  if r.request.method=='GET':return send(web)
  if r.request.method!='POST':web.clear()
  if r.request.method!='DELETE':web.append(dict(id=29,**r.request.post_data_json))
  return r.fulfill(status=204)
 if r.request.method in ('PUT','POST','DELETE'):
  body=r.request.post_data_json or {}
  writes.append((path,body))
  if path=='/rest/api/2/issue':
   db['FCRM-99']=make(99,body['fields']['summary'])
   db['FCRM-99']['fields'].update(body['fields'],customfield_10006=None)
   db['FCRM-99']['fields']['issuetype']['name']='Ошибка'
   return send(dict(key='FCRM-99'))
  if path.endswith('/FCRM-2'):
   if body.get('fields',{}).get('summary')=='Ошибка':return r.fulfill(status=400,json={'errors':{'summary':'Недопустимое название'}})
   if 'update' in body:
    for change in body['update']['labels']:
     if 'add' in change:f['labels'].append(change['add'])
     else:f['labels'].remove(change['remove'])
    return r.fulfill(status=204)
   f.update(body['fields'])
   if 'issuetype' in body['fields']:f['issuetype']['name']='Ошибка'
   for c in f['components']:c.setdefault('name','CRM' if c['id']=='1' else 'Новый')
  elif path.endswith('issueLink'):
   target=body['inwardIssue']['key']
   if target=='FCRM-4' and body['outwardIssue']['key']=='FCRM-99':
    db[target]['fields']['issuelinks'].append(dict(type=links,id=str(len(writes)),outwardIssue=dict(key='FCRM-99')))
    db['FCRM-99']['fields']['issuelinks'].append(dict(type=links,id=str(len(writes)),inwardIssue=dict(key=target)))
    return r.fulfill(status=204)
   if target=='FCRM-99':
    other=body['outwardIssue']['key']
    db[target]['fields']['issuelinks'].append(dict(type=links,id=str(len(writes)),outwardIssue=dict(key=other)))
    db[other]['fields']['issuelinks'].append(dict(type=links,id=str(len(writes)),inwardIssue=dict(key=target)))
    return r.fulfill(status=204)
   if target=='FCRM-2':
    f['issuelinks'].append(dict(id='88',type=links,outwardIssue=body['outwardIssue']))
    return r.fulfill(status=204)
   assert body['outwardIssue']['key']=='FCRM-2'
   if simulate_login:return r.fulfill(status=200,content_type='text/html',body='<html>Login</html>')
   f['issuelinks'].append(dict(id=str(100+len(writes)),type=links,inwardIssue=dict(key=target)))
   if target=='FCRM-4':return r.fulfill(status=201,content_type='text/html',body='')
   if target=='FCRM-1':return r.abort('failed')
  elif '/issueLink/' in path and reject_delete:return r.fulfill(status=403,json={'errorMessages':['Отказ Jira']})
  elif '/issueLink/' in path:
   f['issuelinks']=[x for x in f['issuelinks'] if x['id']!=path.split('/')[-1]]
   if simulate_delete_loss:return r.abort('failed')
  return r.fulfill(status=204)
 if path.endswith('/suggestions'):return send(dict(results=[dict(value='suggested')]))
 if path.endswith('/field'):return send(([dict(id='customfield_10006',name='Epic Link')] if 'FCRM-99' in db else [])+[dict(id='customfield_61',schema=dict(custom='jira:gh-epic-label')),dict(id='customfield_62',name='Цвет эпика'),dict(id='customfield_42',name='Story Points'),dict(id='customfield_50',name='Owner')])
 if path.endswith('/issueLinkType'):return send(dict(issueLinkTypes=[links]))
 if path.endswith('/transitions'):return send(dict(transitions=[dict(id='12',name='В работу')]))
 if path.endswith('/editmeta'):return send(dict(fields=dict(priority=dict(allowedValues=[dict(name='High'),dict(name='Low')]),issuetype=dict(allowedValues=[dict(id="2",name="Ошибка")]),components=dict(allowedValues=[dict(id='1',name='CRM'),dict(id='2',name='Новый')]))))
 if path.endswith('/OPS-22'):return send(dict(key='OPS-22',fields=make(22,'OPS')['fields']))
 if '/issue/' in path:return send(db[path.split('/')[-1]])
 if '/user/' in path:return send([dict(name='anna',displayName='Анна Романова',avatarUrls={'32x32':'/photo'}),dict(name='anna2',displayName='Анна Белова',avatarUrls={'48x48':'/missing'}),dict(name='anna3',displayName='Анна Котова')])
 if path.endswith('/picker'):return send(dict(suggestions=[dict(id=72,name='CS #77',stateKey='FUTURE'),dict(id=71,name='CS #75',stateKey='CLOSED')]))
 if path.endswith('/board'):return send(dict(values=[dict(id=22,name='QA'),dict(id=23,name='LK_PFM')],isLast=True))
 if path.endswith('/6197/sprint'):
  assert params['state']==['active,future']
  return send(dict(values=[dict(id=73,name='CS #76',state='active',originBoardId=6197),dict(id=72,name='CS #77',state='future',originBoardId=6197),dict(id=71,name='CS #75',state='closed',originBoardId=6197),dict(id=78,name='Analytics 47-48',state='active',originBoardId=111)],isLast=True))
 if path.endswith('/23/sprint'):return send(dict(values=[dict(id=120,name='LK #45',state='active',originBoardId=23)],isLast=True))
 if path.endswith('/sprint'):return send(dict(values=[dict(id=30,name='Тест',state='active')],isLast=True))
 if path.endswith('/search'):
  query=params['jql'][0]
  if os.getenv('FCRM_MIXED') and 'labels = fcrm_umb_epic ORDER BY key ASC' in query and params.get('fields')==['summary,status,components,description']:return r.fulfill(status=503,json={})
  if dev_test and query.startswith('key in ('):
   selected=[db[x] for x in query[8:-1].split(',') if x in db]
   return send(dict(issues=selected,total=len(selected)))
  if 'OPS-22' in query and 'issuelinks' not in params.get('fields',[''])[0]:
   return send(dict(issues=[dict(key='OPS-22',fields=dict(summary='Внешняя',components=[dict(name='Контакт')],sprint=dict(id=444,name='Релиз 44',state='active')))],total=1))
  if 'OBPROJECT-13060' in query or 'project = OBPROJECT' in query:return send(dict(issues=[ob],total=1))
  if query.startswith('project = FCRM AND (') and 'ORDER BY' not in query and 'Sprint' not in query and 'sprint' not in query:return send(dict(issues=[],total=0))
  if 'labels = ' in query and 'ORDER BY key' in query:catalog.append(query)
  values=[dev] if 'OB-5' in query else [items[0],items[2],items[3]] if 'labels = ' in query or 'issuetype = Epic' in query else items
  return send(dict(issues=values,total=len(values)))
 return send(dict(issues=[],total=0))
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport={'width':1450,'height':800})
 page.set_default_timeout(4000)
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.route('**/*',route)
 page.add_init_script("""window.calls=[];window.chrome=window.chrome||{};window.chrome.runtime={sendMessage(m,cb){
 if(m.mode==='design')return cb({ok:true,text:'<ftd_summary>Дизайн</ftd_summary><ftd_description>'+(m.clarification?.reply||'Текст')+'</ftd_description>'});
 if(window.slow&&m.mode==='search_fcrm')return setTimeout(()=>cb({ok:true,text:JSON.stringify({items:[]})}),900);
 if(m.mode==='search_fcrm'&&window.duplicateQueue){
   window.searchCount++;
   return cb({ok:true,text:JSON.stringify(window.duplicateQueue.shift())});
 }
 if(m.mode==='search_fcrm')return cb({ok:true,text:JSON.stringify({items:[{key:'FCRM-42',title:'Пример дубля',summary:'Раз. Два. Три. Лишнее.',reason:'Ошибка совпадает. Тот же сценарий.',confidence:'high',kind:'duplicate'}]})});
 if(m.type==='o3ds:related-discussions'&&m.channel){
  (window.channelsSeen??=[]).push(m.channel);
  if(window.slow&&channelsSeen.length===1)return setTimeout(()=>cb({ok:true,state:'unavailable',reason:'Сбой канала',items:[]}),700);
  if(window.slow&&channelsSeen.length===2)return setTimeout(()=>cb({ok:true,state:'checked',items:[{url:'https://chatzone.o3t.ru/ozon/pl/'+ 'b'.repeat(26),title:'Запрос',channel:'bank-crm-dev',summary:'Обсудили ошибку.',reason:'Тот же сценарий.',confidence:'medium'}]}),850);
  return cb({ok:true,state:'partial',additional:['crmcs','case-study'].map((channel,i)=>({channel,url:'https://chatzone.o3t.ru/ozon/pl/'+('cd'[i]).repeat(26),title:'Результат '+channel,summary:'Сходный сценарий.',reason:'Та же ошибка.',flags:['Другой канал','Нет сообщения с подтверждённой датой']})),items:[{url:'https://chatzone.o3t.ru/ozon/pl/'+ 'b'.repeat(26),title:'Запрос',channel:'crmcs',summary:'Обсудили ошибку.',reason:'Тот же сценарий. Совпадает объект.',confidence:'medium'}]});
 }
 if(m.mode==='thread'&&window.chatError){
  window.chatError=false;
  return setTimeout(()=>cb({ok:false,errorCode:'CHATZONE_FORBIDDEN',error:'chatZone · ссылка №1. Нет доступа к сообщению (403). Проверьте доступ к каналу.'}),1200);
 }
 if(m.mode==="thread")window.lastThread=JSON.parse(m.approvedDescription);
 if(m.type==='fcrm:summarize')return setTimeout(()=>cb({ok:true,summary:'Первое. Второе. Третье.',people:['Иван Орлов']}),650);
 calls.push(m.mode||m.operation||m.type);
 if(m.type==='o3ds:related-discussions'&&m.hours){
   const make=c=>({id:c.repeat(26),url:'https://chatzone.o3t.ru/ozon/pl/'+c.repeat(26),summary:'Тред '+c,title:'Тред '+c,confidence:'medium'});
   const old=make('b');old.evidence=[{id:old.id,url:old.url,date:'2026-12-11T09:11:12Z'}];
   return setTimeout(()=>cb({ok:true,state:'partial',items:window.onlyOld?[]:[make('a')],additional:[old],nextHours:48}),450);
 }
 if(m.type==='o3ds:draft-advice'&&m.operation==='component')return cb({ok:true,state:'checked',items:[{key:'1',title:'CRM',reason:'Подходит по описанию'}]});
 if(m.type==='o3ds:draft-advice'&&m.operation==='theme')return cb({ok:true,state:'partial',items:[{key:'FCRM-4',title:'Диспуты',reason:'Задача про спор'}]});
 if(m.operation==='duplicates' && document.querySelector('[data-thread-early-duplicates]:not([hidden])')){
  (window.autoChecks??=[]).push(m);
  return setTimeout(()=>cb({ok:true,state:'checked',checked:2,items:[{key:'FCRM-3337',confidence:'high',title:'Совпадение по описанию',reason:'Та же причина'}]}),450);
 }
 if(m.operation==='duplicates')return cb({ok:true,state:'checked',checked:1,items:[{key:'FCRM-2',title:'Пример',reason:'Похожая задача'}]});
 cb({ok:true,canRun:true,items:[{title:'Ответ'}],text:JSON.stringify({status:'draft',summary:window.lastThread?.relationsChanged?'Уточнённая задача':'Новая задача',description:'Описание',sourceIssues:[{key:'OB-5',title:'Разработка'}],links:[{key:'FTD-31',title:'Макет',kind:'development'}],duplicates:[{key:'FCRM-2',title:'Пример',reason:'Похожая задача'}],duplicateSearch:'checked',items:[{title:'Ответ'}]})})
 }}""")
 page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})")
 page.goto('https://mock.test/popup.html#fcrm')
 h=page.locator('.fc-work')
 h.locator('[data-start-scope=current]').click()
 d=h.locator('.fc-editor[open]').last
 def op(a):d.locator('[data-op="'+a+'"]').first.click()
 def field(id):d.locator('[data-op=field][data-id='+id+']').click()
 def cell(id,key='FCRM-2'):
  h.locator('[data-cell='+id+'][data-issue="'+key+'"]').first.click()
 def select(val):
  d.locator('.obi-compact-select-trigger').click()
  d.locator('[role=option][data-value="'+val+'"]').click()
 def save(side=False):
  op('save')
  if side:d.locator('.fc-title').wait_for()
  else:d.wait_for(state='detached')
 h.locator('tbody [data-toggle]').first.wait_for()
 if dev_test:
  h.locator('[data-development]').click()
  h.locator('[data-details=FCRM-2]').first.click()
  parent=h.locator('.fc-details')
  parent.locator('.fc-links h3').wait_for()
  assert parent.locator('.fc-links [data-ai]').count()==0
  for size in [1150,760,460]:
   parent.evaluate('(el,w)=>el.style.width=w+"px"',size)
   page.wait_for_timeout(200)
   assert parent.locator('.fc-list').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
   if size==1150:
    for group in [['type','component','owner','author'],['priority','epic','ob','customer']]:
     left=[parent.locator('[data-attr='+field+'] .fc-value').bounding_box()['x'] for field in group]
     assert max(left)-min(left)<1,left
    parent.screenshot(path='fields327.png')
  parent.evaluate('el=>el.style.width="1150px"')
  parent.locator('[data-id=OB][data-op=development]').click()
  page.keyboard.press('Escape')
  h.locator('.fc-development').wait_for(state='detached')
  assert parent.is_visible()
  for project in ['OB','OBFRONT','FTD']:
   parent.locator('[data-id='+project+'][data-op=development]').click()
   form=h.locator('.fc-development')
   form.locator('[data-options] label').first.wait_for()
   assert form.locator('[data-options] label').count()==2
   if project=='FTD':
    form.locator('[data-ai-draft]').click()
    form.locator('[data-follow] textarea').fill('Новая версия')
    form.locator('[data-ai-draft]').click()
    assert form.locator('[data-body]').input_value()=='Новая версия'
    form.screenshot(path='design327.png')
   else:
    form.locator('[data-name]').fill('Задача '+project)
    form.locator('[data-body]').fill('Описание')
    form.locator('input[type=search]').fill('CS')
    form.locator('input[value="13"]').check()
   form.locator('[data-save]').click()
   if project=='OBFRONT':
    form.get_by_text('Повторить привязку').click()
   form.wait_for(state='detached')
   parent.locator('[data-peer="'+project+'-81"]').wait_for()
   assert len(writes)==['OB','OBFRONT','FTD'].index(project)+1
  page.set_viewport_size(dict(width=1450,height=1220))
  parent.locator('[data-peer=FTD-81]').get_by_text('bank crm',exact=True).wait_for()
  parent.locator('.fc-links').screenshot(path='links327.png')
  page.evaluate("document.documentElement.setAttribute('data-ozon-fcrm-theme','dark')")
  parent.locator('.fc-links').screenshot(path='links-dark327.png')
  assert len(page.context.pages)==1 and not errors,errors
  print('Development tasks OK')
  b.close()
  raise SystemExit
 h.locator('[data-settings]').click()
 h.locator('[data-tab=fields]').click()
 group=h.locator('[data-field-row=epic]')
 assert group.locator('[data-epic-part=key]').is_checked()
 for part in ['title','label','status']:group.locator('[data-epic-part='+part+']').check()
 h.locator('[data-field-row=labels] input[type=checkbox]').first.check()
 h.locator('[data-apply]').click()
 h.locator('[data-development]').click()
 cell('labels')
 d.locator('.fc-tag-form input').fill('sug')
 d.locator('.ozon-label-suggestions [role=option]').first.wait_for()
 d.locator('.fc-tag-form input').press('ArrowDown')
 d.locator('.fc-tag-form input').press('Enter')
 d.locator('[data-remove-label=suggested]').click()
 d.locator('[data-remove-label=suggested]').wait_for(state='detached')
 op('close')
 partcell=h.locator('[data-cell=epic][data-issue=FCRM-2]')
 assert h.locator('[data-cell=epic][data-issue=OB-5] .fc-epic-label').first.inner_text()=='Метка OB'
 cell('epic','OB-5')
 assert 'Метка OB' in d.locator('.fc-current-epic').inner_text()
 op('close')
 assert partcell.locator('.fc-epic-key').inner_text()=='FCRM-1'
 assert partcell.locator('.fc-epic-name').inner_text()=='Обращения'
 assert partcell.locator('em').inner_text()=='Анализ'
 badge=partcell.locator('.fc-epic-label')
 assert badge.inner_text()=='Клиенты'
 assert badge.evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(7, 71, 166)'
 cell('status')
 d.locator('[data-op=transition]').first.wait_for()
 assert not d.locator('select,[data-op=save]').count()
 op('transition');d.wait_for(state='detached')
 assert writes[-1][1]=={'transition':{'id':'12'}}
 cell('epic')
 assert 'FCRM-1' in d.locator('.fc-current-epic').inner_text()
 assert d.locator('.fc-results label').count()>=2
 d.locator('input[type=search]').fill('https://jit.o3.ru/browse/FCRM-3')
 assert d.locator('.fc-results label').count()==1
 d.locator('input[type=search]').fill('Чат');d.locator('.fc-results label').first.click();save()
 assert f['customfield_10006']=='FCRM-3'
 assert partcell.locator('.fc-epic-name').inner_text()=='Чат'
 assert badge.inner_text()=='Переписка'
 assert badge.evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(255, 196, 0)'
 cell('epic')
 assert d.evaluate('e=>e.offsetHeight>=innerHeight-2 && e.offsetWidth>500')
 d.get_by_text('Снять назначение').click();save()
 assert f['customfield_10006'] is None
 cell('epic');d.locator('input[type=search]').fill('FCRM-3');d.locator('.fc-results label').first.click();save()
 details=h.locator('[data-details=FCRM-2]').first
 page.mouse.move(2,2);page.wait_for_timeout(180)
 base=details.evaluate('e=>getComputedStyle(e).backgroundColor')
 details.hover();page.wait_for_timeout(180)
 assert details.evaluate('e=>getComputedStyle(e).backgroundColor')!=base
 page.evaluate('calls.length=0')
 before_checks=len(writes)
 details.click()
 d.locator('.fc-title').wait_for()
 page.wait_for_function("document.querySelector('[data-check=theme][data-state=suggest]') && document.querySelector('[data-check=component][data-state=ok]')")
 assert page.evaluate("calls.filter(v=>v==='theme'||v==='component').sort()")==['component','theme']
 assert len(writes)==before_checks
 assert 'Подходит' in d.locator('[data-attr=component] [data-check]').inner_text()
 badge_ai=d.locator('[data-attr=theme] [data-check]')
 assert badge_ai.inner_text()=='Не подходит'
 assert 'частично' not in d.locator('[data-attr=component]').inner_text()
 for attr in ['theme','component']:
  value=d.locator('[data-attr='+attr+'] [data-op=field]')
  badge=d.locator('[data-check='+attr+']')
  original=value.inner_text()
  value.evaluate("e=>e.textContent='FCRM-3148 · [Компенсации] Тематика: Денежные компенсации и корректировки'")
  assert value.evaluate('e=>e.clientHeight>32 && e.scrollHeight<=e.clientHeight+1 && e.scrollWidth<=e.clientWidth+1')
  assert abs(value.bounding_box()['y']-badge.bounding_box()['y'])<4
  assert badge.evaluate('e=>e.previousElementSibling.getBoundingClientRect().right<=e.getBoundingClientRect().left')
  assert badge.evaluate('e=>e.scrollWidth<=e.clientWidth')
  value.evaluate('(e,text)=>e.textContent=text',original)
 badge_ai.click()
 assert 'Задача про спор' in d.locator('[data-attr=theme] .fc-advice-note').inner_text()
 badge_ai.click()
 assert h.locator('tr.fc-current').count()
 assert d.locator('summary').all_text_contents()[:3]==['Основное','Планирование','Участники']
 assert d.locator('summary').all_text_contents()[5:8]==['Задача проекта · 0','В проекте · 1','Другие связи · 0']
 assert d.locator('.fc-person').count()==3
 d.locator('.fc-person img[src$="/photo"]').wait_for()
 d.locator('.fc-person img[src$="/missing"]').wait_for(state='detached')
 assert d.locator('.fc-person .fc-avatar').all_text_contents()==['АР','ИИ','ОС']
 assert not d.locator('.fc-short').count()
 d.locator('summary [data-id=description]').click()
 d.locator('textarea').wait_for();op('back')
 d.locator('.fc-description').dblclick()
 d.locator('textarea').wait_for();op('back')
 assert d.evaluate('e=>e.offsetWidth')==760
 assert abs(d.locator('[data-op=transition]').first.bounding_box()['y']-d.locator('[data-op=field][data-id=status]').bounding_box()['y'])<6
 assert d.locator('h4').first.inner_text()=='OB · 1'
 assert 'Платформа' in d.locator('[data-ob-card]').inner_text()
 assert d.locator('[data-attr=theme]').bounding_box()['x']<d.locator('[data-attr=ob]').bounding_box()['x']
 d.locator('.fc-list').evaluate('e=>e.scrollTop=0');page.wait_for_timeout(120)
 for source,routeText in [('theme','FCRM-2 → FCRM-3'),('ob','FCRM-3 → OBPROJECT-13060')]:
  d.locator('[data-help='+source+']').click()
  assert d.locator('.fc-field-tip:popover-open').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
  assert routeText in d.locator('.fc-field-tip:popover-open').inner_text()
  page.mouse.move(10,10)
 assert d.locator('.fc-user-login [data-login=anna] svg').count()==1
 assert d.locator('[data-peer=OB-5] [data-field=priority] .ozon-priority-icon svg').first.is_visible()
 assert d.locator('[data-peer=OB-5] [data-field=points]').first.inner_text()=='0 SP'
 field('epic');d.locator('.fc-results label').first.wait_for()
 assert d.evaluate('e=>e.getBoundingClientRect().right===innerWidth && e.querySelector(".fc-results").scrollWidth<=e.querySelector(".fc-results").clientWidth')
 op('close');d.locator('.fc-title').wait_for()
 d.locator('[data-peer="OB-5"] [data-login=devuser] svg').click()
 assert page.evaluate('copied')=='devuser'
 op('expand');assert d.evaluate('e=>e.offsetWidth')==1450
 op('expand')
 d.locator('[data-login=anna]').click();assert page.evaluate('copied')=='anna'
 assert d.locator('.fc-bar .fc-head-actions svg').count()==3
 assert d.locator('.fc-bar a').get_attribute('href')=='https://jit.o3.ru/browse/FCRM-2'
 assert not d.locator('.fc-foot').is_visible()
 d.locator('.fc-bar [data-quick=key]').click();assert page.evaluate('copied')=='FCRM-2'
 d.locator('[data-quick=link]').click();assert 'Пример' in page.evaluate('copied')
 op('project');assert not d.locator('.fc-rel').first.is_visible()
 op('project')
 d.locator('.fc-link-row[data-id=OB-5]').click()
 child=h.locator('dialog[open]').last
 child.locator('[aria-label="Назад к FCRM-2"]').click()
 d.locator('.fc-rel [data-field=sprint]').click()
 child.locator('.fc-sprint-list').wait_for(state='attached')
 assert not child.locator('select,.obi-compact-select-trigger').count()
 assert child.locator('[data-choice]:checked').input_value()=='73'
 for state in ['future','active','backlog']:assert child.locator('.fc-sprint-list [data-sprint-state='+state+'] svg').is_visible()
 assert 'Будущий' not in child.locator('.fc-sprint-list').inner_text()
 assert 'CS #77' in child.locator('.fc-sprint-list').text_content()
 assert 'CS #75' not in child.locator('.fc-sprint-list').text_content()
 assert 'Analytics' not in child.locator('.fc-sprint-list').text_content()
 assert 'Тест' not in child.locator('.fc-sprint-list').text_content()
 child.locator('[data-op=close]').click()
 op('transition');d.locator('.fc-title').wait_for()
 page.wait_for_function("document.querySelector('.fc-editor .fc-list:not([inert])')")
 assert writes[-1][1]==dict(transition=dict(id='12'))
 assert d.locator('[data-attr=lead]').count()==0
 assert d.locator('[data-attr=customer]>span').bounding_box()['height']<=19
 assert d.locator('[data-attr=owner]').bounding_box()['height']<=28
 assert 'Заказчик / Owner' in d.locator('[data-attr=customer]').inner_text()
 d.locator('[data-peer=OB-5] [data-field=priority]').first.click()
 d.locator('.fc-priority-list').wait_for()
 assert d.locator('.fc-priority-list svg').count()==2
 assert not d.locator('select,.obi-compact-select-trigger').count()
 op('close');d.locator('.fc-title').wait_for()
 field('priority');d.locator('.fc-priority-list').wait_for()
 assert d.locator('label:has(input:checked)').inner_text()=='High'
 assert d.locator('[data-op=save]').is_disabled()
 d.locator('.fc-priority-list label').last.click();save(True)
 assert 'Low' in d.locator('[data-attr=priority]').inner_text()
 field('type');select('2');save(True)
 assert f['issuetype']['id']=='2'
 def action(a):d.locator('[data-action='+a+']').first.click()
 d.locator('[data-ai=jira] summary').click()
 assert not d.locator('[data-ai=chat]').evaluate('e=>e.open')
 assert not d.locator('[data-ai] :is([data-action=ready],[data-action=theme],[data-action=component],[data-state-ai])').count()
 d.locator('[data-comments] summary').click()
 d.locator('.fc-comments article').nth(19).wait_for()
 assert d.locator('[data-comments]').evaluate('e=>e.parentElement.previousElementSibling.querySelector(".fc-description") && e.nextElementSibling.querySelector("[data-action=new]")!==null')
 bodies=d.locator('.fc-comments .fc-comment-body')
 assert bodies.first.locator('.fc-mention').inner_text()=='@anna'
 assert bodies.first.locator('b').inner_text()=='доработку'
 assert bodies.nth(1).locator('h1').inner_text()=='GROUP_OPERATION_TYPE_C2C_PARTNER'
 assert bodies.nth(1).locator('i .fc-wiki-color').inner_text()=='добавляем СБП'
 assert bodies.nth(1).locator('.fc-wiki-color').last.inner_text()=='CREDIT_CARD_SBER_QR'
 assert bodies.nth(1).locator('a').get_attribute('href')=='https://example.org/doc'
 assert not bodies.nth(2).locator('img').count()
 assert bodies.nth(2).locator('pre code').inner_text()=='*текст*'
 assert bodies.nth(2).locator('td').last.inner_text()=='СБП'
 avatars=d.locator('.fc-comments .fc-avatar')
 photo=avatars.first.locator('img')
 avatars.first.scroll_into_view_if_needed()
 photo.evaluate('img=>img.decode()')
 assert photo.evaluate('img=>img.naturalWidth===1200')
 assert photo.evaluate('img=>img.offsetParent===img.parentElement && img.offsetWidth===22 && img.offsetHeight===22'),photo.bounding_box()
 avatars.nth(1).locator('img').wait_for(state='detached')
 for i in [1,2]:assert avatars.nth(i).inner_text()=='АР' and avatars.nth(i).bounding_box()['width']==22

 d.get_by_text('Показать ещё',exact=True).last.click()
 d.locator('.fc-comments article').nth(20).wait_for()
 assert avatars.count()==21 and avatars.nth(18).locator('img').bounding_box()['width']==22
 d.locator('[data-comments] summary').click()
 panel=d.locator('[data-ai=jira]')
 partial=dict(coverage='partial',checked=8,candidateSearch=dict(loaded=12,url='https://jit.o3.ru/issues/?jql=project%3DFCRM'),items=[])
 def simulate(queue):
  page.evaluate('queue=>{window.searchCount=0;window.duplicateQueue=queue}',queue)
  action('duplicates')
  assert page.evaluate('searchCount')==len(queue)
 simulate([partial])
 assert 'Не удалось завершить поиск' in panel.inner_text()
 assert 'Кандидатов Jira' not in panel.inner_text() and 'Проверено ·' not in panel.inner_text()
 assert panel.inner_text().count('Дубли FCRM')==1
 page.mouse.move(2,2);page.wait_for_timeout(250)
 if not os.getenv("FCRM_MIXED"):panel.screenshot(path="duplicates.png")
 assert panel.locator('[data-action=duplicates]').evaluate('b=>getComputedStyle(b).backgroundColor')==d.locator('[data-action=new]').first.evaluate('b=>getComputedStyle(b).backgroundColor')
 action('clear-history')
 simulate([dict(coverage='checked',checked=10,total=19,next='second',items=[dict(key='FCRM-98',title='Первая группа')]),dict(coverage='checked',checked=9,items=[dict(key='FCRM-99',title='Найдено при повторе')])])
 assert 'Найдено при повторе' in panel.inner_text() and 'Первая группа' in panel.inner_text()
 simulate([dict(coverage='unavailable',reason='Ошибка Jira',items=[])])
 assert 'Не удалось завершить поиск' in panel.inner_text() and 'Ошибка Jira' not in panel.inner_text()
 action('clear-history')
 simulate([dict(coverage='checked',checked=9,items=[])])
 assert 'Совпадений не найдено' in panel.inner_text()
 action('clear-history')
 page.evaluate('delete window.duplicateQueue')
 action('duplicates')
 card=d.locator('.fc-history article').first
 card.wait_for()
 assert 'высокая' in card.inner_text() and 'Лишнее' not in card.inner_text()
 card.get_by_role('button',name='Связать',exact=True).click()
 assert d.locator('.fc-operation input').input_value()=='FCRM-42'
 action('cancel')
 d.locator('[data-ai=chat] summary').click()
 rows=d.locator('.fc-channels [data-row]')
 for i in [0,1]:rows.nth(i).locator('input').check()
 rows.nth(1).locator('[aria-label="Канал выше"]').click()
 page.evaluate('window.slow=true')
 action('duplicates')
 action('threads')
 assert d.locator('.fc-ai-status progress').count()==2
 assert page.evaluate('channelsSeen.length')==1
 page.wait_for_function('channelsSeen.length===2')
 chat=d.locator('[data-ai=chat]')
 first=chat.locator('.fc-ai-result').first
 pending=chat.locator('.fc-ai-status')
 assert 'cs_incident_techsup' in first.inner_text()
 assert 'Канал 2 из 2' in pending.inner_text() and 'bank-crm-dev' in pending.inner_text()
 assert first.bounding_box()['y']+first.bounding_box()['height']<=pending.bounding_box()['y']+1
 assert not chat.locator('[data-question]').is_visible()
 first.evaluate('el=>window.firstChannel=el')
 if not os.getenv('FCRM_MIXED'):chat.screenshot(path='queue331.png')
 d.locator('.fc-ai-status progress').first.wait_for(state='detached')
 page.evaluate('window.slow=false')
 assert first.evaluate('el=>el===window.firstChannel')
 assert chat.locator('.fc-ai-result>strong').all_text_contents()==['cs_incident_techsup','bank-crm-dev']
 assert chat.locator('[data-action=retry-channel]').count()==1
 d.locator('[data-question]').fill('Подробности');action('refine')
 assert page.evaluate('channelsSeen.map(x=>x.split("/").pop())')==['cs_incident_techsup','bank-crm-dev','bank-crm-dev']
 card=d.locator('[data-ai=chat] .fc-history article').first
 assert 'средняя' in card.inner_text()
 if not os.getenv('FCRM_MIXED'):card.screenshot(path='hit329.png')
 assert 'FCRM-42' not in d.locator('[data-ai=chat]').inner_text()
 assert chat.locator('.fc-ai-result>strong').last.inner_text()=='bank-crm-dev · Подробности'
 assert chat.locator('.fc-ai-result').last.locator('article').count()==3
 first.locator('[data-action=retry-channel]').click()
 assert page.evaluate('channelsSeen.at(-1).split("/").pop()')=='cs_incident_techsup'
 assert chat.locator('.fc-ai-result>strong').all_text_contents()==['cs_incident_techsup','bank-crm-dev','bank-crm-dev · Подробности']
 assert d.locator('[data-ai=chat] .fc-extra-threads').first.locator('article').count()==2
 d.locator('[data-ai=jira] [data-action=clear-history]').click()
 assert not d.locator('[data-ai=jira] article').count()
 assert d.locator('[data-ai=chat] article').count()==7
 card.get_by_role('button',name='Связать',exact=True).click()
 assert '/pl/' in d.locator('.fc-operation input').first.input_value()
 action('cancel');action('reset')
 web.append(dict(id=76,object=dict(title='Тред',url='https://chatzone.o3t.ru/o3/pl/12345678901234567890123456')))
 d.locator('[data-web] summary').click()
 d.locator('.fc-thread-summary progress').wait_for()
 d.locator('.fc-thread-summary').get_by_text('Иван Орлов',exact=False).wait_for()
 assert d.locator('.fc-web .fc-link-tools svg').count()==2
 web.clear()
 action('web')
 d.locator('.fc-operation input').first.fill('https://example.org/')
 action('submit');d.locator('.fc-web a').wait_for()
 d.locator('.fc-web [data-action=web]').click()
 d.locator('.fc-operation input').last.fill('Пример')
 action('submit');d.locator('.fc-web a').get_by_text('Пример').wait_for()
 action('dropweb');action('submit');d.locator('.fc-web a').wait_for(state='detached')
 assert not web
 def relation(value):
  box=d.locator('.fc-operation')
  box.locator('.obi-compact-select-trigger').click()
  d.locator('[role=option][data-value="'+value+'"]').click()
  action('submit')
 action('new');d.locator('.fc-operation input').fill('OPS-22');relation('1')
 d.locator('[data-action=change][data-ref="88"]').click()
 relation('0')
 d.locator('[data-ref="88"]').first.wait_for(state='detached')
 d.locator('[data-peer=OPS-22] [data-field=component]').get_by_text('Контакт').wait_for()
 assert d.locator('[data-peer=OPS-22] [data-field=points]').inner_text()=='—'
 assert d.locator('[data-peer=OPS-22] [data-field=sprint]').inner_text()=='Релиз 44'
 d.locator('.fc-rel').filter(has_text='OPS-22').locator('[data-action=delete]').click()
 action('submit')
 d.locator('.fc-rel').filter(has_text='OPS-22').wait_for(state='detached')
 d.locator('.fc-title').wait_for()
 d.locator('.fc-resizer').press('ArrowLeft')
 assert d.evaluate('e=>e.offsetWidth')==784
 field('task');d.locator('[data-value-input]').fill('Ошибка');op('save')
 d.get_by_text('Недопустимое название').wait_for()
 page.keyboard.press('Escape');op('stay')
 d.locator('[data-value-input]').fill('Новое имя');save(True)
 assert f['summary']=='Новое имя'
 field('description');select('Markdown')
 d.locator('textarea').fill('## Пример\n**Жирный**')
 assert d.locator('.fc-description b').inner_text()=='Жирный'
 save(True);assert f['description']=='h2. Пример\n*Жирный*'
 field('component');d.locator('[data-component]').last.check();save(True)
 assert len(f['components'])==2
 assert d.locator('[data-attr=sprint] [data-sprint-state=backlog]').get_attribute('title')=='Бэклог · задача без спринта'
 for id in ['owner','customer']:
  field(id);d.locator('input[type=search]').fill('Анна')
  matches=d.locator('.fc-results .fc-person')
  matches.first.locator('img').wait_for()
  page.wait_for_function('document.querySelector(".fc-results .fc-avatar img")?.naturalWidth>0')
  matches.nth(1).locator('img').wait_for(state='detached')
  assert matches.locator('.fc-avatar').all_text_contents()==['АР','АБ','АК']
  assert matches.first.locator('small').inner_text()=='anna'
  assert abs(d.locator('[data-op=close]').bounding_box()['y']-d.locator('[data-op=refresh]').bounding_box()['y'])<4
  matches.first.click();save(True)
  assert 'anna' in str(writes[-1])
 assert 'anna' not in d.locator('[data-attr=owner]').inner_text()
 assert 'devuser' not in d.locator('[data-peer="OB-5"]').inner_text()
 assert 'Разработчик' in d.locator('[data-peer="OB-5"]').inner_text()
 def check_plus():
  plus=d.get_by_role('button',name='Добавить метку',exact=True)
  assert plus.locator('svg').count()==1
  box=plus.bounding_box()
  assert box['width']==box['height']==24,box
 check_plus()
 d.locator('[data-add-label]').click()
 entry=d.locator('.fc-tag-form input')
 entry.fill('one, two, one');entry.press('Enter')
 d.locator('[data-remove-label=two]').wait_for()
 assert f['labels']==['one','two']
 check_plus()
 d.locator('[data-remove-label=two]').click()
 d.locator('[data-remove-label=two]').wait_for(state='detached')
 assert f['labels']==['one']
 d.locator('[data-add-label]').click();entry.fill('sug')
 d.locator('.ozon-label-suggestions [role=option]').first.click()
 d.locator('[data-remove-label=suggested]').wait_for()
 assert f['labels']==['one','suggested']
 d.locator('[data-remove-label=suggested]').click()
 d.locator('[data-remove-label=suggested]').wait_for(state='detached')
 d.locator('[data-add-label]').click();entry.fill('two');entry.press('Enter')
 d.locator('[data-remove-label=two]').wait_for()
 assert f['labels']==['one','two']
 for v in ['30','backlog']:
  if v=='backlog':f['sprint']=dict(id=30,name='Тест',state='active')
  field('sprint');d.locator('[data-choice][value="'+v+'"]').check();save(True)
  assert writes[-1][1]==dict(issues=['FCRM-2'])
 f.pop('sprint',None)
 def theme():
  field('theme');d.locator('.fc-branches').wait_for()
  assert not d.locator('[data-op=save]').count()
 def pick(n):
  d.locator('[data-op=link][data-id=FCRM-'+str(n)+']').click()
 def linked():
  return [x['inwardIssue']['key'] for x in f['issuelinks'] if 'inwardIssue' in x]
 page.evaluate('''() => {
   const fetchNow=window.fetch;
   window.fetch=async (url,options)=>{
     if(!window.releaseCatalog&&String(url).includes('fcrm_umb_epic'))await new Promise(resolve=>window.releaseCatalog=resolve);
     return fetchNow(url,options)
   }
 }''')

 theme()
 page.wait_for_function('!!window.releaseCatalog')
 assert d.locator('.fc-branches').is_visible()
 assert not d.locator('[data-op=link][data-id=FCRM-4]').count()
 d.locator('[data-scope-theme]').uncheck()
 d.locator('[type=search]').fill('Диспуты')
 assert d.locator('[data-op=link][data-id=FCRM-4]').is_enabled()
 page.evaluate('window.releaseCatalog()')
 page.wait_for_function("document.querySelector('.fc-catalog').textContent===''")
 assert d.locator('[type=search]').input_value()=='Диспуты'
 before_change=len(writes)
 pick(4)
 d.locator('.fc-title').wait_for()
 assert len(writes)==before_change+1
 for how in ['close','back','Escape']:
  d.locator('[data-op=field][data-id=theme]').scroll_into_view_if_needed()
  before=d.locator('.fc-list').evaluate('e=>e.scrollTop')
  theme()
  assert h.locator('.fc-editor[open]').count()==2
  if how=='Escape':
   page.keyboard.down('Escape');page.keyboard.down('Escape');page.keyboard.up('Escape')
  else:op(how)
  h.locator('.fc-inline').wait_for(state='detached')
  assert h.locator('.fc-details[open]').count()==1
  assert 'FCRM-2' in d.locator('.fc-bar strong').first.inner_text()
  assert abs(d.locator('.fc-list').evaluate('e=>e.scrollTop')-before)<2

 assert linked()==['FCRM-4']
 assert d.locator('[data-op=field][data-id=theme]').inner_text()=='FCRM-4 · Диспуты'
 theme()
 assert not d.locator('[data-op=unlink]').count()
 simulate_login=True
 before_change=len(writes)
 pick(1)
 d.get_by_text('Новая связь не подтверждена',exact=False).wait_for()
 assert linked()==['FCRM-4'] and len(writes)==before_change+1
 simulate_login=False;simulate_delete_loss=True
 before_change=len(writes)
 pick(1);d.locator('.fc-title').wait_for()
 assert len(writes)==before_change+2
 assert linked()==['FCRM-1']
 assert writes[-2][0].endswith('issueLink') and '/issueLink/' in writes[-1][0]
 theme();op('add');pick(3);d.locator('.fc-title').wait_for()
 assert linked()==['FCRM-1','FCRM-3']
 theme();op('unlink');d.locator('.fc-title').wait_for()
 assert linked()==['FCRM-3']
 reject_delete=True
 theme();pick(1);d.get_by_text('Замена не завершена.',exact=False).wait_for()
 assert linked()==['FCRM-3','FCRM-1']
 reject_delete=False
 op('replace');d.locator('[data-scope-theme]').uncheck();pick(4);d.locator('.fc-title').wait_for()
 assert linked()==['FCRM-1','FCRM-4']
 assert len(catalog)==1,catalog
 assert f['issuelinks'][0]['id']=='10'
 assert not d.locator('[data-op=reload]').count()
 assert d.locator('[data-attr=type] svg').count()==1
 assert d.locator('.fc-peer-info svg').count()>=1
 assert d.locator('[data-attr=priority]').bounding_box()['x']>d.locator('[data-attr=type]').bounding_box()['x']+200
 page.set_viewport_size(dict(width=520,height=800))
 assert d.locator('[data-attr=priority]').bounding_box()['x']==d.locator('[data-attr=type]').bounding_box()['x']
 page.set_viewport_size(dict(width=1450,height=800))
 assert not d.locator('[data-action=generate]').count()
 assert 'links' not in page.evaluate('calls')
 op('refresh')
 d.locator('.fc-title').wait_for();op('refresh');d.locator('.fc-title').wait_for()
 field('task');d.locator('[data-value-input]').fill('Отмена');op('back');op('discard')
 assert f['summary']=='Новое имя'
 op('close');d.wait_for(state='detached')
 h.locator('[data-preset] + span button').first.click();h.locator('[role=option][data-value="3"]').click()
 h.locator('[data-development]').click()
 dev['fields']['components']=[dict(id='23',name='LK_PFM')]
 cell('sprint','OB-5')
 d.locator('.fc-sprint-list').wait_for(state='attached')
 assert 'LK #45' in d.locator('.fc-sprint-list').text_content() and 'CS #' not in d.locator('.fc-sprint-list').text_content()
 op('close')
 dev['fields']['components']=[dict(id='21',name='CS')]
 cell('sprint','OB-5');d.locator('[data-choice][value="72"]').check();save()
 assert writes[-1][1]==dict(issues=['OB-5'])
 h.locator('[data-create]').click()
 create=h.locator('.fc-create')
 def do(a):create.locator('[data-do='+a+']').click()
 before=len(writes)
 do('manual')
 kind=create.locator('[data-kind]+.obi-compact-select')
 kind.locator('button').first.click()
 assert kind.locator('[role=option] svg').count()==6
 assert not kind.locator('[role=option]').first.locator('svg').count()
 assert len(set(kind.locator('[role=option] svg').evaluate_all('xs=>xs.map(e=>e.innerHTML)')))==6
 kind.locator('[data-value="2"]').click()
 assert kind.locator('.obi-compact-select-value svg').count()==1
 assert kind.locator('.obi-compact-select-value').inner_text()=='Ошибка'
 create.locator('[data-summary]').fill('Мой черновик')
 assert not create.locator('[data-sources]').is_visible()
 create.locator('.fc-foot [data-do=close]').click()
 assert not create.locator('.fc-foot').is_visible()
 do('resume')
 assert create.locator('[data-summary]').input_value()=='Мой черновик'
 create.locator('.fc-bar [data-do=close]').click()
 create.locator('[data-do=discard]').wait_for()
 page.keyboard.press('Escape')
 assert create.locator('[data-summary]').input_value()=='Мой черновик'
 page.keyboard.press('Escape')
 do('discard');create.wait_for(state='detached')
 assert len(writes)==before
 h.locator('[data-create]').click()
 do('manual')
 for key,val in [('kind','2'),('part','1')]:
  wrap=create.locator('[data-'+key+']+.obi-compact-select')
  wrap.locator('button').first.click()
  wrap.locator('[data-value="'+val+'"]').click()
 create.locator('[data-summary]').fill('Проверка ручного создания')
 pages=len(page.context.pages)
 do('create')
 create.wait_for(state='detached')
 d.locator('.fc-title').get_by_text('Проверка ручного создания').wait_for()
 assert 'FCRM-99' in d.locator('.fc-bar strong').first.inner_text()
 assert len(page.context.pages)==pages
 assert len(writes)==before+1 and writes[-1][0]=='/rest/api/2/issue'
 op('close');d.wait_for(state='detached')
 writes.pop()
 db.pop('FCRM-99')
 h.locator('[data-create]').click()
 db['FCRM-4']['fields']['project']={'key':'FCRM'}
 db['FCRM-4']['fields']['components']=[dict(id='1',name='CRM')]
 do('auto')
 w=page.locator('#ozon-thread-sidebar')
 w.locator('[name=sourceIssue]').fill('OB-5')
 if os.getenv('FCRM_MIXED'):
  w.locator('[name=urls]').fill('https://chatzone.o3t.ru/ozon/pl/12345678901234567890123456')
 def submit_sources():
  for key in ('issueType','component'):
   slot=w.locator('[data-thread-picker='+key+']')
   slot.locator('.obi-compact-select-trigger').click()
   if key=='issueType':
    slot.locator('[role=option]').filter(has_text='Ошибка').first.click()
    assert slot.locator('.obi-compact-select-value svg').count()==1
   else:
    assert 'Архив' not in slot.inner_text() and 'Удалён' not in slot.inner_text()
    slot.locator('[role=option]:not(:disabled)').first.click()
  w.locator('[data-thread-source] button[type=submit]').click()
 submit_sources()
 assert w.locator('[data-thread-stage-label]').count()==5
 w.locator('[data-thread-related]').get_by_text('Макет',exact=False).first.wait_for()
 w.locator('[data-thread-early-duplicates]').get_by_text('FCRM-2').first.wait_for()
 early=w.locator('[data-thread-early-duplicates]')
 early.get_by_text('FCRM-3337',exact=True).wait_for()
 assert not early.locator('progress').count()
 assert early.locator('[data-thread-early-retry]').bounding_box()['width']<early.bounding_box()['width']*0.75
 assert page.evaluate('autoChecks.length')==1
 assert page.evaluate('autoChecks[0].description')=='Описание'
 assert page.evaluate('autoChecks[0].summary')=='Новая задача'
 assert page.evaluate('autoChecks[0].sourceIssueKeys')==['OB-5']
 assert 'OB-5' in w.locator('[data-thread-related]').inner_text()
 w.locator('[data-thread-early-duplicates]').get_by_text('FCRM-2',exact=True).first.click()
 h.locator('.fc-details .fc-title').wait_for()
 h.locator('.fc-details [data-op=close]').first.click()
 assert w.locator('[name=draftSummary]').input_value()=='Новая задача'
 w.locator('[data-thread-close]').click()
 w.locator('.fc-wizard-confirm button').first.click()
 assert w.locator('[name=draftSummary]').input_value()=='Новая задача'
 chats=w.locator('[data-thread-discussion-results] button')
 chosen=w.locator('[data-thread-selected-discussions] li')
 chats.last.wait_for()
 assert w.locator('[data-older]').count()==1
 assert 'Раньше выбранного периода' in w.locator('[data-older]').inner_text()
 assert w.locator('[data-thread-discussion-expand]').is_visible()
 assert not w.locator('[data-thread-discussion-progress]').is_visible()
 w.locator('[data-thread-discussion-refresh]').click()
 w.locator('[data-thread-discussion-progress] progress').wait_for()
 chats.first.click()
 assert chosen.count()==1 and chats.first.is_disabled()
 searches=page.evaluate("calls.filter(v=>v==='o3ds:related-discussions').length")
 w.locator('[data-thread-description-preview]').dblclick()
 w.locator('[name=draftDescription]').fill('Ручное описание')
 w.locator('[data-thread-description-read]').click()
 w.locator('[data-thread-theme-toggle]').click()
 w.locator('[data-thread-theme-option=FCRM-4]').first.wait_for()
 w.locator('[name=draftThemeSearch]').fill('FCRM-4')
 assert w.locator('[data-thread-theme-option]').count()==1
 w.locator('[data-thread-theme-option=FCRM-4]').click()
 assert 'FCRM-4' in w.locator('[data-thread-theme-current]').inner_text()
 w.locator('[data-thread-theme-toggle]').click()
 w.locator('[name=draftThemeSearch]').fill('')
 w.locator('[data-thread-theme-toggle]').click()
 w.locator('.ozon-thread-link-check').first.check()
 w.locator('[data-thread-inspect]').click()
 page.wait_for_function("calls.filter(x=>x==='thread').length===2")
 w.locator('[data-thread-discussion-status]').get_by_text('Черновик изменился',exact=False).wait_for()
 assert chats.first.is_disabled() and chats.last.is_enabled()
 chats.last.click()
 assert chosen.count()==2
 chosen.first.locator('button').click()
 assert chats.first.is_enabled() and chosen.count()==1
 chats.first.click()
 assert chosen.count()==2
 w.locator('[name=draftSummary]').fill('Правка заголовка')
 assert page.evaluate("calls.filter(v=>v==='o3ds:related-discussions').length")==searches
 w.locator('[data-thread-inspect]').click()
 page.wait_for_function("calls.filter(x=>x==='thread').length===3")
 assert len(page.evaluate("lastThread.previousDraft.discussionUrls"))==2
 w.locator('[data-thread-inspect]').click()
 w.locator('[data-thread-advice=theme][data-state=ok]').wait_for()
 w.locator('.fc-confirm-advice>button:first-child').click()
 w.locator('[data-thread-theme-menu]').wait_for()
 w.locator('[data-thread-theme-clear]').click()
 assert w.locator('[name=draftDescription]').input_value()=='Ручное описание'
 w.locator('[data-thread-inspect]').click()
 w.locator('[data-thread-confirm-duplicate]').wait_for()
 w.locator('[data-thread-advice=theme][data-state=suggest]').click()
 w.locator('[data-apply-advice=theme]').wait_for()
 if not os.getenv('FCRM_MIXED'):w.locator('[data-thread-final-fields]').screenshot(path='confirm329.png')
 assert 'duplicates' in page.evaluate('calls')
 assert not any(path=='/rest/api/2/issue' for path,_ in writes)
 w.locator('[data-apply-advice=theme]').click()
 w.locator('[data-thread-advice=theme][data-state=ok]').wait_for()
 assert 'FCRM-4' in w.locator('[data-thread-final-fields]').inner_text()
 w.locator('[data-thread-confirm-duplicate]').click()
 try:w.locator('[data-thread-result]').get_by_text('В проекте · FTD-31',exact=False).wait_for()
 except Exception:
  print(w.inner_text()[-700:]);raise
 assert 'Ручное описание' in db['FCRM-99']['fields']['description']
 assert any(x.get('inwardIssue',{}).get('key')=='FCRM-4' for x in db['FCRM-99']['fields']['issuelinks']),w.inner_text()[-800:]
 assert {x['outwardIssue']['key'] for x in db['FCRM-99']['fields']['issuelinks'] if 'outwardIssue' in x}=={'OB-5','FTD-31'}
 if os.getenv('FCRM_MIXED'):
  assert 'Тред chatZone 1|https://chatzone.o3t.ru/ozon/pl/12345678901234567890123456' in db['FCRM-99']['fields']['description']
  assert page.evaluate('lastThread.sourceIssueKeys[0]')=='OB-5'
  assert page.evaluate('lastThread.urls.length')==1
 for c in ['a','b']:
  assert sum(x['object']['url'].endswith(c*26) for x in web)==1,web
 assert 'Исходная задача Jira OB-5' in db['FCRM-99']['fields']['description']
 assert sum(path=='/rest/api/2/issue' for path,_ in writes)==1
 w.locator('[data-thread-new]').click()
 w.locator('[name=sourceIssue]').fill('OB-5')
 if os.getenv('FCRM_MIXED'):
  w.locator('[name=urls]').fill('https://chatzone.o3t.ru/ozon/pl/12345678901234567890123456')
 submit_sources()
 w.locator('[data-thread-preflight]').get_by_text('FCRM-99',exact=False).first.wait_for()
 assert page.evaluate("calls.filter(x=>x==='thread').length")==3
 page.evaluate('window.onlyOld=true')
 assert 'Проверка дублей' in w.locator('[aria-current=step]').inner_text()
 if not os.getenv('FCRM_MIXED'):w.locator('.ozon-thread-navigation').screenshot(path='steps329.png')
 w.locator('[data-thread-preflight-continue]').click()
 early.locator('progress').wait_for()
 if not os.getenv('FCRM_MIXED'):
  early.screenshot(path='progress329.png')
 row=early.locator('[data-issue-key="FCRM-99"]')
 row.locator('[data-duplicate-key]').wait_for()
 row.locator('[data-duplicate-key]').click()
 assert row.locator('[data-duplicate-key]').is_disabled()
 assert w.locator('[aria-label="Добавить связь с FCRM-99"]').is_checked()
 assert 'Дубликат' in w.locator('.ozon-thread-proposal').filter(has_text='FCRM-99').inner_text()
 w.locator('[aria-label="Удалить связь с FCRM-99"]').click()
 assert row.locator('[data-duplicate-key]').is_enabled()
 chats.first.wait_for()
 assert chats.count()==1 and 'За выбранный период · 0' in w.locator('[data-thread-discussion-status]').inner_text()
 chats.first.click()
 assert chosen.count()==1 and chats.first.is_disabled()
 chosen.first.locator('button').click()
 if not os.getenv('FCRM_MIXED'):
  assert early.locator('[data-confidence=high]').count()>0
  assert w.locator('[data-thread-discussions] [data-confidence=medium]').count()>0
  early.screenshot(path='duplicates329.png')
  w.locator('[data-thread-discussions]').screenshot(path='chats329.png')
  w.evaluate('el=>el.style.setProperty("--thread-width","1400px")')
  assert early.locator('[data-thread-early-retry]').bounding_box()['width'] < 300
  assert early.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
 row.locator('[data-duplicate-key]').click()
 thread='https://chatzone.o3t.ru/ozon/pl/'+'h'*26
 for _ in range(2):
  w.locator('[name=linkKey]').fill(thread)
  w.locator('[data-thread-link-add]').click()
 assert chosen.filter(has_text=thread).count()==1
 w.locator('[data-thread-inspect]').click()
 page.wait_for_function("lastThread.previousDraft?.issueLinks?.some(x=>x.key==='FCRM-99'&&x.kind==='duplicate')")
 early.get_by_text('FCRM-3337',exact=True).wait_for()
 assert thread in page.evaluate('lastThread.previousDraft.discussionUrls')
 assert w.locator('[aria-label="Добавить связь с FCRM-99"]').is_checked()
 w.locator('[data-thread-close]').click()
 w.locator('.fc-wizard-confirm button').last.click()
 w.wait_for(state='detached')
 h.locator('[data-create]').click();h.locator('[data-do=auto]').click()
 w.locator('[name=urls]').fill('https://chatzone.o3t.ru/ozon/pl/abcdefghijklmnopqrstuvwxyz')
 page.evaluate('window.chatError=true')
 submit_sources()
 status=w.locator('[data-thread-status]')
 status.locator('progress').wait_for()
 assert status.locator('progress').evaluate('e=>getComputedStyle(e).height')=='3px'
 if not os.getenv('FCRM_MIXED'):status.screenshot(path='loading330.png')
 page.wait_for_function("document.querySelector('[data-thread-status]').textContent.includes('(403)')")
 assert 'DeepSeek' not in status.inner_text()
 assert 'Исходные данные' in w.locator('[aria-current=step]').inner_text()
 assert not status.locator('progress').count()
 assert w.locator('[name=urls]').input_value().endswith('abcdefghijklmnopqrstuvwxyz')
 w.locator('[data-thread-source] button[type=submit]').click()
 w.locator('[data-thread-preflight]').get_by_text('FCRM-2',exact=False).first.wait_for()
 assert 'Проверка дублей' in w.locator('[aria-current=step]').inner_text()
 if not os.getenv('FCRM_MIXED'):w.locator('.ozon-thread-navigation').screenshot(path='steps329.png')
 w.locator('[data-thread-preflight-continue]').click()
 w.locator('[name=draftSummary]').wait_for()
 early.get_by_text('FCRM-3337',exact=True).wait_for()
 calls_before=page.evaluate('autoChecks.length')
 w.locator('[name=draftSummary]').fill('Промежуточный текст')
 w.locator('[name=draftSummary]').fill('Последняя правка')
 page.wait_for_function("autoChecks.at(-1).summary==='Последняя правка'")
 early.get_by_text('FCRM-3337',exact=True).wait_for()
 assert page.evaluate('autoChecks.length')==calls_before+1
 early.locator('[data-thread-early-retry]').click()
 page.wait_for_function("n=>autoChecks.length===n&&!document.querySelector('[data-thread-early-retry]').disabled",arg=calls_before+2)
 assert early.get_by_text('FCRM-3337',exact=True).count()==1
 assert sum(path=='/rest/api/2/issue' for path,_ in writes)==1
 assert not errors,errors
 print('EDITOR OK',len(writes))
