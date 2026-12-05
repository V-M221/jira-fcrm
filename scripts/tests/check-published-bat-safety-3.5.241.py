"""Check published 236/237/238/239 BATs against 240 with and without pending journals."""
import hashlib
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

if len(sys.argv)!=2:raise SystemExit('Usage: check-published-bat-safety-3.5.241.py BUILT_CANDIDATE_DIR')
candidate=pathlib.Path(sys.argv[1]).resolve()
pwsh=os.environ.get('FCRM_TEST_PWSH') or shutil.which('pwsh')
if not pwsh or not pathlib.Path(pwsh).is_file():raise SystemExit('PowerShell (pwsh) is required; tests were not run.')
lab=pathlib.Path(tempfile.mkdtemp(prefix='fcrm-241-old-bat-safety-'))
release241=candidate/'releases/FCRM-Chrome-3.5.241.zip'
files=['manifest.json','background.js','content.js','issue-enhance.js','styles.css','popup.html','popup.js','options.html','options.js','update.bat','update.ps1']
versions={
 '236':{'commit':'8cebedad3d9eb184d021c0997c7a01ed2c638cb5','bat_sha':'bc1b1624ca05b2aef0d60b4e8b82b570789170651d634ea6a6cb11545699c9be','before':'234','zip_sha':'bd8ee0a9bae61d64808847e16fc22a6f6c6b251b194c282a85020336bd5e6bbd'},
 '237':{'commit':'a91fcc7e081ea9272bdd97209bb13f57eafbae12','bat_sha':'695a91a07dae424bd685c470ef33c3a48dae853bb709dc6e811eea80868bf78d','before':'236','zip_sha':'caae02c2c6e67e209a1289d31da556cc921e53569241d2bf0f383805059d9e76'},
 '238':{'commit':'48d6c1c07242fe2965615d50eb72e2f7c12f4ace','bat_sha':'4ea39a506e2760f774482dd9eb1c4853d804f1fb92db6e4eb9f0a41ea3e894b2','before':'237','zip_sha':'ad991b20ba630a83d276424d6108b3698274a202317c50e8780c681eebed28a3'},
 '239':{'commit':'2417f76171964df17bc9ecf4cc0d011fd101b03a','bat_sha':'98cc405cfbbe8047537b0d238dbed16e36a01ab1bca8f131ec849cb3c90aff36','before':'237','zip_sha':'adc92159b5cea789c9014c21b3d2880942a615201aedc82a091f8a9c95aa6d46'},
 '240':{'commit':'7b20d34316edbfa3354b11d107b6317d96cca6aa','bat_sha':'f5be5d3d2bedb1091242bd26d488ad4c72299e181de89b0280cd8c1198086f63','before':'239','zip_sha':'614bd8392e938bb12016f4129e6a6650eb1b0cdf7579d54402de7ed12a66d9a3'},
}
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def snapshot(folder):return {name:sha(folder/name) for name in files}
def backup_snapshot(folder):return {str(p.relative_to(folder)):sha(p) for p in folder.rglob('*') if p.is_file()}
wrapper=lab/'wrapper.ps1'
wrapper.write_text(r'''
function global:Invoke-WebRequest {
    param([string]$Uri,[string]$OutFile,[switch]$UseBasicParsing)
    [IO.File]::WriteAllText($env:FCRM_TEST_NETWORK,'called')
    if ($env:FCRM_TEST_DENY -eq '1') { throw 'Unexpected network request' }
    [IO.File]::Copy($env:FCRM_TEST_ARCHIVE,$OutFile,$true)
}
& $env:FCRM_TEST_SCRIPT -TargetPath $env:FCRM_TEST_TARGET
exit $LASTEXITCODE
''',encoding='utf-8')
slow=r'''
param([string]$ArchivePath)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead($ArchivePath)
try {
 [IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry('manifest.json'),(Join-Path $PSScriptRoot 'manifest.json'),$true)
 [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'content.js'),'PARTIAL')
 [IO.File]::WriteAllText($env:FCRM_TEST_READY,'ready')
 for ($i=0; $i -lt 600 -and -not (Test-Path -LiteralPath $env:FCRM_TEST_RESUME); $i++) { Start-Sleep -Milliseconds 50 }
 if (-not (Test-Path -LiteralPath $env:FCRM_TEST_RESUME)) { throw 'No resume signal' }
} finally { $z.Dispose() }
exit 0
'''
def env_for(target,script,archive,tag,deny):
    return dict(os.environ,TMPDIR=str(lab),FCRM_TEST_TARGET=str(target),FCRM_TEST_SCRIPT=str(script),FCRM_TEST_ARCHIVE=str(archive),
      FCRM_TEST_NETWORK=str(lab/(tag+'-network')),FCRM_TEST_READY=str(lab/(tag+'-ready')),FCRM_TEST_RESUME=str(lab/(tag+'-resume')),FCRM_TEST_DENY='1' if deny else '0')
def start(env):
    return subprocess.Popen([str(pwsh),'-NoLogo','-NoProfile','-File',str(wrapper)],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
def wait_marker(process,path):
    deadline=time.time()+20
    while not pathlib.Path(path).exists() and process.poll() is None and time.time()<deadline:time.sleep(.03)
    if not pathlib.Path(path).exists():
        process.kill();out,_=process.communicate();raise RuntimeError('Old updater did not reach checkpoint: '+out)

for version,info in versions.items():
    bat_name='FCRM-3.5.'+version+'-install.bat'
    url='https://raw.githubusercontent.com/V-M221/jira-fcrm/'+info['commit']+'/releases/'+bat_name
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'FCRM-release-check'}),timeout=30) as response:bat=response.read()
    assert hashlib.sha256(bat).hexdigest()==info['bat_sha']
    if version!='238':assert bat==(candidate/'releases'/bat_name).read_bytes()
    body=bat.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n')
    script=lab/('published-'+version+'.ps1');script.write_bytes(body)
    if version=='238':
        oldzip=lab/'published-3.5.238.zip'
        old_url='https://raw.githubusercontent.com/V-M221/jira-fcrm/8655ab6584e98c33a5e32315aa95e02d706d55b1/releases/FCRM-Chrome-3.5.238.zip'
        with urllib.request.urlopen(urllib.request.Request(old_url,headers={'User-Agent':'FCRM-release-check'}),timeout=30) as response:oldzip.write_bytes(response.read())
    else:oldzip=candidate/('releases/FCRM-Chrome-3.5.'+version+'.zip')
    assert sha(oldzip)==info['zip_sha']

    target=lab/('direct-'+version);target.mkdir()
    with zipfile.ZipFile(release241) as z:z.extractall(target)
    before=snapshot(target);env=env_for(target,script,oldzip,'direct-'+version,True)
    process=start(env);out,_=process.communicate(timeout=20)
    assert process.returncode!=0 and 'новее' in out and 'Готово!' not in out and snapshot(target)==before,out
    assert not pathlib.Path(env['FCRM_TEST_NETWORK']).exists(),out
    print('PASS: published '+version+' BAT refuses installed 241 before network; 11 files unchanged.',flush=True)

    target=lab/('journal-'+version);target.mkdir()
    with zipfile.ZipFile(candidate/('releases/FCRM-Chrome-3.5.'+info['before']+'.zip')) as z:z.extractall(target)
    (target/'update.ps1').write_text(slow,encoding='utf-8')
    env=env_for(target,script,oldzip,'journal-'+version,False)
    process=start(env);wait_marker(process,env['FCRM_TEST_READY']);process.kill();process.communicate(timeout=10)
    backups=list(target.glob('.fcrm-backup-3.5.'+version+'-*'));assert len(backups)==1
    backup=backups[0];assert (backup/'transition-pending.json').is_file()
    with zipfile.ZipFile(release241) as z:z.extractall(target)
    before=snapshot(target);saved_backup=backup_snapshot(backup)
    pathlib.Path(env['FCRM_TEST_NETWORK']).unlink(missing_ok=True);env['FCRM_TEST_DENY']='1'
    process=start(env);out,_=process.communicate(timeout=20)
    assert process.returncode!=0 and 'новее' in out and 'Готово!' not in out and snapshot(target)==before,out
    assert backup_snapshot(backup)==saved_backup and str(backup) in out and not pathlib.Path(env['FCRM_TEST_NETWORK']).exists(),out
    print('PASS: published '+version+' BAT refuses installed 241 before recovery; 11 files and real pending journal unchanged.',flush=True)
    print('VERIFIED_BAT_'+version+'_SHA256='+info['bat_sha'],flush=True)
print('TESTED_241_ZIP_SHA256='+sha(release241))
print('LAB='+str(lab))
print('NOTE: downloaded BAT bodies executed with -TargetPath in Linux PowerShell; network during journal creation was mocked, Windows owner not tested.')
