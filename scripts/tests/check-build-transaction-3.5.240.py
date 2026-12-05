"""Exercise build preflight and rollback using disposable copies of a built project."""
import hashlib
import os
import pathlib
import shutil
import stat
import subprocess
import sys
import tempfile

SOURCE=pathlib.Path(sys.argv[1]).resolve() if len(sys.argv)>1 else pathlib.Path(__file__).resolve().parents[2]
if not shutil.which('node') or not (SOURCE/'releases/FCRM-Chrome-3.5.240.zip').is_file():
    raise SystemExit('Node.js and a built 3.5.240 candidate are required; tests were not run.')
LAB=pathlib.Path(tempfile.mkdtemp(prefix='fcrm-240-build-transaction-'))

def copy_candidate(name):
    target=LAB/name
    shutil.copytree(SOURCE,target,symlinks=True)
    source=target/'src/services/slideEditor.js'
    text=source.read_text(encoding='utf-8')
    marker='export function createSlideEditor() {'
    assert text.count(marker)==1
    source.chmod(source.stat().st_mode | stat.S_IWUSR)
    source.write_text(text.replace(marker,marker+'\n  // QA transaction marker'),encoding='utf-8')
    (target/'FCRM-Chrome-3.3/qa-user-file').write_text('must be preserved',encoding='utf-8')
    return target

def snapshot(target, metadata=True):
    files=[target/'FCRM-Chrome-3.3.zip',target/'releases/FCRM-Chrome-3.5.240.zip']
    if metadata:files.append(target/'extension-version.json')
    files.extend(p for p in (target/'FCRM-Chrome-3.3').iterdir() if p.is_file())
    return {str(p.relative_to(target)):hashlib.sha256(p.read_bytes()).hexdigest() for p in files}

def run(target, inject=None):
    command=['node']
    if inject:
        (target/'qa-inject.mjs').write_text(inject,encoding='utf-8')
        command.extend(['--import','./qa-inject.mjs'])
    command.append('scripts/build-release-3.5.240.mjs')
    return subprocess.run(command,cwd=target,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=60)

target=copy_candidate('metadata_directory')
(target/'extension-version.json').unlink();(target/'extension-version.json').mkdir()
before=snapshot(target,metadata=False);result=run(target)
assert result.returncode!=0 and snapshot(target,metadata=False)==before,result.stdout
print('PASS: invalid metadata destination is rejected before changing other outputs.')

target=copy_candidate('rename_failure');before=snapshot(target)
failure="""import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module';
let n=0; const original=fs.promises.rename;
fs.promises.rename=async (...args) => { if (++n===3) throw new Error('injected rename failure'); return original(...args); };
syncBuiltinESMExports();
"""
result=run(target,failure)
assert result.returncode!=0 and 'injected rename failure' in result.stdout and snapshot(target)==before,result.stdout
print('PASS: failure during output replacement restores all outputs and preserves unrelated files.')

target=copy_candidate('rollback_failure')
failure="""import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module';
let n=0; const original=fs.promises.rename;
fs.promises.rename=async (...args) => { ++n; if (n===3 || n===4) throw new Error('injected failure'); return original(...args); };
syncBuiltinESMExports();
"""
result=run(target,failure)
stages=list(target.glob('.release-3.5.240-stage-*'))
assert result.returncode!=0 and 'Could not restore' in result.stdout and len(stages)==1,result.stdout
assert str(stages[0]) in result.stdout and list(stages[0].glob('old-*')),result.stdout
print('PASS: failed rollback is reported and its staging backups remain available.')

target=copy_candidate('bad_updater');before=snapshot(target)
with (target/'scripts/update-3.5.237.ps1').open('ab') as stream:stream.write(b'\n# tampered')
result=run(target)
assert result.returncode!=0 and 'Unexpected updated updater source' in result.stdout and snapshot(target)==before,result.stdout
print('PASS: changed updater source is rejected before changing outputs.')

target=copy_candidate('missing_updater_bom');before=snapshot(target)
updater=target/'scripts/update-3.5.237.ps1';data=updater.read_bytes()
assert data.startswith(b'\xef\xbb\xbf')
updater.write_bytes(data[3:])
result=run(target)
assert result.returncode!=0 and 'Updater must be UTF-8 with BOM' in result.stdout and snapshot(target)==before,result.stdout
print('PASS: updater without UTF-8 BOM is rejected before changing outputs.')

target=copy_candidate('invalid_updater_messages');before=snapshot(target)
updater=target/'scripts/update-3.5.237.ps1';data=updater.read_bytes()
message='Ошибка обновления:'.encode('utf-8');assert data.count(message)==1
updater.write_bytes(data.replace(message,b'BAD MESSAGE'))
result=run(target)
assert result.returncode!=0 and 'Updater must contain valid Russian messages' in result.stdout and snapshot(target)==before,result.stdout
print('PASS: updater with corrupted Russian messages is rejected before changing outputs.')
print('LAB='+str(LAB))
