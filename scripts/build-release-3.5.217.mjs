// Release 3.5.216 contains fixes newer than the checked-in source generator.
// Apply only the reviewed compiled changes to that exact archive, preserving
// the remaining packaged files until the source and artifact are reconciled.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';

const version = '3.5.217';
const expectedBaseHash = '94ce004a3eabd9f5a27ceb89542879ea769f0d2d527f7bde72ba779174074cc0';
const hash = data => createHash('sha256').update(data).digest('hex');
const basePath = 'releases/FCRM-Chrome-3.5.216.zip';
const base = await readFile(basePath);
if (hash(base) !== expectedBaseHash) throw new Error('Unexpected base archive: ' + basePath);
const archive = await JSZip.loadAsync(base, {checkCRC32:true});
const contentEntry = archive.file('content.js');
const manifestEntry = archive.file('manifest.json');
const content = await contentEntry.async('string');
const manifest = JSON.parse(await manifestEntry.async('string'));
if (manifest.version !== '3.5.216') throw new Error('Unexpected base manifest version');
const scratch = await mkdtemp(resolve('.release-3.5.217-'));
let patched;
try {
  const file = join(scratch, 'content.js');
  await writeFile(file, content);
  execFileSync('patch', ['--batch', '--fuzz=0', file, '-i', resolve('scripts/release-3.5.217.patch')], {stdio:'pipe'});
  patched = await readFile(file, 'utf8');
} finally {
  await rm(scratch, {recursive:true, force:true});
}
if ((patched.match(/3\.5\.216/g) || []).length !== 3) throw new Error('Unexpected embedded version count');
patched = patched.replaceAll('3.5.216', version);
function clearEmbeddedArray(text, marker, expectedLength) {
  if (text.indexOf(marker) < 0 || text.indexOf(marker) !== text.lastIndexOf(marker)) throw new Error('Expected one ' + marker);
  const start = text.indexOf(marker) + marker.length;
  if (text[start] !== '[') throw new Error('Expected array for ' + marker);
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '[') depth++;
    else if (char === ']' && --depth === 0) {
      const value = JSON.parse(text.slice(start, i + 1));
      if (!Array.isArray(value) || value.length !== expectedLength) throw new Error('Unexpected array for ' + marker);
      return text.slice(0, start) + '[]' + text.slice(i + 1);
    }
  }
  throw new Error('Unterminated array for ' + marker);
}
patched = clearEmbeddedArray(patched, 'let tasks = ', 19);
patched = clearEmbeddedArray(patched, 'let umbCatalog = ', 11);
new Function(patched); // Validate the generated JavaScript without executing it.
manifest.version = version;
archive.file('content.js', patched, {date:contentEntry.date});
archive.file('manifest.json', JSON.stringify(manifest, null, 2), {date:manifestEntry.date});
const output = await archive.generateAsync({type:'nodebuffer', compression:'DEFLATE', compressionOptions:{level:9}});
const releasePath = 'releases/FCRM-Chrome-' + version + '.zip';
await writeFile(releasePath, output);
await writeFile('FCRM-Chrome-3.3.zip', output);
await writeFile('extension-version.json', JSON.stringify({version, archive:releasePath, sha256:hash(output)}, null, 2) + '\n');
console.log('Prepared ' + version + ': ' + releasePath + ' sha256=' + hash(output));
