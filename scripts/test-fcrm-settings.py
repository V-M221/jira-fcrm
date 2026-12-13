from playwright.sync_api import sync_playwright
from pathlib import Path
import json,os,zipfile,tempfile
root=Path(__file__).resolve().parents[1]
archive=zipfile.ZipFile(root/'releases/FCRM-Chrome-3.5.325.zip')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport={'width':1450,'height':800})
 page.set_default_timeout(3000)
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 projects=['Обработка обращений','Платежи и переводы','Уведомления','Диспуты']
 items=[]
 for i in range(1,21):
  f=dict(summary=['Обновить форму обращения','Статусы переводов','Правила отправки','Проверить срок ответа'][i%4],components=[dict(name=projects[i%4])],status=dict(name='Анализ',statusCategory=dict(key='indeterminate')),priority=dict(name='High'),assignee=dict(displayName='Анна Соколова'),issuetype=dict(name='Задача'),customfield_10004=[dict(name='Спринт '+str(45+i%3),state='active')])
  if i==3:f['assignee']['avatarUrls']={'24x24':'https://jit.o3.ru/avatars/sample'}
  if 14<=i<=18:f['status']=dict(name=['Product/Design Review','User Testing','Cancelled','Done','Closed'][i-14],statusCategory=dict(key='done' if i>=16 else 'indeterminate'))
  if i==20:f['status']=dict(name='Готово',statusCategory=dict(key='done'))
  f['customfield_42']={2:3,3:0,4:2.5,1:8}.get(i)
  if i==5:f['customfield_10004']=['Sprint[id=46,state=FUTURE,name=Спринт 46]']
  if i==6:f['customfield_10004']=[dict(name='Спринт 44',state='CLOSED')]
  if i==7:f['customfield_10004']=[]
  if i==1:f['labels']=['fcrm_umb_epic'];f['issuetype']['name']='Эпик'
  if i>1:f['customfield_10006']='FCRM-1' if i<=12 else 'FCRM-13'
  if i==13:f['issuetype']['name']='Эпик';del f['customfield_10006']
  if i==19:f.pop('customfield_10006')
  if i==20:f['customfield_10006']='FACS-4762'
  items.append(dict(key='FCRM-'+str(i),fields=f))
 dev=[]
 for key,status in [('FTD-1','done'),('OB-2','indeterminate'),('OB-3','done'),('OBFRONT-4','Отменено')]:
  dev.append(dict(key=key,fields=dict(customfield_42=2,summary='Разработка '+key,status=dict(name=status,statusCategory=dict(key=status)),assignee=dict(displayName='Иван Петров'))))
 items[1]['fields']['issuelinks']=[dict(type=dict(outward='В проекте'),outwardIssue=d) for d in dev]+[dict(type=dict(inward='In project'),inwardIssue=dev[0])]
 items[1]['fields']['description']='Описание заявки'
 items[2]['fields']['issuelinks']=items[1]['fields']['issuelinks']
 jira=[]
 def route(r):
  url=r.request.url
  if url.endswith('/avatars/sample'):return r.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="12"/></svg>',content_type='image/svg+xml')
  if '/rest/' in url:jira.append(url)
  if 'mock.test/' in url:
   file=url.split('/')[-1].split('#')[0]
   return r.fulfill(body=archive.read(file),content_type={'popup.html':'text/html; charset=utf-8','popup.js':'application/javascript; charset=utf-8','styles.css':'text/css'}[file])
  if '/editmeta' in url:return r.fulfill(json={'fields':{'priority':{'allowedValues':[{'id':'1','name':'High'},{'id':'2','name':'Low'}]}}})
  if '/rest/api/2/issue/' in url and '?' in url and 'fields=' in url:
   key=url.split('/issue/')[1].split('?')[0]
   candidate=next((x for x in items if x['key']==key),None)
   if key=='FACS-4762':return r.fulfill(json=dict(key=key,fields=items[0]['fields']))
   if candidate:return r.fulfill(json=candidate)
  if '/issue/FCRM-2?' in url:return r.fulfill(json=items[1])
  if 'OB-2' in url:return r.fulfill(json={'issues':dev,'total':4})
  if 'FACS-4762' in url:return r.fulfill(json={'issues':[dict(key='FACS-4762',fields=dict(items[0]['fields'],summary='Внешний эпик'))]})
  if r.request.resource_type=='document':return r.fulfill(body='<html><body></body></html>',content_type='text/html')
  if '/field' in url:return r.fulfill(json=[dict(id='customfield_42',name='Story Points')])
  if '/search?' in url:return r.fulfill(json={'issues':items,'total':20})
  r.fulfill(json={'issues':[],'total':0,'values':[],'isLast':True})
 page.route('**/*',route)
 page.goto('https://jit.o3.ru/secure/RapidBoard.jspa?rapidView=9349&projectKey=FCRM')
 page.evaluate("""window.chrome={runtime:{getManifest:()=>({version:'3.5.325'}),getURL:x=>x,onMessage:{addListener:()=>{}},sendMessage:async m=>{window.lastMessage=m;return {}}},storage:{local:{get:async()=>({}),set:async()=>{}},onChanged:{addListener:()=>{}}}}""")
 page.add_style_tag(content=archive.read('styles.css').decode())
 page.add_script_tag(content=archive.read('content.js').decode())
 page.wait_for_timeout(350)
 page.click('[data-dashboard-view=fcrm]')
 assert page.evaluate('lastMessage.type')=='fcrm:open-dashboard'
 assert not page.locator('.fc-work').count()
 page.add_init_script('''const origFetch=window.fetch;window.fetch=async(...args)=>{
 if(String(args[0]).endsWith('/field')&&!window.ready)await new Promise(resolve=>window.releaseLoad=resolve);
 return origFetch(...args)
 }''')
 page.goto('https://mock.test/popup.html#fcrm')
 h=page.locator('.fc-work')
 h.locator('[data-start-scope=current]').wait_for()
 assert h.locator('[data-start-scope]').count()==3
 assert not page.evaluate('!!window.releaseLoad')
 h.locator('[data-start-scope=current]').click()
 page.wait_for_function('!!window.releaseLoad')
 assert h.locator('.fc-bar button[aria-busy=true]:disabled').count()==5
 page.evaluate('window.ready=true;window.releaseLoad()')
 h.locator('[data-toggle]').first.wait_for()
 def click(sel): h.locator(sel).first.click()
 def choose(sel,val):
  wrap=page.locator(sel+' + .obi-compact-select')
  wrap.locator('.obi-compact-select-trigger').click()
  wrap.locator('[role=option][data-value="'+val+'"]').click()
 def panel():
  click('[data-settings]');page.wait_for_timeout(240)
 def close(sel):
  click(sel);page.wait_for_timeout(250)
 def drag(a,b):
  x=h.locator('[data-grip='+a+']').bounding_box();y=h.locator('[data-grip='+b+']').bounding_box()
  page.mouse.move(x['x']+8,x['y']+12);page.mouse.down();page.mouse.move(x['x']+8,y['y']+15,steps=10);page.mouse.up();page.wait_for_timeout(250)
  assert h.locator('[data-grip]').first.get_attribute('data-grip')==b
 assert h.locator('[data-preset] option:checked').inner_text()=='Спринты'
 assert h.locator('[data-resize]').evaluate_all('a=>a.map(e=>e.dataset.resize)')==['task','status','points','sprint','epic','priority']
 assert h.locator('[data-depth]').all_inner_texts()==['Спринт','Компонент','Тематика','Все задачи']
 panel();click('[data-tab=fields]')
 assert h.locator('[data-badge]:checked').count()==3
 assert h.locator('[data-epic-part]:checked').evaluate_all('xs=>xs.map(e=>e.dataset.epicPart)')==['key','label']
 assert h.locator('[data-sum]').is_checked() and h.locator('[data-source]').input_value()=='dev'
 assert h.locator('input[value=fit]').is_checked()
 close('[data-close]')
 for state in ['active','future','closed','backlog']:
  icon=h.locator('[data-sprint-state='+state+']').first
  assert icon.get_attribute('title')==icon.get_attribute('aria-label') and icon.get_attribute('title')
 assert not h.locator('.fc-sprint small').count()
 assert page.locator('select:visible').count()==0
 before=len(jira)
 choose('[data-preset]','1')
 assert len(jira)==before
 assert h.locator('[data-filter=status]').input_value()=='__open__'
 assert h.locator('[data-count]').inner_text()=='16'
 assert h.locator('[data-preset] option:checked').inner_text()=='Бэклог по тематикам'
 panel()
 assert h.locator('[data-remove]').evaluate_all('xs=>xs.map(e=>e.dataset.remove)')==['component','tree']
 assert not h.locator('[data-grip=tree]').count()
 click('[data-tab=fields]')
 click('[data-list=fields][value=theme]')
 close('[data-apply]')
 assert 'Тематика' in h.locator('thead').inner_text()
 h.locator('[data-depth]').last.click()
 assert 'FCRM-1 · Статусы переводов' in h.locator('tbody tr:has(a[href$="/FCRM-2"])').inner_text()
 choose('[data-preset]','0')
 click('[data-filter=status] + span button')
 assert h.locator('[role=option] em.done').count()==3
 assert h.locator('[role=option] em.doing').inner_text()=='Анализ'
 assert h.locator('[role=option] em.review').count()==2
 assert h.locator('[role=option] em.cancelled').count()==1
 click('[data-value=__open__]')
 assert h.locator('[data-filter=status] + span .o3-field-label').inner_text()=='Статус'
 assert h.locator('[data-count]').inner_text()=='16'
 click('[data-clear]')
 click('[data-filter=component] + span button')
 h.locator('.obi-find:visible').fill('дисп')
 assert h.locator('[role=option]:visible').count()==1
 click('[role=option]:visible')
 assert h.locator('[data-count]').inner_text()=='5'
 assert h.locator('[data-filter=component] + span .o3-field-label').inner_text()=='Компонент'
 before=len(jira)
 for preset in ['1','2','3','0']:
  choose('[data-preset]',preset)
  if preset=='1':assert h.locator('[data-depth]').all_inner_texts()[:2]==['Компонент','Связи']
  assert h.locator('[data-count]').inner_text()=='5'
 assert len(jira)==before
 click('[data-clear]')
 click('[data-scope] + span button')
 page.keyboard.press('Escape')
 assert not page.locator(':popover-open').count()
 panel()
 drag('sprint','component')
 click('[data-tab=fields]');page.wait_for_timeout(200)
 assert h.locator('[data-field-row=theme]').count()==1
 drag('status','points')
 click('input[value=scroll]')
 close('[data-close]')
 assert h.locator('table').evaluate('el=>el.style.width')=='100%'
 panel()
 assert h.locator('[data-grip]').first.get_attribute('data-grip')=='sprint'
 click('[data-tab=fields]');click('input[value=scroll]')
 h.locator('[data-find]').fill('заказ')
 assert h.locator('[data-field-row]:visible').count()==1
 click('input[value=customer]')
 click('[data-tab=sort]');choose('[data-dir]','asc')
 close('[data-apply]')
 assert h.locator('table').evaluate('el=>el.style.width').endswith('px')
 handle=h.locator('[data-resize=status]')
 handle.press('ArrowRight');assert handle.get_attribute('aria-valuenow')=='112'
 handle.press('Home');assert handle.get_attribute('aria-valuenow')=='104'
 panel()
 click('[data-tab=fields]')
 assert h.locator('input[value=scroll]').is_checked()
 assert h.locator('input[value=customer]').is_checked()
 page.keyboard.press('Escape');page.wait_for_timeout(300)
 assert h.locator('[data-settings]').evaluate('el=>el===document.activeElement')
 choose('[data-ozon-theme-setting]','dark')
 assert page.locator('html').get_attribute('data-ozon-fcrm-theme')=='dark'
 assert h.evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(28, 32, 35)'
 assert h.locator('.fc-scroll').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(32, 36, 40)'
 assert h.evaluate('e=>getComputedStyle(e).color')=='rgb(241, 243, 245)'
 page.set_viewport_size({'width':375,'height':640})
 panel()
 click('[data-default]');close('[data-apply]')
 assert h.locator('table').evaluate('el=>el.style.width')=='100%'
 panel()
 click('[data-add] + span button')
 options=h.locator('.obi-options:visible')
 assert options.evaluate('''box=>{
   const input=box.previousElementSibling;
   const top=input.getBoundingClientRect().top;
   box.scrollTop=65;
   return box.scrollTop>0 && input.getBoundingClientRect().top===top &&
     input.getBoundingClientRect().bottom<=box.getBoundingClientRect().top &&
     box.parentElement.scrollTop===0
 }''')
 h.locator('.obi-find:visible').fill('Статус')
 click('[role=option][data-value=status]:visible')
 click('[data-key=status][data-move="-1"]')
 close('[data-apply]')
 assert 'Статус' in h.locator('[data-depth]').nth(2).inner_text()
 page.set_viewport_size({'width':1450,'height':800})
 choose('[data-preset]','2')
 h.locator('a[href$="/FACS-4762"]').wait_for()
 assert h.locator('[data-count]').inner_text()=='20'
 assert 'Внешний эпик' in h.locator('tbody').inner_text()
 assert h.locator('tbody a[href$="/FCRM-1"]').count()==1
 row=h.locator('tbody tr:has(a[href$="/FCRM-1"])')
 assert 'Анализ' in row.inner_text() and 'Анна Соколова' in row.inner_text()
 assert row.locator('.fc-sum').inner_text()=='Σ 6'
 panel()
 click('[data-tab=fields]')
 sp=h.locator('[data-field-row=points]')
 assert h.locator('[data-source]').count()==1
 assert 'SP · Стори-пойнты' in sp.inner_text()
 assert sp.locator('[data-source]').input_value()=='dev'
 assert sp.locator('[data-sum]').is_checked()
 h.locator('[data-find]').fill('SP')
 assert sp.is_visible()
 click('[data-sum]')
 assert not h.locator('[data-source]').count()
 click('[data-sum]')
 choose('[data-source]','fcrm')
 close('[data-apply]')
 assert row.locator('.fc-sum').inner_text()=='Σ 5,5'
 assert page.evaluate("JSON.parse(localStorage.getItem('fcrm.views.preview.1')).items[2].pointSource")=='fcrm'
 assert row.locator('.fc-points').inner_text().startswith('8')
 panel()
 click('[data-tab=fields]');click('[data-badge=showType]');click('[data-badge=showPriority]');click('[data-field-row=task] [data-badge=showAvatar]');choose('[data-source]','dev')
 close('[data-apply]')
 assert row.locator('.fc-sum').inner_text()=='Σ 6'
 row.locator('[data-toggle]').click()
 page.wait_for_timeout(300)
 assert h.locator('tbody a[href$="/FCRM-1"]').count()==1
 assert 'data:image/svg' in row.locator('[data-toggle]').evaluate("e=>getComputedStyle(e,'::before').backgroundImage")
 task=h.locator('tbody tr:has(a[href$="/FCRM-2"])')
 assert task.locator('.fc-task-icon svg').count()==2
 assert task.locator('td:first-child .fc-avatar').inner_text()=='АС'
 avatar=h.locator('tbody tr:has(a[href$="/FCRM-3"]) td:first-child .fc-avatar img')
 avatar.scroll_into_view_if_needed()
 assert avatar.evaluate('async e=>{await e.decode();return e.naturalWidth}')==24
 assert task.locator('[data-cell=owner] .fc-avatar').inner_text()=='АС'
 person=h.locator('[data-issue=FCRM-3][data-cell=owner]')
 assert person.locator('.fc-owner-name').inner_text()=='Анна Соколова'
 assert person.locator('img').evaluate('async e=>{await e.decode();return e.width===22 && e.height===22}')
 assert task.locator('.done[data-dev]').inner_text()=='1/1'
 assert task.locator('.active[data-dev]').inner_text()=='1/2'
 assert task.locator('.absent[data-dev]').count()==1
 task.locator('[data-toggle]').click()
 assert 'Разработка OB-2' in h.locator('tbody').inner_text()
 assert h.locator('tbody a[href$="/FTD-1"]').count()==1
 assert h.locator('tbody a[href$="/OBFRONT-4"]').count()==0
 row.locator('[data-toggle]').click()
 row.locator('[data-toggle]').click()
 assert h.locator('tbody a[href$="/OB-2"]').count()==0
 click('[data-development]')
 assert h.locator('tbody a[href$="/OB-2"]').count()==2
 task.hover()
 page.context.grant_permissions(['clipboard-read','clipboard-write'])
 task.locator('[data-quick=key]').click()
 h.locator('.fc-notice').get_by_text('Ключ скопирован').wait_for()
 assert page.evaluate('navigator.clipboard.readText()')=='FCRM-2'
 task.locator('[data-quick=link]').click()
 h.locator('.fc-notice').get_by_text('Ссылка и название скопированы').wait_for()
 assert page.evaluate('navigator.clipboard.readText()')=='[FCRM-2](https://jit.o3.ru/browse/FCRM-2) Правила отправки'
 assert 'href="https://jit.o3.ru/browse/FCRM-2"' in page.evaluate("async()=>await (await (await navigator.clipboard.read())[0].getType('text/html')).text()")
 before=len(jira)
 items[1]['fields']['summary']='Изменённая задача'
 task.locator('[data-quick=refresh]').click()
 task.get_by_text('Изменённая задача').wait_for()
 assert len(jira)==before+1 and '/issue/FCRM-2?' in jira[-1]
 task.locator('[data-details]').click()
 h.locator('.fc-description').wait_for()
 assert h.locator('.fc-details [data-sprint-state=active]').count()
 assert not h.locator('.fc-details .fc-sprint small').count()
 assert 'Описание заявки' in h.locator('.fc-description').inner_text()
 assert 'OB-2' in h.locator('.fc-details').inner_text()
 page.keyboard.press('Escape')
 h.locator('[data-depth]').last.click()
 assert h.locator('tbody a[href$="/OB-2"]').count()==0
 click('[data-priority]')
 choices=h.locator('.fc-priority .fc-priority-list')
 choices.wait_for()
 assert choices.locator('.ozon-priority-icon svg').count()==2
 assert h.locator('.fc-priority :is(select,.obi-compact-select-trigger)').count()==0
 choices.locator('input:checked').press('ArrowDown')
 assert choices.locator('label:has(input:checked)').inner_text()=='Low'
 click('.fc-priority [data-op=close]')
 click('.fc-priority [data-op=discard]')
 choose('[data-ozon-theme-setting]','light')
 click('[data-priority]')
 choices.wait_for()
 assert choices.locator('svg').count()==2
 page.keyboard.press('Escape')
 choices.wait_for(state='detached')
 for start in ['active','all']:
  choose('[data-scope]',start)
  h.locator('tbody [data-toggle]').first.wait_for()
  choose('[data-filter=status]','Done')
  before=len(jira)
  choose('[data-preset]','1')
  h.locator('tbody [data-toggle]').first.wait_for()
  assert h.locator('[data-scope]').input_value()=='current'
  assert 'Активные, будущие и бэклог' in h.locator('[data-scope]+span button').first.inner_text()
  assert 'Не закрытые' in h.locator('[data-filter=status]+span button').first.inner_text()
  assert h.locator('[data-count]').inner_text()=='16'
  assert sum('/backlog?' in u for u in jira[before:])==1
  assert any('openSprints' in u and 'futureSprints' in u for u in jira[before:])
  choose('[data-preset]','0')
 assert not errors, errors
 print('PANEL OK')
