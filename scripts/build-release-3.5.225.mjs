import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';

const version = '3.5.225';
const hash = data => createHash('sha256').update(data).digest('hex');
const base = await readFile('releases/FCRM-Chrome-3.5.224.zip');
if (hash(base) !== '8809eecf1a2346d969e1c643d1403290bb49e84662e0557ad3b27d10ca942a55') throw new Error('Unexpected base archive');
const archive = await JSZip.loadAsync(base, {checkCRC32:true});
const contentEntry = archive.file('content.js'), manifestEntry = archive.file('manifest.json');
const manifest = JSON.parse(await manifestEntry.async('string'));
if (manifest.version !== '3.5.224') throw new Error('Unexpected manifest version');
const dir = await mkdtemp(resolve('.release-3.5.225-'));
let content;
try {
  const file = join(dir, 'content.js');
  await writeFile(file, await contentEntry.async('string'));
  execFileSync('patch', ['--batch', '--fuzz=0', file, '-i', resolve('scripts/release-3.5.225.patch')], {stdio:'pipe'});
  content = await readFile(file, 'utf8');
} finally { await rm(dir, {recursive:true, force:true}); }
if ((content.match(/3\.5\.224/g) || []).length !== 3) throw new Error('Unexpected embedded version count');
content = content.replaceAll('3.5.224', version);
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
