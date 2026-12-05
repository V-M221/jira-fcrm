import hashlib
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import time
import zipfile

import shutil
sys.dont_write_bytecode = True
from fcrm_transition_test_support import prepare_bat

REPO = pathlib.Path(__file__).resolve().parents[2]
CANDIDATE = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else REPO
PWSH = os.environ.get('FCRM_TEST_PWSH') or shutil.which('pwsh')
if not PWSH or not pathlib.Path(PWSH).is_file():
    raise SystemExit('PowerShell (pwsh) not found; set FCRM_TEST_PWSH to its executable. Tests were not run.')
if not shutil.which('node'):
    raise SystemExit('Node.js not found; tests were not run.')
ARCHIVE=CANDIDATE/'releases/FCRM-Chrome-3.5.240.zip'
BASE=REPO/'releases/FCRM-Chrome-3.5.234.zip'
FILES=['manifest.json','background.js','content.js','issue-enhance.js','styles.css','popup.html','popup.js','options.html','options.js','update.bat','update.ps1']
LAB=pathlib.Path(tempfile.mkdtemp(prefix='fcrm-transition-lock-'))
TEMP=LAB
bat, body, commit, sha = prepare_bat(REPO, ARCHIVE, LAB, '3.5.240')
script=LAB/'transition.ps1'
script.write_bytes(body)
wrapper=LAB/'wrapper.ps1'
wrapper.write_text(r'''
$ErrorActionPreference='Stop'
function global:Invoke-WebRequest {
    param([string]$Uri,[string]$OutFile,[switch]$UseBasicParsing)
    if ($env:FCRM_EXPECT_RECOVERY) {
        $expected=Get-Content -LiteralPath $env:FCRM_ORIGINAL_INDEX -Raw | ConvertFrom-Json
        foreach ($prop in $expected.PSObject.Properties) {
            $p=Join-Path $env:FCRM_TARGET $prop.Name
            if ((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $prop.Value) { throw ('Not recovered before download: '+$prop.Name) }
        }
        [IO.File]::WriteAllText($env:FCRM_RECOVERED,'yes')
    }
    [IO.File]::Copy($env:FCRM_ARCHIVE,$OutFile,$true)
}
& $env:FCRM_SCRIPT -TargetPath $env:FCRM_TARGET
exit $LASTEXITCODE
''',encoding='utf-8')
old_updater=r'''
param([string]$ArchivePath)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead($ArchivePath)
try {
    [IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry('manifest.json'),(Join-Path $PSScriptRoot 'manifest.json'),$true)
    [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'content.js'),'PARTIAL')
    [IO.File]::WriteAllText($env:FCRM_READY,'ready')
    for ($i=0; $i -lt 600 -and -not (Test-Path -LiteralPath $env:FCRM_RESUME); $i++) { Start-Sleep -Milliseconds 50 }
    if (-not (Test-Path -LiteralPath $env:FCRM_RESUME)) { throw 'No resume signal' }
    foreach($name in @('background.js','content.js','issue-enhance.js','styles.css','popup.html','popup.js','options.html','options.js')) {
        [IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry($name),(Join-Path $PSScriptRoot $name),$true)
    }
} finally { $z.Dispose() }
exit 0
'''

def target(name):
    t=LAB/name;t.mkdir()
    with zipfile.ZipFile(BASE) as z:z.extractall(t)
    (t/'update.ps1').write_text(old_updater,encoding='utf-8')
    return t

def snapshot(t):
    return {n:hashlib.sha256((t/n).read_bytes()).hexdigest() if (t/n).is_file() else None for n in FILES}

def env_for(t,tag,**extra):
    d=dict(os.environ,TMPDIR=str(TEMP),FCRM_ARCHIVE=str(ARCHIVE),FCRM_SCRIPT=str(script),FCRM_TARGET=str(t),
           FCRM_READY=str(LAB/(tag+'-ready')),FCRM_RESUME=str(LAB/(tag+'-resume')),FCRM_RECOVERED=str(LAB/(tag+'-recovered')),
           FCRM_ORIGINAL_INDEX=str(LAB/(tag+'-original.json')))
    d.update(extra);return d

def start(e):
    return subprocess.Popen([str(PWSH),'-NoLogo','-NoProfile','-File',str(wrapper)],env=e,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)

def wait_marker(p,marker):
    deadline=time.time()+20
    while not pathlib.Path(marker).exists() and p.poll() is None and time.time()<deadline:time.sleep(.03)
    if not pathlib.Path(marker).exists():
        p.kill();out,_=p.communicate();raise RuntimeError('Updater did not reach checkpoint: '+out)

def assert_final(t):
    with zipfile.ZipFile(ARCHIVE) as z:
        for name in FILES:
            assert hashlib.sha256((t/name).read_bytes()).digest()==hashlib.sha256(z.read(name)).digest(),name

t=target('race'); e=env_for(t,'race');p1=start(e);wait_marker(p1,e['FCRM_READY'])
partial=snapshot(t);p2=start(e);out2,_=p2.communicate(timeout=10)
assert p2.returncode!=0 and 'блокировк' in out2.lower(),out2
assert snapshot(t)==partial,'Second transition changed target while lock held'
pathlib.Path(e['FCRM_RESUME']).write_text('resume')
out1,_=p1.communicate(timeout=20)
assert p1.returncode==0,out1
assert_final(t)
print('PASS: simultaneous transition refuses second instance before target writes; first completes consistently.')

t=target('crash');e=env_for(t,'crash');original=snapshot(t);pathlib.Path(e['FCRM_ORIGINAL_INDEX']).write_text(json.dumps(original),encoding='utf-8')
p=start(e);wait_marker(p,e['FCRM_READY']);partial=snapshot(t);assert partial!=original
p.kill();p.communicate(timeout=10)
assert (t/'.fcrm-transition.lock').exists(),'Expected persistent lock file'
backups=list(t.glob('.fcrm-backup-3.5.240-*'));assert len(backups)==1
assert (backups[0]/'transition-pending.json').exists(),'Expected crash journal'
pathlib.Path(e['FCRM_RESUME']).write_text('resume')
e2=dict(e,FCRM_EXPECT_RECOVERY='1')
p=start(e2);out,_=p.communicate(timeout=25)
assert p.returncode==0,out
assert pathlib.Path(e['FCRM_RECOVERED']).exists(),'Pre-download recovery was not verified'
assert_final(t)
assert not (backups[0]/'transition-pending.json').exists()
assert list(backups[0].glob('transition-recovered-*.json'))
snapshots=list(backups[0].glob('interrupted-state-*'));assert len(snapshots)==1
for name in FILES:
    assert hashlib.sha256((snapshots[0]/name).read_bytes()).hexdigest()==partial[name],name
print('PASS: killed process releases OS lock; next run verifies and restores original before install, preserving interrupted state.')
for state in ['missing','corrupt','empty_object']:
    t=target('manifest_'+state);e=env_for(t,'manifest-'+state);original=snapshot(t)
    pathlib.Path(e['FCRM_ORIGINAL_INDEX']).write_text(json.dumps(original),encoding='utf-8')
    p=start(e);wait_marker(p,e['FCRM_READY']);p.kill();p.communicate(timeout=10)
    manifest=t/'manifest.json'
    if state=='missing':manifest.unlink()
    elif state=='corrupt':manifest.write_text('{broken',encoding='utf-8')
    else:manifest.write_text('{}',encoding='utf-8')
    partial=snapshot(t);backups=list(t.glob('.fcrm-backup-3.5.240-*'));assert len(backups)==1
    pathlib.Path(e['FCRM_RESUME']).write_text('resume')
    p=start(dict(e,FCRM_EXPECT_RECOVERY='1'));out,_=p.communicate(timeout=25)
    assert p.returncode==0,out
    assert pathlib.Path(e['FCRM_RECOVERED']).exists(),out
    assert_final(t)
    snapshots=list(backups[0].glob('interrupted-state-*'));assert len(snapshots)==1
    saved=snapshots[0]/'manifest.json'
    if state=='missing':assert not saved.exists()
    else:assert hashlib.sha256(saved.read_bytes()).hexdigest()==partial['manifest.json']
    print('PASS: '+state+' manifest after crash is recovered before reinstall.')

t=target('newer_after_crash');e=env_for(t,'newer-after-crash');p=start(e);wait_marker(p,e['FCRM_READY']);p.kill();p.communicate(timeout=10)
manifest=json.loads((t/'manifest.json').read_text('utf-8-sig'));manifest['version']='3.5.241';(t/'manifest.json').write_text(json.dumps(manifest),encoding='utf-8')
newer=snapshot(t);backups=list(t.glob('.fcrm-backup-3.5.240-*'));assert len(backups)==1
pending=backups[0]/'transition-pending.json';journal_hash=hashlib.sha256(pending.read_bytes()).hexdigest()
p=start(e);out,_=p.communicate(timeout=10)
assert p.returncode!=0 and snapshot(t)==newer,out
assert hashlib.sha256(pending.read_bytes()).hexdigest()==journal_hash
assert 'новее' in out,out
print('PASS: newer valid manifest after crash blocks recovery and preserves pending backup.')

for state in ['newer_partial','foreign']:
    t=target(state+'_after_crash');e=env_for(t,state+'-after-crash')
    p=start(e);wait_marker(p,e['FCRM_READY']);p.kill();p.communicate(timeout=10)
    value={'version':'3.5.241'} if state=='newer_partial' else {'version':'3.5.240','manifest_version':3,'short_name':'Other extension'}
    (t/'manifest.json').write_text(json.dumps(value),encoding='utf-8')
    before=snapshot(t);backups=list(t.glob('.fcrm-backup-3.5.240-*'));assert len(backups)==1
    backup=backups[0]
    backup_before={str(path.relative_to(backup)):hashlib.sha256(path.read_bytes()).hexdigest() for path in backup.rglob('*') if path.is_file()}
    p=start(e);out,_=p.communicate(timeout=10)
    assert p.returncode!=0 and snapshot(t)==before,out
    assert str(backup) in out,out
    assert ('новее' if state=='newer_partial' else 'не похожа') in out,out
    backup_after={str(path.relative_to(backup)):hashlib.sha256(path.read_bytes()).hexdigest() for path in backup.rglob('*') if path.is_file()}
    assert backup_after==backup_before,out
    print('PASS: '+state+' manifest blocks recovery, reports and preserves the pending backup.')

t=target('bad_journal');e=env_for(t,'bad-journal');original=snapshot(t)
bad=t/('.fcrm-backup-3.5.240-'+'a'*32);bad.mkdir();(bad/'transition-pending.json').write_text('{broken',encoding='utf-8')
p=start(e);out,_=p.communicate(timeout=10)
assert p.returncode!=0 and snapshot(t)==original,out
assert str(bad) in out,out
assert (bad/'transition-pending.json').exists()
print('PASS: corrupted pending journal stops before modifying extension and identifies backup.')

t=target('bad_backup');e=env_for(t,'bad-backup');p=start(e);wait_marker(p,e['FCRM_READY']);partial=snapshot(t);p.kill();p.communicate(timeout=10)
backups=list(t.glob('.fcrm-backup-3.5.240-*'));assert len(backups)==1
(backups[0]/'content.js').write_text('CORRUPTED BACKUP',encoding='utf-8')
p=start(e);out,_=p.communicate(timeout=10)
assert p.returncode!=0 and snapshot(t)==partial,out
assert str(backups[0]) in out,out
assert (backups[0]/'transition-pending.json').exists()
print('PASS: corrupted pending backup stops before modifying partially installed files and identifies backup.')

print('LAB='+str(LAB))
