"""Simulate tabs messaging between packaged dashboard and a Jira page with mocked HTTP."""
import os,zipfile
from pathlib import Path
import asyncio
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
archive=zipfile.ZipFile(root/'releases/FCRM-Chrome-3.5.324.zip')
receiver=archive.read('issue-enhance.js').decode().split('// Runs in the isolated world')[1].split('\n',1)[1]
async def run(pw):
 b=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-sandbox','--disable-gpu'])
 jira=await b.new_page()
 dash=await b.new_page()
 requests=[]
 async def route(r):
  url=r.request.url
  if url.startswith('https://mock.test/'):
   name=url.split('/')[-1].split('#')[0]
   return await r.fulfill(body=archive.read(name),content_type={'popup.html':'text/html; charset=utf-8','popup.js':'application/javascript; charset=utf-8','styles.css':'text/css'}[name])
  if '/rest/' not in url:return await r.fulfill(content_type='text/html',body='<html></html>')
  requests.append((r.request.frame.page==jira,url))
  if r.request.frame.page!=jira:return await r.fulfill(status=401)
  if url.endswith('/field'):return await r.fulfill(json=[])
  if 'backlog?' in url:return await r.fulfill(json=dict(issues=[],total=0))
  if 'search?' in url:return await r.fulfill(json=dict(issues=[dict(key='FCRM-99',fields=dict(summary='Session OK',issuetype=dict(name='Task'),labels=[],components=[],issuelinks=[]))],total=1))
  return await r.fulfill(json={})
 await jira.route('**/*',route);await dash.route('**/*',route)
 await jira.goto('https://jit.o3.ru/browse/FCRM-99')
 await jira.evaluate("()=>{window.chrome=window.chrome||{};window.chrome.runtime={id:'test',getURL:x=>'chrome-extension://test/'+x,onMessage:{addListener:fn=>window.receiver=fn}}}")
 await jira.evaluate('()=>{'+receiver+'}');assert await jira.evaluate('typeof receiver')=='function'
 async def send(m):return await jira.evaluate("""m=>new Promise(resolve=>window.receiver(m,{id:'test',url:'chrome-extension://test/popup.html#fcrm'},resolve))""",m)
 await dash.expose_function("sendToTab",send)
 await dash.add_init_script("window.chrome=window.chrome||{};window.chrome.tabs={query:async()=>[{id:1}],sendMessage:async(id,msg)=>window.sendToTab(msg)}")
 dash.on('pageerror',lambda e:print(e,flush=True))
 await dash.goto('https://mock.test/popup.html#fcrm',wait_until='domcontentloaded',timeout=5000)
 assert not requests
 await dash.locator('[data-start-scope=current]').click()
 await dash.locator('[data-toggle]').first.wait_for(timeout=5000)
 assert not requests[0][0] and all(x[0] for x in requests[1:]) and any('search?' in u for _,u in requests)
 print('Dashboard 401 → Jira page OK')
 await b.close()

async def main():
 async with async_playwright() as pw:await run(pw)
asyncio.run(main())
