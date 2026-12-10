import json, zipfile, pathlib, hashlib
root=pathlib.Path(__file__).resolve().parent.parent
base=root/'releases/FCRM-Chrome-3.5.289.zip'
out=root/'releases/FCRM-Chrome-3.5.290.zip'
assert hashlib.sha256(base.read_bytes()).hexdigest()=='b00444812a4577e09dc7cf2a0f72414d3950496743d5a6dd356a342ffdb4a3bd', 'Unexpected base archive'
with zipfile.ZipFile(base) as z:
 assert z.testzip() is None
 files={i.filename:z.read(i.filename) for i in z.infolist() if not i.is_dir()}
manifest=json.loads(files['manifest.json']);assert manifest['version']=='3.5.289'
assert 'https://crm.bank.ozon.ru/*' in manifest['host_permissions']
manifest['version']='3.5.290';files['manifest.json']=json.dumps(manifest,ensure_ascii=False,indent=2).encode()
content=files['content.js'].decode()
factory=(root/'src/notification-rules/dashboard.js').read_text().replace('export function createNotificationRules()', 'function createNotificationRules()',1)
marker='  function renderDashboardNavigation() {';assert content.count(marker)==1
content=content.replace(marker,'  const notificationRules = ('+factory+')();\n\n'+marker,1)
tab="['category-tree','Категорийное дерево']";assert content.count(tab)==1
content=content.replace(tab,tab+",['notification-rules','Правила уведомлений']",1)
route="    if (activeDashboardView === 'category-tree') {";assert content.count(route)==1
newroute="    if (activeDashboardView === 'notification-rules') {\n      if (root.querySelector('[data-notification-rules-root]')) return;\n      root.innerHTML = renderDashboardNavigation() + '<div data-notification-rules-root></div>';\n      bindDashboardNavigation(root); notificationRules.mount(root.querySelector('[data-notification-rules-root]')); return;\n    }\n\n"
content=content.replace(route,newroute+route,1)
assert content.count('3.5.289')==3
files['content.js']=content.replace('3.5.289','3.5.290').encode()
files['background.js']+=b'\n'+(root/'src/notification-rules/background.js').read_bytes()
files['styles.css']+=b'\n'+(root/'src/notification-rules/styles.css').read_bytes()
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
 for name,data in files.items():z.writestr(name,data)
print(out,hashlib.sha256(out.read_bytes()).hexdigest())
