import json, zipfile, re, pathlib, hashlib
root=pathlib.Path(__file__).resolve().parent.parent
base=root/'releases/FCRM-Chrome-3.5.283.zip'
out=root/'releases/FCRM-Chrome-3.5.285.zip'
with zipfile.ZipFile(base) as z:
 files={i.filename:z.read(i.filename) for i in z.infolist() if not i.is_dir()}
manifest=json.loads(files['manifest.json']); assert manifest['version']=='3.5.283'
manifest['version']='3.5.285'; manifest['host_permissions'].append('https://crm.bank.ozon.ru/*')
files['manifest.json']=json.dumps(manifest,ensure_ascii=False,indent=2).encode()
content=files['content.js'].decode()
factory=(root/'src/category-tree/dashboard.js').read_text().replace('export function createCategoryTree()', 'function createCategoryTree()',1)
marker='  function renderDashboardNavigation() {'
assert content.count(marker)==1
content=content.replace(marker,'  const categoryTree = ('+factory+')();\n\n'+marker,1)
tab="['slides','Слайды']"
assert content.count(tab)==1
content=content.replace(tab,tab+",['category-tree','Категорийное дерево']",1)
route="    if (activeDashboardView === 'slides') {"
assert content.count(route)==1
content=content.replace(route,"    if (activeDashboardView === 'category-tree') {\n      if (root.querySelector('[data-category-tree-root]')) return;\n      root.innerHTML = renderDashboardNavigation() + '<div data-category-tree-root></div>';\n      bindDashboardNavigation(root); categoryTree.mount(root.querySelector('[data-category-tree-root]')); return;\n    }\n\n"+route,1)
content=content.replace('3.5.283','3.5.285')
files['content.js']=content.encode()
files['background.js']+=b'\n'+(root/'src/category-tree/background.js').read_bytes()
files['styles.css']+=b'\n'+(root/'src/category-tree/styles.css').read_bytes()
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
 for name,data in files.items(): z.writestr(name,data)
print(out, hashlib.sha256(out.read_bytes()).hexdigest())
