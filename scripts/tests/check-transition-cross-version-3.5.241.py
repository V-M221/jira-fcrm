"""Exercise recovery of interrupted 236, 237, 238 and 239 transitions before installing 241."""
import hashlib
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

sys.dont_write_bytecode = True
from fcrm_transition_test_support import prepare_bat

REPO = pathlib.Path(__file__).resolve().parents[2]
CANDIDATE = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else REPO
PWSH = os.environ.get('FCRM_TEST_PWSH') or shutil.which('pwsh')
if not PWSH or not pathlib.Path(PWSH).is_file() or not shutil.which('node'):
    raise SystemExit('PowerShell (pwsh) and Node.js are required; tests were not run.')
LAB = pathlib.Path(tempfile.mkdtemp(prefix='fcrm-transition-cross-version-'))
ARCHIVE = CANDIDATE/'releases/FCRM-Chrome-3.5.241.zip'
BASE236 = REPO/'releases/FCRM-Chrome-3.5.236.zip'
BASE234 = REPO/'releases/FCRM-Chrome-3.5.234.zip'
BASE237 = REPO/'releases/FCRM-Chrome-3.5.237.zip'
BASE239 = REPO/'releases/FCRM-Chrome-3.5.239.zip'
assert hashlib.sha256(BASE239.read_bytes()).hexdigest()=='adc92159b5cea789c9014c21b3d2880942a615201aedc82a091f8a9c95aa6d46'
FILES = ['manifest.json','background.js','content.js','issue-enhance.js','styles.css','popup.html','popup.js','options.html','options.js','update.bat','update.ps1']
bat, body, commit, sha = prepare_bat(REPO, ARCHIVE, LAB, '3.5.241')
new_script=LAB/'new.ps1';new_script.write_bytes(body)
old_bat=(REPO/'releases/FCRM-3.5.236-install.bat').read_bytes()
assert hashlib.sha256(old_bat).hexdigest()=='bc1b1624ca05b2aef0d60b4e8b82b570789170651d634ea6a6cb11545699c9be'
old_script=LAB/'old.ps1';old_script.write_bytes(old_bat.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n'))
old_bat237=(REPO/'releases/FCRM-3.5.237-install.bat').read_bytes()
assert hashlib.sha256(old_bat237).hexdigest()=='695a91a07dae424bd685c470ef33c3a48dae853bb709dc6e811eea80868bf78d'
old_script237=LAB/'old-237.ps1';old_script237.write_bytes(old_bat237.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n'))
def pinned_old238(env_key,url,expected):
    local=os.environ.get(env_key)
    if local:data=pathlib.Path(local).read_bytes()
    else:
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'FCRM-transition-test'}),timeout=30) as response:data=response.read()
    assert hashlib.sha256(data).hexdigest()==expected,'Unexpected published 238 fixture SHA-256'
    return data
old_bat238=pinned_old238('FCRM_TEST_OLD238_BAT','https://raw.githubusercontent.com/V-M221/jira-fcrm/48d6c1c07242fe2965615d50eb72e2f7c12f4ace/releases/FCRM-3.5.238-install.bat','4ea39a506e2760f774482dd9eb1c4853d804f1fb92db6e4eb9f0a41ea3e894b2')
old_script238=LAB/'old-238.ps1';old_script238.write_bytes(old_bat238.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n'))
old_bat239=(REPO/'releases/FCRM-3.5.239-install.bat').read_bytes()
assert hashlib.sha256(old_bat239).hexdigest()=='98cc405cfbbe8047537b0d238dbed16e36a01ab1bca8f131ec849cb3c90aff36'
old_script239=LAB/'old-239.ps1';old_script239.write_bytes(old_bat239.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n'))
BASE240=REPO/'releases/FCRM-Chrome-3.5.240.zip'
assert hashlib.sha256(BASE240.read_bytes()).hexdigest()=='614bd8392e938bb12016f4129e6a6650eb1b0cdf7579d54402de7ed12a66d9a3'
old_bat240=(REPO/'releases/FCRM-3.5.240-install.bat').read_bytes()
assert hashlib.sha256(old_bat240).hexdigest()=='f5be5d3d2bedb1091242bd26d488ad4c72299e181de89b0280cd8c1198086f63'
old_script240=LAB/'old-240.ps1';old_script240.write_bytes(old_bat240.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n'))
BASE238=LAB/'published-3.5.238.zip'
BASE238.write_bytes(pinned_old238('FCRM_TEST_OLD238_ZIP','https://raw.githubusercontent.com/V-M221/jira-fcrm/8655ab6584e98c33a5e32315aa95e02d706d55b1/releases/FCRM-Chrome-3.5.238.zip','ad991b20ba630a83d276424d6108b3698274a202317c50e8780c681eebed28a3'))
wrapper=LAB/'wrapper.ps1'
wrapper.write_text(r'''
function global:Invoke-WebRequest {
    param([string]$Uri,[string]$OutFile,[switch]$UseBasicParsing)
    if ($env:FCRM_EXPECT_RECOVERY) {
        $expected=Get-Content -LiteralPath $env:FCRM_ORIGINAL_INDEX -Raw | ConvertFrom-Json
        foreach ($prop in $expected.PSObject.Properties) {
            $path=Join-Path $env:FCRM_TARGET $prop.Name
            if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $prop.Value) { throw ('Not recovered before download: '+$prop.Name) }
        }
        [IO.File]::WriteAllText($env:FCRM_RECOVERED,'yes')
    }
    [IO.File]::WriteAllText($env:FCRM_DOWNLOADED,'yes')
    [IO.File]::Copy($env:FCRM_ARCHIVE,$OutFile,$true)
}
& $env:FCRM_SCRIPT -TargetPath $env:FCRM_TARGET
exit $LASTEXITCODE
''',encoding='utf-8')
slow_updater=r'''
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

def snapshot(folder):
    return {name:hashlib.sha256((folder/name).read_bytes()).hexdigest() if (folder/name).is_file() else None for name in FILES}

def backup_snapshot(folder):
    return {str(p.relative_to(folder)):hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.rglob('*') if p.is_file()}

def env_for(target,tag,script,archive):
    return dict(os.environ,TMPDIR=str(LAB),FCRM_TARGET=str(target),FCRM_SCRIPT=str(script),FCRM_ARCHIVE=str(archive),
        FCRM_READY=str(LAB/(tag+'-ready')),FCRM_RESUME=str(LAB/(tag+'-resume')),FCRM_RECOVERED=str(LAB/(tag+'-recovered')),
        FCRM_DOWNLOADED=str(LAB/(tag+'-downloaded')),FCRM_ORIGINAL_INDEX=str(LAB/(tag+'-original.json')))

def start(env):
    return subprocess.Popen([str(PWSH),'-NoLogo','-NoProfile','-File',str(wrapper)],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)

def wait_marker(process,path):
    deadline=time.time()+20
    while not pathlib.Path(path).exists() and process.poll() is None and time.time()<deadline:time.sleep(.03)
    if not pathlib.Path(path).exists():
        process.kill();out,_=process.communicate();raise RuntimeError('Updater did not reach checkpoint: '+out)

def interrupted(tag,version):
    target=LAB/tag;target.mkdir()
    original_archive={'236':BASE234,'237':BASE236,'238':BASE237,'239':BASE237,'240':BASE239}[version]
    installed_archive={'236':BASE236,'237':BASE237,'238':BASE238,'239':BASE239,'240':BASE240}[version]
    installed_script={'236':old_script,'237':old_script237,'238':old_script238,'239':old_script239,'240':old_script240}[version]
    with zipfile.ZipFile(original_archive) as archive:archive.extractall(target)
    (target/'update.ps1').write_text(slow_updater,encoding='utf-8')
    original=snapshot(target)
    env=env_for(target,tag,installed_script,installed_archive)
    pathlib.Path(env['FCRM_ORIGINAL_INDEX']).write_text(json.dumps(original),encoding='utf-8')
    process=start(env);wait_marker(process,env['FCRM_READY'])
    partial=snapshot(target);assert partial!=original
    process.kill();process.communicate(timeout=10)
    backups=list(target.glob('.fcrm-backup-3.5.'+version+'-*'));assert len(backups)==1
    assert (backups[0]/'transition-pending.json').is_file()
    return target,env,original,partial,backups[0]

for version in ['236','237','238','239','240']:
    target,env,original,partial,old_backup=interrupted('recover_'+version,version)
    pathlib.Path(env['FCRM_RESUME']).write_text('resume')
    env=dict(env,FCRM_SCRIPT=str(new_script),FCRM_ARCHIVE=str(ARCHIVE),FCRM_EXPECT_RECOVERY='1')
    process=start(env);out,_=process.communicate(timeout=30)
    assert process.returncode==0 and pathlib.Path(env['FCRM_RECOVERED']).exists(),out
    with zipfile.ZipFile(ARCHIVE) as archive:
        for name in FILES:assert hashlib.sha256((target/name).read_bytes()).digest()==hashlib.sha256(archive.read(name)).digest(),name
    assert list(old_backup.glob('transition-recovered-*.json')) and not (old_backup/'transition-pending.json').exists()
    snapshots=list(old_backup.glob('interrupted-state-*'));assert len(snapshots)==1
    for name in FILES:assert hashlib.sha256((snapshots[0]/name).read_bytes()).hexdigest()==partial[name],name
    print('PASS: interrupted '+version+' is saved and restored before transition 241 installs all 11 files.')

for version,newer in [('236',BASE237),('237',BASE238),('238',BASE239),('239',BASE240),('240',ARCHIVE)]:
    target,env,original,partial,old_backup=interrupted('newer_than_'+version+'_journal',version)
    with zipfile.ZipFile(newer) as archive:(target/'manifest.json').write_bytes(archive.read('manifest.json'))
    before=snapshot(target);backup_before=backup_snapshot(old_backup)
    env=dict(env,FCRM_SCRIPT=str(new_script),FCRM_ARCHIVE=str(ARCHIVE))
    pathlib.Path(env['FCRM_DOWNLOADED']).unlink(missing_ok=True)
    process=start(env);out,_=process.communicate(timeout=10)
    assert process.returncode!=0 and snapshot(target)==before and backup_snapshot(old_backup)==backup_before,out
    assert str(old_backup) in out and 'новее' in out and not pathlib.Path(env['FCRM_DOWNLOADED']).exists(),out
    print('PASS: newer installation blocks restoration of pending '+version+' journal and preserves all files.')

target,env,original,partial,old_backup=interrupted('multiple_journals','236')
other=target/('.fcrm-backup-3.5.237-'+'a'*32);other.mkdir();(other/'transition-pending.json').write_text('{}',encoding='utf-8')
third=target/('.fcrm-backup-3.5.238-'+'b'*32);third.mkdir();(third/'transition-pending.json').write_text('{}',encoding='utf-8')
fourth=target/('.fcrm-backup-3.5.239-'+'c'*32);fourth.mkdir();(fourth/'transition-pending.json').write_text('{}',encoding='utf-8')
fifth=target/('.fcrm-backup-3.5.240-'+'d'*32);fifth.mkdir();(fifth/'transition-pending.json').write_text('{}',encoding='utf-8')
sixth=target/('.fcrm-backup-3.5.241-'+'e'*32);sixth.mkdir();(sixth/'transition-pending.json').write_text('{}',encoding='utf-8')
before=snapshot(target);backups_before={str(p):backup_snapshot(p) for p in [old_backup,other,third,fourth,fifth,sixth]}
env=dict(env,FCRM_SCRIPT=str(new_script),FCRM_ARCHIVE=str(ARCHIVE))
pathlib.Path(env['FCRM_DOWNLOADED']).unlink(missing_ok=True)
process=start(env);out,_=process.communicate(timeout=10)
assert process.returncode!=0 and snapshot(target)==before,out
assert all(backup_snapshot(p)==backups_before[str(p)] for p in [old_backup,other,third,fourth,fifth,sixth]),out
assert all(str(p) in out for p in [old_backup,other,third,fourth,fifth,sixth]) and not pathlib.Path(env['FCRM_DOWNLOADED']).exists(),out
print('PASS: multiple pending 236/237/238/239/240/241 journals block changes and identify all backups.')

target=LAB/'bad_marker';target.mkdir()
with zipfile.ZipFile(BASE234) as archive:archive.extractall(target)
bad=target/('.fcrm-backup-3.5.236-'+'b'*32);bad.mkdir();(bad/'transition-pending.json').mkdir()
before=snapshot(target);env=env_for(target,'bad_marker',new_script,ARCHIVE)
process=start(env);out,_=process.communicate(timeout=10)
assert process.returncode!=0 and snapshot(target)==before and str(bad) in out,out
assert not pathlib.Path(env['FCRM_DOWNLOADED']).exists(),out
print('PASS: a pending marker with an invalid file type blocks installation and identifies backup.')
print('LAB='+str(LAB))
