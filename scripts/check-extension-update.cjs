const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const JSZip = require('jszip');

async function main() {
  const archiveBytes = fs.readFileSync('FCRM-Chrome-3.3.zip');
  const archive = await JSZip.loadAsync(archiveBytes);
  // These are the exact allowlists used by already-installed update.ps1.
  const updater = fs.readFileSync('scripts/update-3.5.237.ps1', 'utf8');
  const readList = key => { const m=updater.match(new RegExp('\\$'+key+' = @\\(([^\\r\\n]+)\\)')); assert(m, 'Updater allowlist missing: '+key); return [...m[1].matchAll(/'([^']+)'/g)].map(x=>x[1]); };
  const required=readList('files'), allowed=new Set([...required,...readList('optional')]);
  const names=Object.values(archive.files).filter(x=>!x.dir).map(x=>x.name);
  for(const name of names) assert(allowed.has(name),'Installed updater rejects: '+name);
  for(const name of required) assert.equal(names.filter(x=>x===name).length,1,'Missing or duplicate: '+name);
  const content=await archive.file('content.js').async('string');
  for(const notice of ['Third-party licenses','PptxGenJS','JSZip (MIT option)','pako']) assert(content.includes(notice),'Missing bundled license notice: '+notice);
  const manifest = JSON.parse(await archive.file('manifest.json').async('string'));
  const metadata = JSON.parse(fs.readFileSync('extension-version.json', 'utf8'));
  assert.equal(metadata.version, manifest.version);
  assert.equal(metadata.archive, 'releases/FCRM-Chrome-' + manifest.version + '.zip');
  const versionedArchive = fs.readFileSync(metadata.archive);
  assert.deepEqual(versionedArchive, archiveBytes, 'Root and versioned archives must match');
  assert.equal(metadata.sha256, createHash('sha256').update(versionedArchive).digest('hex'));

  const listeners = [];
  const storage = {};
  let now = 1000000;
  let installed = '3.5.9';
  let released = '3.5.10';
  let offline = false;
  let requests = 0;
  let opened;
  const id = 'test-extension';
  const sender = {id, url:'https://jit.o3.ru/secure/RapidBoard.jspa?rapidView=9349'};
  const chrome = {
    runtime:{
      id,
      getManifest:() => ({version:installed}),
      onMessage:{addListener:listener => listeners.push(listener)},
    },
    storage:{local:{
      get:async key => ({[key]:storage[key]}),
      set:async items => { Object.assign(storage, items); },
    }},
    tabs:{create:async ({url}) => { opened = url; }},
  };
  const fetch = async (url, options) => {
    assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/V-M221\/jira-fcrm\/main\/extension-version\.json(?:\?t=\d+)?$/);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    requests++;
    if (offline) throw new Error('Offline');
    return {ok:true, json:async () => ({version:released, archive:'releases/FCRM-Chrome-' + released + '.zip'})};
  };
  vm.runInNewContext(await archive.file('background.js').async('string'), {
    chrome, AbortSignal, fetch, Date:{now:() => now},
  });
  const send = (type, source = sender) => new Promise(resolve => {
    if (!listeners.some(listener => listener({type}, source, value => resolve(structuredClone(value))) === true)) resolve(undefined);
  });
  const check = () => send('ozon:extension-version');
  const [first, second] = await Promise.all([check(), check()]);
  assert.deepEqual(first, {ok:true, update:{installed:'3.5.9', latest:'3.5.10', archive:'releases/FCRM-Chrome-3.5.10.zip'}});
  assert.deepEqual(second, first);
  assert.equal(requests, 1);
  assert.deepEqual(await check(), first);
  assert.equal(requests, 1, 'Reuse a fresh cached version across tabs');

  installed = '3.5.10.0';
  assert.deepEqual(await check(), {ok:true, update:null});
  installed = '3.5.11';
  assert.deepEqual(await check(), {ok:true, update:null});
  now += 60001;
  released = '3.6.0';
  assert.deepEqual(await check(), {ok:true, update:{installed:'3.5.11', latest:'3.6.0', archive:'releases/FCRM-Chrome-3.6.0.zip'}});
  assert.equal(requests, 2);

  now += 60001;
  released = '<invalid>';
  assert.deepEqual(await check(), {ok:false});
  offline = true;
  assert.deepEqual(await check(), {ok:false});
  assert.equal(await send('ozon:extension-unknown', sender), undefined);
  assert.equal(await send('ozon:extension-manager', {...sender, url:'https://example.com/'}), undefined);
  assert.equal(opened, undefined);
  assert.deepEqual(await send('ozon:extension-manager'), {ok:true});
  assert.equal(opened, 'chrome://extensions/');
  console.log('Проверены метаданные и контрольная сумма ZIP, сравнение версий, кэш, отказ GitHub и ограничения сообщений.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
