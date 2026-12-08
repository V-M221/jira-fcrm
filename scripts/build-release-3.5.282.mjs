import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import JSZip from 'jszip';
import { createSlideEditor } from '../src/services/slideEditor.js';
import { CollaborationClient } from '../src/services/collaborationClient.js';
import { createSprintPlan } from '../src/services/sprintPlan.js';

const BASE_VERSION = '3.5.269';
const VERSION = '3.5.282';
const BASE_SHA256 = '78e4f0bdadf7d1dd705b4637fe6ba1018166cbd26d0f0253c33fa2ec87469f65';
const BASE_PATH = 'releases/FCRM-Chrome-' + BASE_VERSION + '.zip';
const RELEASE_PATH = 'releases/FCRM-Chrome-' + VERSION + '.zip';
const EDITOR_MARKER = '  const slideEditor = (';
const NAVIGATION_MARKER = '  function renderDashboardNavigation() {';
const EDITOR_END = ')();\n\n';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const count = (text, needle) => text.split(needle).length - 1;

const base = await readFile(BASE_PATH);
const actualBaseSha = hash(base);
if (actualBaseSha !== BASE_SHA256) throw new Error('Unexpected base archive: ' + actualBaseSha);

const archive = await JSZip.loadAsync(base, {checkCRC32: true});
const manifestEntry = archive.file('manifest.json');
const contentEntry = archive.file('content.js');
const updaterEntry = archive.file('update.ps1');
if (!manifestEntry || !contentEntry || !updaterEntry) throw new Error('Base archive is missing manifest.json, content.js or update.ps1');
const manifest = JSON.parse(await manifestEntry.async('string'));
if (manifest.version !== BASE_VERSION || manifest.manifest_version !== 3 || manifest.short_name !== 'Ozon Structure') {
  throw new Error('Unexpected base manifest');
}

let content = await contentEntry.async('string');
if (count(content, EDITOR_MARKER) !== 1 || count(content, NAVIGATION_MARKER) !== 1) {
  throw new Error('Expected exactly one slide editor and one dashboard navigation function');
}
if (count(content, "['slides','Слайды']") !== 1 ||
    count(content, "if (activeDashboardView === 'slides')") !== 1) {
  throw new Error('Expected exactly one slide navigation entry and route');
}
if (count(content, BASE_VERSION) !== 3) throw new Error('Unexpected embedded base version count');
content = content.replaceAll(BASE_VERSION, VERSION);

const start = content.indexOf(EDITOR_MARKER);
const end = content.indexOf('  const sprintPlan = (', start);
if (end <= start || !content.slice(start, end).endsWith(EDITOR_END)) {
  throw new Error('Unexpected embedded slide editor boundary');
}
const bundle = await build({entryPoints:['src/services/pptxExport.js'],bundle:true,format:'iife',globalName:'FcrmPptxExport',platform:'browser',write:false,legalComments:'inline'});
if(bundle.outputFiles.length!==1)throw new Error('Unexpected PPTX bundle');
const newEditor = '  /* FCRM_PPTX_BUNDLE_START */\n' + bundle.outputFiles[0].text + '\n  /* FCRM_PPTX_BUNDLE_END */\n' + EDITOR_MARKER + createSlideEditor.toString() + ')(FcrmPptxExport.exportPptx, (' + CollaborationClient.toString() + '));\n\n';
content = content.slice(0, start) + newEditor + content.slice(end);
if (count(content, EDITOR_MARKER) !== 1 || count(content, NAVIGATION_MARKER) !== 1 ||
    content.slice(start, start + newEditor.length) !== newEditor) {
  throw new Error('Slide editor replacement could not be verified');
}
const planMarker = '  const sprintPlan = (';
const planStart = content.indexOf(planMarker), planEnd = content.indexOf(NAVIGATION_MARKER,planStart);
if (count(content,planMarker)!==1 || planStart<0 || planEnd<=planStart) throw new Error('Sprint plan replacement boundary changed');
const plan = `  const sprintPlan = (${createSprintPlan.toString()})(async (name, groups) => {
    const root = document.getElementById('ozon-structure-root');
    const temporary = document.createElement('div'); temporary.hidden = true; root.appendChild(temporary);
    try { slideEditor.mount(temporary); await slideEditor.createSprintPresentation(name,groups); }
    finally { temporary.remove(); }
    activeDashboardView = 'slides'; renderStructure();
  }, async (name, groups) => {
    const root = document.getElementById('ozon-structure-root');
    const temporary = document.createElement('div'); temporary.hidden = true; root.appendChild(temporary);
    try { slideEditor.mount(temporary); return await slideEditor.validateSprintPresentation(name,groups); }
    finally { temporary.remove(); }
  });

`;
content = content.slice(0,planStart)+plan+content.slice(planEnd);
new Function(content);

const updater = await readFile(new URL('./update-3.5.237.ps1', import.meta.url));
if (!updater.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))) {
  throw new Error('Updater must be UTF-8 with BOM for Windows PowerShell');
}
const updaterText = new TextDecoder('utf-8', {fatal:true}).decode(updater);
if (!['Готово! Версия расширения:', 'Скачанный архив старее установленной версии FCRM.', 'Ошибка обновления:'].every(message => updaterText.includes(message))) {
  throw new Error('Updater must contain valid Russian messages');
}
if (hash(updater) !== '4f7147e59335df86a4ce6852f0fe61357a26ebac5c7ab00e4144c6b4f39cf564') {
  throw new Error('Unexpected updated updater source');
}
if (!(await updaterEntry.async('nodebuffer')).equals(updater)) throw new Error('Base updater differs from verified 237 source');
archive.file('update.ps1', updater, {date: updaterEntry.date});
manifest.version = VERSION;
const notices = await Promise.all(['node_modules/pptxgenjs/LICENSE','node_modules/jszip/LICENSE.markdown','node_modules/pako/LICENSE'].map(path=>readFile(path,'utf8')));
content += '\n/*! Third-party licenses\n' + notices.map((value,index)=>['PptxGenJS','JSZip (MIT option)','pako'][index]+'\n\n'+value.replaceAll('*/','* /')).join('\n\n') + '\n*/\n';
new Function(content);
archive.file('content.js', content, {date: contentEntry.date});
archive.file('manifest.json', JSON.stringify(manifest, null, 2), {date: manifestEntry.date});
const result = await archive.generateAsync({type:'nodebuffer', compression:'DEFLATE', compressionOptions:{level:9}});
const sha256 = hash(result);

const outputs = [
  {path:'FCRM-Chrome-3.3.zip', bytes:result},
  {path:RELEASE_PATH, bytes:result},
  {path:'extension-version.json', bytes:Buffer.from(JSON.stringify({version:VERSION, archive:RELEASE_PATH, sha256}, null, 2) + '\n')},
];
for (const [name, entry] of Object.entries(archive.files)) {
  if (entry.dir) continue;
  if (name.includes('/') || name.includes('\\') || name === '.' || name === '..') throw new Error('Unexpected base archive path: ' + name);
  outputs.push({path:'FCRM-Chrome-3.3/' + name, bytes:await entry.async('nodebuffer')});
}

async function statOrNull(path) {
  try { return await lstat(path); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function writeOutputs(items) {
  const project = process.cwd();
  const parents = [...new Set(items.map(item => dirname(resolve(project, item.path))))];
  const createdDirectories = [];
  for (const parent of parents) {
    const stat = await statOrNull(parent);
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('Output directory is not a directory: ' + parent);
    if (!stat) createdDirectories.push(parent);
  }
  for (const item of items) {
    item.target = resolve(project, item.path);
    item.previous = await statOrNull(item.target);
    if (item.previous && (!item.previous.isFile() || item.previous.isSymbolicLink())) {
      throw new Error('Output path is not a regular file: ' + item.path);
    }
  }

  const stage = await mkdtemp(join(project, '.release-3.5.281-stage-'));
  let preserveStage = false;
  const applied = [];
  try {
    for (const [index, item] of items.entries()) {
      item.staged = join(stage, 'new-' + index);
      item.backup = join(stage, 'old-' + index);
      await writeFile(item.staged, item.bytes);
      if (item.previous) {
        await copyFile(item.target, item.backup);
        await chmod(item.backup, item.previous.mode);
      }
    }
    for (const parent of createdDirectories) await mkdir(parent);
    for (const item of items) {
      await rename(item.staged, item.target);
      applied.push(item);
    }
  } catch (error) {
    const failed = [];
    for (const item of applied.reverse()) {
      try {
        if (item.previous) await rename(item.backup, item.target);
        else await unlink(item.target);
      } catch (rollbackError) {
        failed.push(item.path + ': ' + rollbackError.message);
      }
    }
    if (failed.length) {
      preserveStage = true;
      throw new Error('Build failed: ' + error.message + '. Could not restore ' + failed.join(', ') + '. Backups: ' + stage);
    }
    throw error;
  } finally {
    for (const parent of createdDirectories.reverse()) {
      try { await rmdir(parent); } catch (error) { if (!['ENOENT','ENOTEMPTY','EEXIST'].includes(error.code)) preserveStage = true; }
    }
    if (!preserveStage) await rm(stage, {recursive:true, force:true});
  }
}

await writeOutputs(outputs);
console.log('Built FCRM ' + VERSION + ' sha256=' + sha256);
