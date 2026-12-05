import hashlib
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import warnings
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
LAB = pathlib.Path(tempfile.mkdtemp(prefix='fcrm-transition-test-'))
TEMP = LAB
EXPECTED = CANDIDATE / 'releases/FCRM-Chrome-3.5.241.zip'
BASE = REPO / 'releases/FCRM-Chrome-3.5.234.zip'
BASE236 = REPO / 'releases/FCRM-Chrome-3.5.236.zip'
BASE237 = REPO / 'releases/FCRM-Chrome-3.5.237.zip'
BASE239 = REPO / 'releases/FCRM-Chrome-3.5.239.zip'
FILES = ['manifest.json','background.js','content.js','issue-enhance.js','styles.css','popup.html','popup.js','options.html','options.js','update.bat','update.ps1']
with zipfile.ZipFile(EXPECTED) as archive:
    packaged_updater=archive.read('update.ps1')
assert packaged_updater.startswith(b'\xef\xbb\xbf'),'Packaged updater must start with UTF-8 BOM'
assert packaged_updater==(REPO/'scripts/update-3.5.237.ps1').read_bytes(),'Packaged updater differs from the verified 237 source'
with zipfile.ZipFile(BASE237) as archive:assert packaged_updater==archive.read('update.ps1'),'Updater changed from 237'
updater_text=packaged_updater.decode('utf-8-sig')
for message in ['Готово! Версия расширения:','Скачанный архив старее установленной версии FCRM.','Ошибка обновления:']:
    assert message in updater_text,'Packaged updater has missing or corrupted Russian text: '+message
print('PASS: packaged updater has UTF-8 BOM, exact source bytes and intact Russian messages.')
bat, body, COMMIT, candidate_sha = prepare_bat(REPO, EXPECTED, LAB, '3.5.241')
url = 'https://raw.githubusercontent.com/V-M221/jira-fcrm/' + COMMIT + '/releases/FCRM-Chrome-3.5.241.zip'
legacy_updater = (REPO / 'scripts/fixtures/update-3.5.184.ps1').read_bytes()
BASE238 = LAB/'synthetic-3.5.238.zip'
with zipfile.ZipFile(BASE237) as source,zipfile.ZipFile(BASE238,'w') as destination:
    for info in source.infolist():
        data=source.read(info.filename)
        if info.filename=='manifest.json':
            manifest=json.loads(data);manifest['version']='3.5.238';data=json.dumps(manifest).encode('utf-8')
        destination.writestr(info.filename,data)

script=LAB/'transition.ps1';script.write_bytes(body)
wrapper=LAB/'run.ps1'
wrapper.write_text(r'''
$ErrorActionPreference='Stop'
$global:fcrmInjected=$false
function global:Invoke-WebRequest {
    param([string]$Uri,[string]$OutFile,[switch]$UseBasicParsing)
    if ($Uri -cne $env:FCRM_TEST_URL) { throw 'Unexpected download URL' }
    [IO.File]::Copy($env:FCRM_TEST_ARCHIVE,$OutFile,$true)
}
if ($env:FCRM_TEST_FAULT) {
    function global:Copy-Item {
        [CmdletBinding()]
        param([string]$LiteralPath,[string]$Destination,[switch]$Force)
        $updater=Join-Path $env:FCRM_TEST_TARGET 'update.ps1'
        $content=Join-Path $env:FCRM_TEST_TARGET 'content.js'
        if ($env:FCRM_TEST_FAULT -eq 'backup' -and -not $global:fcrmInjected -and $Destination -like '*fcrm-backup-*' -and $Destination -like '*content.js') {
            $global:fcrmInjected=$true
            throw 'Injected backup failure'
        }
        if (($env:FCRM_TEST_FAULT -eq 'replace' -or $env:FCRM_TEST_FAULT -eq 'rollback') -and -not $global:fcrmInjected -and $Destination -eq $updater) {
            $global:fcrmInjected=$true
            throw 'Injected replacement failure'
        }
        if ($env:FCRM_TEST_FAULT -eq 'rollback' -and $global:fcrmInjected -and $Destination -eq $content -and $LiteralPath -like '*fcrm-backup-*') {
            throw 'Injected rollback failure'
        }
        Microsoft.PowerShell.Management\Copy-Item @PSBoundParameters
    }
}
& $env:FCRM_TEST_SCRIPT -TargetPath $env:FCRM_TEST_TARGET
exit $LASTEXITCODE
''',encoding='utf-8')
env_base=dict(os.environ,TMPDIR=str(TEMP),FCRM_TEST_SCRIPT=str(script),FCRM_TEST_ARCHIVE=str(EXPECTED),FCRM_TEST_URL=url)

def make_target(name, *, missing_bat=False, fake_updater=False):
    target=LAB/name;target.mkdir()
    with zipfile.ZipFile(BASE) as z:z.extractall(target)
    (target/'update.ps1').write_bytes(legacy_updater)
    if missing_bat:(target/'update.bat').unlink()
    if fake_updater:
        (target/'update.ps1').write_text("param([string]$ArchivePath)\nSet-Content -LiteralPath (Join-Path $PSScriptRoot 'content.js') -Value 'BROKEN'\nexit 1\n",encoding='utf-8')
    return target

def snapshot(target):
    return {name:hashlib.sha256((target/name).read_bytes()).hexdigest() if (target/name).is_file() else None for name in FILES}

def invoke(target, *, archive=EXPECTED, fault='', scriptpath=script):
    env=dict(env_base,FCRM_TEST_TARGET=str(target),FCRM_TEST_ARCHIVE=str(archive),FCRM_TEST_FAULT=fault,FCRM_TEST_SCRIPT=str(scriptpath))
    return subprocess.run([str(PWSH),'-NoLogo','-NoProfile','-File',str(wrapper)],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=60)

def expect_failure(result, label):
    if result.returncode==0:raise AssertionError(label+' unexpectedly succeeded:\n'+result.stdout)
    if 'Готово!' in result.stdout:raise AssertionError(label+' displayed premature success:\n'+result.stdout)

loader_line=next(line for line in bat.read_text('utf-8').splitlines() if ' -Command "' in line)
loader=loader_line.split(' -Command "',1)[1][:-1]
launch_bat=LAB/'transition-launcher-test.bat'
launcher_text=bat.read_text('utf-8').replace("(Join-Path ([Environment]::GetFolderPath('Desktop')) 'fin_jira')",'$env:FCRM_TEST_TARGET')
assert launcher_text!=bat.read_text('utf-8')
launch_bat.write_text(launcher_text,encoding='utf-8')
prelude="function global:Invoke-WebRequest { param([string]$Uri,[string]$OutFile,[switch]$UseBasicParsing); if($Uri -cne $env:FCRM_TEST_URL){throw 'Unexpected URL'}; [IO.File]::Copy($env:FCRM_TEST_ARCHIVE,$OutFile,$true) }; "
target=make_target('launcher_success');e=dict(env_base,FCRM_TEST_TARGET=str(target),FCRM_TRANSITION_BAT=str(launch_bat))
r=subprocess.run([str(PWSH),'-NoLogo','-NoProfile','-Command',prelude+loader],env=e,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=60)
assert r.returncode==0 and snapshot(target)['manifest.json']==hashlib.sha256(zipfile.ZipFile(EXPECTED).read('manifest.json')).hexdigest(),r.stdout
print('PASS: generated batch launcher invokes its embedded PowerShell and propagates success (test-only target override).')
target=make_target('launcher_failure');manifest=json.loads((target/'manifest.json').read_text('utf-8-sig'));manifest['version']='3.5.242';(target/'manifest.json').write_text(json.dumps(manifest),encoding='utf-8');before=snapshot(target)
e=dict(env_base,FCRM_TEST_TARGET=str(target),FCRM_TRANSITION_BAT=str(launch_bat))
r=subprocess.run([str(PWSH),'-NoLogo','-NoProfile','-Command',prelude+loader],env=e,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=60)
assert r.returncode!=0 and snapshot(target)==before,r.stdout
print('PASS: generated batch launcher propagates failure without changing target.')

target=make_target('success'); before=snapshot(target)
r=invoke(target)
if r.returncode:raise AssertionError('success failed:\n'+r.stdout)
assert r.stdout.count('Готово!')==1 and 'Готово! Версия расширения:' not in r.stdout,r.stdout
with zipfile.ZipFile(EXPECTED) as z:
    after=snapshot(target)
    for name in FILES:assert after[name]==hashlib.sha256(z.read(name)).hexdigest(),name
backups=list(target.glob('.fcrm-backup-3.5.241-*'));assert len(backups)==1
for name in FILES:assert hashlib.sha256((backups[0]/name).read_bytes()).hexdigest()==before[name],name
assert json.loads((target/'manifest.json').read_text('utf-8-sig'))['version']=='3.5.241'
print('PASS: legacy updater → 3.5.241, all 11 files match, full prior backup exists.')

stale_wrapper=LAB/'stale.ps1'
stale_meta=json.dumps({'version':'3.5.234','archive':'releases/FCRM-Chrome-3.5.234.zip','sha256':hashlib.sha256(BASE.read_bytes()).hexdigest()})
stale_wrapper.write_text(r'''
function global:Invoke-WebRequest {
    param([string]$Uri,[string]$OutFile,[switch]$UseBasicParsing)
    if ($Uri -like '*extension-version.json*') {
        if ($env:FCRM_STALE_NO_METADATA) { throw 'Injected metadata outage' }
        return [pscustomobject]@{Content=$env:FCRM_STALE_METADATA}
    }
    [IO.File]::Copy($env:FCRM_STALE_ARCHIVE,$OutFile,$true)
}
& (Join-Path $env:FCRM_TEST_TARGET 'update.ps1')
exit $LASTEXITCODE
''',encoding='utf-8')
snapshot_installed=snapshot(target)
e=dict(os.environ,FCRM_TEST_TARGET=str(target),FCRM_STALE_METADATA=stale_meta,FCRM_STALE_ARCHIVE=str(BASE),TMPDIR=str(TEMP))
r=subprocess.run([str(PWSH),'-NoLogo','-NoProfile','-File',str(stale_wrapper)],env=e,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=60)
assert r.returncode!=0 and snapshot(target)==snapshot_installed,r.stdout
assert 'старее' in r.stdout,r.stdout
print('PASS: upgraded ordinary updater rejects stale 3.5.234 without changes.')

e['FCRM_STALE_NO_METADATA']='1'
r=subprocess.run([str(PWSH),'-NoLogo','-NoProfile','-File',str(stale_wrapper)],env=e,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=60)
assert r.returncode!=0 and snapshot(target)==snapshot_installed,r.stdout
assert 'старее' in r.stdout,r.stdout
print('PASS: upgraded updater also rejects stale fallback ZIP if metadata is unavailable.')

for older in [BASE,BASE236,BASE237,BASE238,BASE239]:
    r=subprocess.run([str(PWSH),'-NoLogo','-NoProfile','-File',str(target/'update.ps1'),'-ArchivePath',str(older)],env=dict(os.environ,TMPDIR=str(TEMP)),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=60)
    assert r.returncode!=0 and snapshot(target)==snapshot_installed and 'Ошибка обновления: Скачанный архив старее установленной версии FCRM.' in r.stdout,r.stdout
print('PASS: upgraded updater rejects local 3.5.234, 3.5.236, 3.5.237 synthetic 3.5.238 and published 3.5.239 without changing files.')

r=subprocess.run([str(PWSH),'-NoLogo','-NoProfile','-File',str(target/'update.ps1'),'-ArchivePath',str(EXPECTED)],env=dict(os.environ,TMPDIR=str(TEMP)),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=60)
assert r.returncode==0 and snapshot(target)==snapshot_installed and 'Готово! Версия расширения: 3.5.241' in r.stdout,r.stdout
print('PASS: upgraded updater accepts the same local version without changing files.')

old_bat=(REPO/'releases/FCRM-3.5.236-install.bat').read_bytes()
assert hashlib.sha256(old_bat).hexdigest()=='bc1b1624ca05b2aef0d60b4e8b82b570789170651d634ea6a6cb11545699c9be'
old_script=LAB/'published-transition-236.ps1'
old_script.write_bytes(old_bat.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n'))
r=invoke(target,scriptpath=old_script)
expect_failure(r,'published 236 transition against 240');assert snapshot(target)==snapshot_installed,r.stdout
assert 'новее' in r.stdout,r.stdout
print('PASS: published 3.5.236 transition refuses installed 3.5.241 without changing files.')

old_bat237=(REPO/'releases/FCRM-3.5.237-install.bat').read_bytes()
assert hashlib.sha256(old_bat237).hexdigest()=='695a91a07dae424bd685c470ef33c3a48dae853bb709dc6e811eea80868bf78d'
old_script237=LAB/'published-transition-237.ps1'
old_script237.write_bytes(old_bat237.split(b'# FCRM-POWERSHELL-START',1)[1].lstrip(b'\r\n'))
r=invoke(target,scriptpath=old_script237)
expect_failure(r,'published 237 transition against 240');assert snapshot(target)==snapshot_installed,r.stdout
assert 'новее' in r.stdout,r.stdout
print('PASS: published 3.5.237 transition refuses installed 3.5.241 without changing files.')

target236=LAB/'previous_236';target236.mkdir()
with zipfile.ZipFile(BASE236) as z:z.extractall(target236)
r=invoke(target236)
if r.returncode:raise AssertionError('236 to 240 transition failed:\n'+r.stdout)
with zipfile.ZipFile(EXPECTED) as z:
    for name in FILES:assert hashlib.sha256((target236/name).read_bytes()).digest()==hashlib.sha256(z.read(name)).digest(),name
print('PASS: published 3.5.236 updater transitions to 3.5.241 and both updater files are replaced.')

target238=LAB/'previous_238';target238.mkdir()
with zipfile.ZipFile(BASE238) as z:z.extractall(target238)
r=invoke(target238)
if r.returncode:raise AssertionError('238 to 240 transition failed:\n'+r.stdout)
with zipfile.ZipFile(EXPECTED) as z:
    for name in FILES:assert hashlib.sha256((target238/name).read_bytes()).digest()==hashlib.sha256(z.read(name)).digest(),name
print('PASS: synthetic 3.5.238 installation transitions to 3.5.241 with all 11 files verified.')

network_wrapper=LAB/'ordinary-network.ps1'
network_wrapper.write_text(r'''
function global:Invoke-WebRequest {
    param([string]$Uri,[string]$OutFile,[switch]$UseBasicParsing)
    [IO.File]::AppendAllText($env:FCRM_TEST_REQUESTS,$Uri+[Environment]::NewLine)
    if ($Uri -like '*extension-version.json*') { return [pscustomobject]@{Content=$env:FCRM_TEST_METADATA} }
    [IO.File]::Copy($env:FCRM_TEST_ARCHIVE,$OutFile,$true)
}
& (Join-Path $env:FCRM_TEST_TARGET 'update.ps1')
exit $LASTEXITCODE
''',encoding='utf-8')
def ordinary_update(folder,version,archive,tag):
    metadata=json.dumps({'version':version,'archive':'releases/FCRM-Chrome-'+version+'.zip','sha256':hashlib.sha256(archive.read_bytes()).hexdigest()})
    requests=LAB/(tag+'-requests.log')
    env=dict(os.environ,TMPDIR=str(TEMP),FCRM_TEST_TARGET=str(folder),FCRM_TEST_METADATA=metadata,FCRM_TEST_ARCHIVE=str(archive),FCRM_TEST_REQUESTS=str(requests))
    result=subprocess.run([str(PWSH),'-NoLogo','-NoProfile','-File',str(network_wrapper)],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=60)
    return result,requests.read_text(encoding='utf-8')

target239=LAB/'ordinary_239';target239.mkdir()
with zipfile.ZipFile(BASE239) as z:z.extractall(target239)
before239=snapshot(target239)
r,requests=ordinary_update(target239,'3.5.239',BASE239,'stale')
assert r.returncode==0 and snapshot(target239)==before239 and 'Версия расширения: 3.5.239' in r.stdout,r.stdout
assert 'releases/FCRM-Chrome-3.5.239.zip' in requests
print('PASS: stale metadata leaves 239 unchanged and reports 239 rather than a false 241 success.')

r,requests=ordinary_update(target239,'3.5.241',EXPECTED,'current')
assert r.returncode==0 and 'Версия расширения: 3.5.241' in r.stdout,r.stdout
assert 'releases/FCRM-Chrome-3.5.241.zip' in requests
with zipfile.ZipFile(EXPECTED) as z:
    for name in FILES:assert hashlib.sha256((target239/name).read_bytes()).digest()==hashlib.sha256(z.read(name)).digest(),name
assert snapshot(target239)['update.ps1']==before239['update.ps1'] and snapshot(target239)['update.bat']==before239['update.bat']
print('PASS: ordinary 239 updater installs 241 without a transition or self-replacement.')

BASE240 = REPO / 'releases/FCRM-Chrome-3.5.240.zip'
assert hashlib.sha256(BASE240.read_bytes()).hexdigest()=='614bd8392e938bb12016f4129e6a6650eb1b0cdf7579d54402de7ed12a66d9a3'
target240=LAB/'ordinary_240';target240.mkdir()
with zipfile.ZipFile(BASE240) as z:z.extractall(target240)
before240=snapshot(target240)
r,requests=ordinary_update(target240,'3.5.241',EXPECTED,'current-240')
assert r.returncode==0 and 'Версия расширения: 3.5.241' in r.stdout,r.stdout
with zipfile.ZipFile(EXPECTED) as z:
    for name in FILES:assert hashlib.sha256((target240/name).read_bytes()).digest()==hashlib.sha256(z.read(name)).digest(),name
assert snapshot(target240)['update.ps1']==before240['update.ps1'] and snapshot(target240)['update.bat']==before240['update.bat']
before=snapshot(target240)
r,requests=ordinary_update(target240,'3.5.240',BASE240,'stale-after-240')
assert r.returncode!=0 and 'старее' in r.stdout and snapshot(target240)==before,r.stdout
print('PASS: ordinary 240 updater installs 241 and rejects 240 downgrade without changes.')


after240=snapshot(target239)
for oldversion,oldarchive in [('3.5.237',BASE237),('3.5.238',BASE238),('3.5.239',BASE239)]:
    r,requests=ordinary_update(target239,oldversion,oldarchive,'stale-after-upgrade-'+oldversion)
    assert r.returncode!=0 and 'старее' in r.stdout and snapshot(target239)==after240,r.stdout
print('PASS: stale 237, 238 or 239 metadata cannot downgrade an installed 241.')

previous=snapshot(target);r=invoke(target)
if r.returncode:raise AssertionError('repeat transition failed:\n'+r.stdout)
assert snapshot(target)==previous
assert len(list(target.glob('.fcrm-backup-3.5.241-*')))==2
print('PASS: repeating transition is safe and preserves installed files.')

target=make_target('папка с пробелами');r=invoke(target)
if r.returncode:raise AssertionError('Unicode/space path failed:\n'+r.stdout)
assert json.loads((target/'manifest.json').read_text('utf-8-sig'))['version']=='3.5.241'
print('PASS: target path with spaces and Cyrillic is handled.')

target=make_target('bad_sha');before=snapshot(target);r=invoke(target,archive=BASE)
expect_failure(r,'bad SHA');assert snapshot(target)==before
print('PASS: incorrect archive SHA rejected before installation.')

bad_manifest=LAB/'bad-manifest.zip'
with zipfile.ZipFile(EXPECTED) as source,zipfile.ZipFile(bad_manifest,'w') as dest:
    for info in source.infolist():
        data=source.read(info.filename)
        if info.filename=='manifest.json':
            manifest=json.loads(data);manifest['version']='3.5.234';data=json.dumps(manifest).encode()
        dest.writestr(info,data)
bad_sha=hashlib.sha256(bad_manifest.read_bytes()).hexdigest()
bad_script=LAB/'bad-manifest.ps1';bad_script.write_text(script.read_text('utf-8').replace(candidate_sha,bad_sha),encoding='utf-8')
target=make_target('bad_manifest');before=snapshot(target);r=invoke(target,archive=bad_manifest,scriptpath=bad_script)
expect_failure(r,'bad manifest');assert snapshot(target)==before
assert 'Версия архива' in r.stdout,r.stdout
print('PASS: archive with matching SHA but wrong manifest version rejected before installation.')

unsafe_zip=LAB/'unsafe.zip'
with zipfile.ZipFile(EXPECTED) as source,zipfile.ZipFile(unsafe_zip,'w') as dest:
    for info in source.infolist():dest.writestr(info,source.read(info.filename))
    dest.writestr('../outside.txt',b'unsafe')
unsafe_sha=hashlib.sha256(unsafe_zip.read_bytes()).hexdigest()
unsafe_script=LAB/'unsafe.ps1';unsafe_script.write_text(script.read_text('utf-8').replace(candidate_sha,unsafe_sha),encoding='utf-8')
target=make_target('unsafe_zip');before=snapshot(target);r=invoke(target,archive=unsafe_zip,scriptpath=unsafe_script)
expect_failure(r,'unsafe archive');assert snapshot(target)==before
assert not (LAB/'outside.txt').exists()
print('PASS: unexpected archive path rejected before extraction and installation.')

missing_updater_zip=LAB/'missing-updater.zip'
with zipfile.ZipFile(EXPECTED) as source,zipfile.ZipFile(missing_updater_zip,'w') as dest:
    for info in source.infolist():
        if info.filename!='update.ps1':dest.writestr(info,source.read(info.filename))
missing_sha=hashlib.sha256(missing_updater_zip.read_bytes()).hexdigest()
missing_script=LAB/'missing-updater.ps1';missing_script.write_text(script.read_text('utf-8').replace(candidate_sha,missing_sha),encoding='utf-8')
target=make_target('missing_updater');before=snapshot(target);r=invoke(target,archive=missing_updater_zip,scriptpath=missing_script)
expect_failure(r,'archive missing updater');assert snapshot(target)==before
print('PASS: archive missing an updater is rejected before installation.')

duplicate_zip=LAB/'duplicate-manifest.zip'
with zipfile.ZipFile(EXPECTED) as source,zipfile.ZipFile(duplicate_zip,'w') as dest:
    manifest_copy=source.read('manifest.json')
    for info in source.infolist():dest.writestr(info,source.read(info.filename))
    with warnings.catch_warnings():
        warnings.simplefilter('ignore',UserWarning)
        dest.writestr('manifest.json',manifest_copy)
duplicate_sha=hashlib.sha256(duplicate_zip.read_bytes()).hexdigest()
duplicate_script=LAB/'duplicate-manifest.ps1';duplicate_script.write_text(script.read_text('utf-8').replace(candidate_sha,duplicate_sha),encoding='utf-8')
target=make_target('duplicate_manifest');before=snapshot(target);r=invoke(target,archive=duplicate_zip,scriptpath=duplicate_script)
expect_failure(r,'archive with duplicate manifest');assert snapshot(target)==before
print('PASS: archive with a duplicate manifest is rejected before installation.')

target=make_target('newer');manifest=json.loads((target/'manifest.json').read_text('utf-8-sig'));manifest['version']='3.5.242';(target/'manifest.json').write_text(json.dumps(manifest),encoding='utf-8');before=snapshot(target);r=invoke(target)
expect_failure(r,'downgrade');assert snapshot(target)==before
print('PASS: newer installed version protected.')

target=make_target('foreign');manifest=json.loads((target/'manifest.json').read_text('utf-8-sig'));manifest['short_name']='Other extension';(target/'manifest.json').write_text(json.dumps(manifest),encoding='utf-8');before=snapshot(target);r=invoke(target)
expect_failure(r,'foreign extension');assert snapshot(target)==before
print('PASS: target folder for a different extension is rejected without changes.')

target=make_target('backup_failure');before=snapshot(target);r=invoke(target,fault='backup')
expect_failure(r,'backup failure');assert snapshot(target)==before,r.stdout
assert 'Новая установка не начиналась' in r.stdout,r.stdout
r=invoke(target);assert r.returncode==0,r.stdout
assert json.loads((target/'manifest.json').read_text('utf-8-sig'))['version']=='3.5.241'
print('PASS: backup failure causes no changes; retry succeeds.')

target=make_target('child_failure',fake_updater=True);before=snapshot(target);r=invoke(target)
expect_failure(r,'child failure');assert snapshot(target)==before,r.stdout
assert 'восстановлены и проверены' in r.stdout,r.stdout
print('PASS: failed old updater restores every original file.')

target=make_target('false_success');(target/'update.ps1').write_text('param([string]$ArchivePath)\nexit 0\n',encoding='utf-8');before=snapshot(target);r=invoke(target)
expect_failure(r,'old updater returned false success');assert snapshot(target)==before,r.stdout
assert 'восстановлены и проверены' in r.stdout,r.stdout
print('PASS: false success from the old updater is caught by readback and fully rolled back.')

target=make_target('replace_failure',missing_bat=True);before=snapshot(target);r=invoke(target,fault='replace')
expect_failure(r,'updater replacement failure');assert snapshot(target)==before,r.stdout
assert not (target/'update.bat').exists()
assert 'восстановлены и проверены' in r.stdout,r.stdout
print('PASS: failed updater replacement restores all files and prior missing file.')

target=make_target('rollback_failure');before=snapshot(target);r=invoke(target,fault='rollback')
expect_failure(r,'rollback failure');assert 'Не удалось полностью восстановить' in r.stdout,r.stdout
backups=list(target.glob('.fcrm-backup-3.5.241-*'));assert len(backups)==1
for name in FILES:assert hashlib.sha256((backups[0]/name).read_bytes()).hexdigest()==before[name],name
print('PASS: rollback failure is reported; all original backup bytes remain available.')
print('LAB='+str(LAB))
