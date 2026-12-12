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
patch("function renderDashboardNavigation() {",(src/'dashboard.js').read_text()+"\n  const fcrmTab=createFcrmTab();\n  function renderDashboardNavigation() {")
patch("if (activeDashboardView === 'notification-rules') {","""if (activeDashboardView === 'fcrm') {
      if (!root.querySelector('.fc-work')) {
        root.innerHTML=renderDashboardNavigation()+'<section class="fc-work" aria-label="FCRM"></section>';
        bindDashboardNavigation(root);
        fcrmTab.mount(root.querySelector('.fc-work'));
      }
      return;
    }
    if (activeDashboardView === 'notification-rules') {""")
patch("activeDashboardView = view;","if (activeDashboardView === 'fcrm') fcrmTab.leave();\n      activeDashboardView = view;")
patch("return { html, bind, load, openThemePicker,", "return { parseSprint, html, bind, load, openThemePicker,")
version='3.5.291'
files['content.js']=js.replace('3.5.290',version).encode()
files['styles.css']+=b'\n'+(src/'styles.css').read_bytes()
manifest=json.loads(files['manifest.json'])
manifest.update(version=version)
files['manifest.json']=json.dumps(manifest,ensure_ascii=False,indent=2).encode()
with zipfile.ZipFile(root/'releases/FCRM-Chrome-3.5.291.zip','w',zipfile.ZIP_DEFLATED) as z:
    for name,data in files.items():
        z.writestr(zipfile.ZipInfo(name,(2026,12,12,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED)
archive=f'releases/FCRM-Chrome-{version}.zip'
digest=hashlib.sha256((root/archive).read_bytes()).hexdigest()
(root/'extension-version.json').write_text(json.dumps(dict(version=version,archive=archive,sha256=digest),indent=2)+'\n')

# Existing update.ps1 installations may use the compatibility URL.
(root/'FCRM-Chrome-3.3.zip').write_bytes((root/archive).read_bytes())
