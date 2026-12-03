import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';

const version = '3.5.226';
const hash = data => createHash('sha256').update(data).digest('hex');
const base = await readFile('releases/FCRM-Chrome-3.5.225.zip');
if (hash(base) !== '438a0b042bc8be642c8afb2f6d653da4b61285686d1baadc980a2780f135b608') throw new Error('Unexpected base archive');
const archive = await JSZip.loadAsync(base, {checkCRC32:true});
const contentEntry = archive.file('content.js'), manifestEntry = archive.file('manifest.json');
const manifest = JSON.parse(await manifestEntry.async('string'));
if (manifest.version !== '3.5.225') throw new Error('Unexpected manifest version');
const dir = await mkdtemp(resolve('.release-3.5.226-'));
let content;
try {
  const file = join(dir, 'content.js');
  await writeFile(file, await contentEntry.async('string'));
  execFileSync('python3', [resolve('scripts/release-3.5.226.py'), file], {stdio:'pipe'});
  content = await readFile(file, 'utf8');
} finally { await rm(dir, {recursive:true, force:true}); }
if ((content.match(/3\.5\.225/g) || []).length !== 3) throw new Error('Unexpected embedded version count');
content = content.replaceAll('3.5.225', version);
new Function(content);
manifest.version = version;
archive.file('content.js', content, {date:contentEntry.date});
archive.file('manifest.json', JSON.stringify(manifest, null, 2), {date:manifestEntry.date});
const output = await archive.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}});
const path = `releases/FCRM-Chrome-${version}.zip`;
await writeFile(path,output);
await writeFile('FCRM-Chrome-3.3.zip',output);
await writeFile('extension-version.json',JSON.stringify({version,archive:path,sha256:hash(output)},null,2)+'\n');
console.log(`Prepared ${version}: ${path} sha256=${hash(output)}`);
