import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';

const version = '3.5.224';
const hash = data => createHash('sha256').update(data).digest('hex');
const base = await readFile('releases/FCRM-Chrome-3.5.223.zip');
if (hash(base) !== '448d87f62b8e6a750a62263d39d5b858fcfac58530669af95fc954831d2828b7') throw new Error('Unexpected base archive');
const archive = await JSZip.loadAsync(base, {checkCRC32:true});
const manifestEntry = archive.file('manifest.json');
const manifest = JSON.parse(await manifestEntry.async('string'));
if (manifest.version !== '3.5.223') throw new Error('Unexpected manifest version');
const dir = await mkdtemp(resolve('.release-3.5.224-'));
try {
  for (const name of ['content', 'background']) {
    const entry = archive.file(name + '.js');
    const file = join(dir, name + '.js');
    await writeFile(file, await entry.async('string'));
    execFileSync('patch', ['--batch', '--fuzz=0', file, '-i', resolve(`scripts/release-3.5.224-${name}.patch`)], {stdio:'pipe'});
    let source = await readFile(file, 'utf8');
    if (name === 'content') {
      if ((source.match(/3\.5\.223/g) || []).length !== 3) throw new Error('Unexpected embedded version count');
      source = source.replaceAll('3.5.223', version);
    }
    new Function(source);
    archive.file(name + '.js', source, {date:entry.date});
  }
} finally { await rm(dir, {recursive:true, force:true}); }
manifest.version = version;
archive.file('manifest.json', JSON.stringify(manifest, null, 2), {date:manifestEntry.date});
const output = await archive.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}});
const path = `releases/FCRM-Chrome-${version}.zip`;
await writeFile(path,output);
await writeFile('FCRM-Chrome-3.3.zip',output);
await writeFile('extension-version.json',JSON.stringify({version,archive:path,sha256:hash(output)},null,2)+'\n');
console.log(`Prepared ${version}: ${path} sha256=${hash(output)}`);
