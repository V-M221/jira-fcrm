import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { createSlideEditor } from '../src/services/slideEditor.js';

const base = await readFile('releases/FCRM-Chrome-3.5.234.zip');
const sha = createHash('sha256').update(base).digest('hex');
if (sha !== '3c0ed4ea181eb5a85ae3a960ae99a16d422250a5dc464719d68c9c179a24d0f1') throw new Error('Unexpected base archive: ' + sha);
const archive=await JSZip.loadAsync(base,{checkCRC32:true});
const manifest=JSON.parse(await archive.file('manifest.json').async('string'));
if(manifest.version!=='3.5.234')throw new Error('Unexpected base manifest');
let content=await archive.file('content.js').async('string');
function replaceOnce(needle,replacement){const first=content.indexOf(needle);if(first<0 || content.indexOf(needle,first+needle.length)>=0)throw new Error('Expected exactly one occurrence of '+needle);content=content.slice(0,first)+replacement+content.slice(first+needle.length);}
replaceOnce('  function renderDashboardNavigation() {','  const slideEditor = ('+createSlideEditor.toString()+')();\n\n  function renderDashboardNavigation() {');
replaceOnce("['prompts','Промпты']", "['prompts','Промпты'],['slides','Слайды']");
replaceOnce("    if (activeDashboardView === 'prompts') {", `    if (activeDashboardView === 'slides') {
      if (root.querySelector('[data-slide-editor-root]')) return;
      root.innerHTML = renderDashboardNavigation() + '<div data-slide-editor-root></div>';
      bindDashboardNavigation(root);
      slideEditor.mount(root.querySelector('[data-slide-editor-root]'));
      return;
    }

    if (activeDashboardView === 'prompts') {`);
if((content.match(/3\.5\.234/g)||[]).length!==3)throw new Error('Unexpected embedded version count');
content=content.replaceAll('3.5.234','3.5.235');
new Function(content);
manifest.version='3.5.235';
archive.file('content.js',content,{date:archive.file('content.js').date});archive.file('manifest.json',JSON.stringify(manifest,null,2),{date:archive.file('manifest.json').date});
const result=await archive.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}});
await mkdir('FCRM-Chrome-3.3',{recursive:true});
for(const [name,entry] of Object.entries(archive.files)){if(!entry.dir)await writeFile('FCRM-Chrome-3.3/'+name,await entry.async('nodebuffer'));}
await writeFile('FCRM-Chrome-3.3.zip',result);
const releasePath='releases/FCRM-Chrome-'+manifest.version+'.zip';
const releaseSha=createHash('sha256').update(result).digest('hex');
await writeFile(releasePath,result);
await writeFile('extension-version.json',JSON.stringify({version:manifest.version,archive:releasePath,sha256:releaseSha},null,2)+'\n');
console.log('Built release '+manifest.version+' sha256='+releaseSha);
