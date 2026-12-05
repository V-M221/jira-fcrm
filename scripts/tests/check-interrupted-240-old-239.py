"""Document how the published 239 BAT behaves after a killed 240 transition."""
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

sys.dont_write_bytecode=True
from fcrm_transition_test_support import prepare_bat

REPO=pathlib.Path(__file__).resolve().parents[2]
CANDIDATE=pathlib.Path(sys.argv[1]).resolve() if len(sys.argv)>1 else REPO
PWSH=os.environ.get('FCRM_TEST_PWSH') or shutil.which('pwsh')
if not PWSH or not pathlib.Path(PWSH).is_file() or not shutil.which('node'):
    raise SystemExit('PowerShell (pwsh) and Node.js are required; tests were not run.')
LAB=pathlib.Path(tempfile.mkdtemp(prefix='fcrm-interrupted-240-old-239-'))
ARCHIVE=CANDIDATE/'releases/FCRM-Chrome-3.5.240.zip'
BASE239=REPO/'releases/FCRM-Chrome-3.5.239.zip'
FILES=['manifest.json','background.js','content.js','issue-enhance.js','styles.css','popup.html','popup.js','options.html','options.js','update.bat','update.ps1']
bat,body,commit,archive_sha=prepare_bat(REPO,ARCHIVE,LAB,'3.5.240')
new_script=LAB/'new.ps1';new_script.write_bytes(body)
def get_fixture(key,url,expected):
    local=os.environ.get(key)
    if local:data=pathlib.Path(local).read_bytes()
    else:
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'FCRM-transition-test'}),timeout=30) as response:data=response.read()
    assert hashlib.sha256(data).hexdigest()==expected,'Unexpected published 239 fixture SHA-256'
    return data
old_bat=get_fixture('FCRM_TEST_OLD239_BAT','https://raw.githubusercontent.com/V-M221/jira-fcrm/2417f76171964df17bc9ecf4cc0d011fd101b03a/releases/FCRM-3.5.239-install.bat','98cc405cfbbe8047537b0d238dbed16e36a01ab1bca8f131ec849cb3c90aff36')
old_script=LAB/'old.ps1';old_script.write_bytes(old_bat.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n'))
OLDZIP=LAB/'old.zip';OLDZIP.write_bytes(get_fixture('FCRM_TEST_OLD239_ZIP','https://raw.githubusercontent.com/V-M221/jira-fcrm/737076fe1d7f8e31039a08f928514bb931d2dff3/releases/FCRM-Chrome-3.5.239.zip','adc92159b5cea789c9014c21b3d2880942a615201aedc82a091f8a9c95aa6d46'))
wrapper=LAB/'wrapper.ps1'
wrapper.write_text(r'''
function global:Invoke-WebRequest {
 param([string]$Uri,[string]$OutFile,[switch]$UseBasicParsing)
 if ($env:FCRM_EXPECT_RECOVERY) {
  $expected=Get-Content -LiteralPath $env:FCRM_ORIGINAL_INDEX -Raw | ConvertFrom-Json
  foreach($prop in $expected.PSObject.Properties) {
   if ((Get-FileHash -LiteralPath (Join-Path $env:FCRM_TARGET $prop.Name) -Algorithm SHA256).Hash -ne $prop.Value) { throw ('Not recovered before download: '+$prop.Name) }
  }
  [IO.File]::WriteAllText($env:FCRM_RECOVERED,'yes')
 }
 [IO.File]::WriteAllText($env:FCRM_NETWORK,'called')
 [IO.File]::Copy($env:FCRM_ARCHIVE,$OutFile,$true)
}
& $env:FCRM_SCRIPT -TargetPath $env:FCRM_TARGET
exit $LASTEXITCODE
''',encoding='utf-8')
updater=r'''
param([string]$ArchivePath)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead($ArchivePath)
try {
 $reader=[IO.StreamReader]::new($z.GetEntry('manifest.json').Open())
 try {$version=($reader.ReadToEnd() | ConvertFrom-Json).version} finally {$reader.Dispose()}
 if ($version -eq '3.5.239' -or (Test-Path -LiteralPath $env:FCRM_RESUME)) {
  foreach($name in @('manifest.json','background.js','content.js','issue-enhance.js','styles.css','popup.html','popup.js','options.html','options.js')) {
   [IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry($name),(Join-Path $PSScriptRoot $name),$true)
  }
  exit 0
 }
 switch ($env:FCRM_STAGE) {
  'content-first' {[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'content.js'),'PARTIAL')}
  'missing-manifest' {Remove-Item -LiteralPath (Join-Path $PSScriptRoot 'manifest.json');[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'content.js'),'PARTIAL')}
  'corrupt-manifest' {[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'manifest.json'),'{broken');[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'content.js'),'PARTIAL')}
  'after-manifest' {[IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry('manifest.json'),(Join-Path $PSScriptRoot 'manifest.json'),$true);[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'content.js'),'PARTIAL')}
 }
 [IO.File]::WriteAllText($env:FCRM_READY,'ready')
 for ($i=0;$i -lt 600;$i++) { Start-Sleep -Milliseconds 50 }
 throw 'No resume signal'
} finally {$z.Dispose()}
'''
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def snapshot(folder):return {name:sha(folder/name) if (folder/name).is_file() else None for name in FILES}
def backup_snapshot(folder):return {str(p.relative_to(folder)):sha(p) for p in folder.rglob('*') if p.is_file()}
def start(env):return subprocess.Popen([str(PWSH),'-NoLogo','-NoProfile','-File',str(wrapper)],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
def wait_marker(process,path):
 deadline=time.time()+20
 while not pathlib.Path(path).exists() and process.poll() is None and time.time()<deadline:time.sleep(.03)
 if not pathlib.Path(path).exists():
  process.kill();out,_=process.communicate();raise RuntimeError('Updater did not reach checkpoint: '+out)

for stage in ['before-write','content-first','missing-manifest','corrupt-manifest','after-manifest']:
 target=LAB/stage;target.mkdir()
 with zipfile.ZipFile(BASE239) as z:z.extractall(target)
 (target/'update.ps1').write_text(updater,encoding='utf-8')
 original=snapshot(target)
 env=dict(os.environ,TMPDIR=str(LAB),FCRM_TARGET=str(target),FCRM_SCRIPT=str(new_script),FCRM_ARCHIVE=str(ARCHIVE),FCRM_STAGE=stage,
          FCRM_READY=str(LAB/(stage+'-ready')),FCRM_RESUME=str(LAB/(stage+'-resume')),FCRM_NETWORK=str(LAB/(stage+'-network')),
          FCRM_RECOVERED=str(LAB/(stage+'-recovered')),FCRM_ORIGINAL_INDEX=str(LAB/(stage+'-original.json')))
 pathlib.Path(env['FCRM_ORIGINAL_INDEX']).write_text(json.dumps(original),encoding='utf-8')
 process=start(env);wait_marker(process,env['FCRM_READY']);partial=snapshot(target);process.kill();process.communicate(timeout=10)
 backups=list(target.glob('.fcrm-backup-3.5.240-*'));assert len(backups)==1
 backup=backups[0];assert (backup/'transition-pending.json').is_file();saved_backup=backup_snapshot(backup)
 pathlib.Path(env['FCRM_NETWORK']).unlink(missing_ok=True)
 env.update(FCRM_SCRIPT=str(old_script),FCRM_ARCHIVE=str(OLDZIP))
 process=start(env);out,_=process.communicate(timeout=30)
 (LAB/(stage+'-old-output.log')).write_text(out,encoding='utf-8')
 after_old=snapshot(target)
 assert backup_snapshot(backup)==saved_backup and (backup/'transition-pending.json').is_file(),out
 if stage in ['before-write','content-first']:
  assert process.returncode==0 and 'Готово!' in out,out
  old_backups=list(target.glob('.fcrm-backup-3.5.239-*'));assert len(old_backups)==1
  for name in FILES:
   if partial[name] is None:assert not (old_backups[0]/name).exists()
   else:assert sha(old_backups[0]/name)==partial[name],name
  print('OBSERVED: old BAT 239 completed after '+stage+' interruption; its backup preserves pre-existing files.',flush=True)
 else:
  assert process.returncode!=0 and after_old==partial and not pathlib.Path(env['FCRM_NETWORK']).exists(),out
  print('PASS: old BAT 239 refused after '+stage+' interruption without changing target files.',flush=True)
 pathlib.Path(env['FCRM_RESUME']).write_text('resume')
 pathlib.Path(env['FCRM_NETWORK']).unlink(missing_ok=True)
 env.update(FCRM_SCRIPT=str(new_script),FCRM_ARCHIVE=str(ARCHIVE),FCRM_EXPECT_RECOVERY='1')
 process=start(env);out,_=process.communicate(timeout=30)
 (LAB/(stage+'-new-output.log')).write_text(out,encoding='utf-8')
 assert process.returncode==0 and pathlib.Path(env['FCRM_RECOVERED']).exists(),out
 with zipfile.ZipFile(ARCHIVE) as expected:
  for name in FILES:assert hashlib.sha256((target/name).read_bytes()).digest()==hashlib.sha256(expected.read(name)).digest(),name
 assert not (backup/'transition-pending.json').exists() and list(backup.glob('transition-recovered-*.json'))
 snapshots=list(backup.glob('interrupted-state-*'));assert len(snapshots)==1
 for name in FILES:
  if after_old[name] is None:assert not (snapshots[0]/name).exists()
  else:assert sha(snapshots[0]/name)==after_old[name],name
 print('PASS: 240 recovered original, retained pre-recovery state and installed all 11 files after '+stage+'.',flush=True)
print('LAB='+str(LAB))
print('NOTE: old BAT 239 does not recognize 240 journals when manifest remains 239; never run it during a 240 transition.')
