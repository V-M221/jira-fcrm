@echo off
setlocal
chcp 65001 >nul
set "FCRM_TRANSITION_BAT=%~f0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$f=[IO.File]::ReadAllText($env:FCRM_TRANSITION_BAT,[Text.Encoding]::UTF8); $m=[char]35+' FCRM-POWERSHELL-START'; $i=$f.LastIndexOf($m); if($i -lt 0){Write-Error 'Invalid installer';exit 1}; & ([scriptblock]::Create($f.Substring($i+$m.Length))); exit $LASTEXITCODE"
set "FCRM_TRANSITION_RC=%ERRORLEVEL%"
echo.
pause
exit /b %FCRM_TRANSITION_RC%
# FCRM-POWERSHELL-START
param(
    [string]$TargetPath = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'fin_jira')
)

$ErrorActionPreference = 'Stop'
$ExpectedVersion = '3.5.241'
$PinnedCommit = 'fef79b1d05f3427853a51040e6029afc8b683874'
$ExpectedSha256 = '786fa3acc2722153cf6069a7bfdb8423d57b77af9911feb601569491f0161567'
$ArchiveUrl = 'https://raw.githubusercontent.com/V-M221/jira-fcrm/' + $PinnedCommit + '/releases/FCRM-Chrome-' + $ExpectedVersion + '.zip'
$extensionFiles = @('manifest.json', 'background.js', 'content.js', 'issue-enhance.js', 'styles.css', 'popup.html', 'popup.js', 'options.html', 'options.js')
$updaterFiles = @('update.bat', 'update.ps1')
$allFiles = @($extensionFiles + $updaterFiles)
$originals = @{}
$backupDir = $null
$work = $null
$lockStream = $null
$pendingPath = $null
$writeStarted = $false
$completed = $false
$recoveryStarted = $false
$recoveryBackup = $null
$stage = 'проверка настроек переходника'

function ConvertTo-ChromeVersion($value) {
    if ($value -isnot [string] -or $value -cnotmatch '\A(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}\z') { return $null }
    $parts = @($value.Split('.') | ForEach-Object { [int]$_ })
    if (-not ($parts | Where-Object { $_ -gt 0 }) -or ($parts | Where-Object { $_ -gt 65535 })) { return $null }
    $parts += @(0) * (4 - $parts.Count)
    return [version]::new($parts[0], $parts[1], $parts[2], $parts[3])
}

function Check-Manifest($value, $expected) {
    if ($null -eq $value -or $value.manifest_version -ne 3 -or $value.short_name -ne 'Ozon Structure') {
        throw 'Некорректный manifest.json расширения FCRM.'
    }
    $parsed = ConvertTo-ChromeVersion $value.version
    if ($null -eq $parsed) { throw 'Некорректная версия в manifest.json.' }
    if ($expected -and $value.version -cne $expected) { throw 'Версия архива не совпадает с ожидаемой.' }
    return $parsed
}

function Get-ExistingFile($path) {
    try { return Get-Item -LiteralPath $path -Force -ErrorAction Stop }
    catch [System.Management.Automation.ItemNotFoundException] { return $null }
}

function Assert-SafeFile($info, $name) {
    if ($info -and ($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint))) {
        throw ('Неожиданный тип файла в папке FCRM: ' + $name)
    }
}

function Restore-Originals($folder, $records) {
    $errors = New-Object System.Collections.Generic.List[string]
    foreach ($name in $allFiles) {
        try {
            $current = Join-Path $TargetPath $name
            $record = $records[$name]
            Assert-SafeFile (Get-ExistingFile $current) $name
            if ($record.exists) {
                $saved = Join-Path $folder $name
                $savedInfo = Get-ExistingFile $saved
                if (-not $savedInfo) { throw 'Исходный файл отсутствует в резерве.' }
                Assert-SafeFile $savedInfo $name
                if ((Get-FileHash -LiteralPath $saved -Algorithm SHA256).Hash -ne $record.sha256) {
                    throw 'Контрольная сумма файла в резерве не совпадает.'
                }
                Copy-Item -LiteralPath $saved -Destination $current -Force
                if ((Get-FileHash -LiteralPath $current -Algorithm SHA256).Hash -ne $record.sha256) {
                    throw 'Контрольная сумма восстановленного файла не совпадает.'
                }
            } elseif (Test-Path -LiteralPath $current) {
                Remove-Item -LiteralPath $current -Force
                if (Test-Path -LiteralPath $current) { throw 'Не удалось убрать ранее отсутствовавший файл.' }
            }
        } catch { $errors.Add($name + ': ' + $_.Exception.Message) }
    }
    return ,$errors
}

function Get-PendingTransitions {
    Get-ChildItem -LiteralPath $TargetPath -Directory -Force |
        Where-Object { $_.Name -cmatch '^\.fcrm-backup-3\.5\.(?:236|237|238|239|240|241)-[0-9a-f]{32}$' -and $null -ne (Get-ExistingFile (Join-Path $_.FullName 'transition-pending.json')) }
}

function Recover-PendingTransition {
    $pendingDirectories = @(Get-PendingTransitions)
    if ($pendingDirectories.Count -gt 1) { throw ('Найдено несколько незавершённых переходов. Сохраните резервные копии и обратитесь за помощью: ' + (($pendingDirectories | ForEach-Object { $_.FullName }) -join '; ')) }
    if (-not $pendingDirectories.Count) { return }
    $folder = $pendingDirectories[0]
    if ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Небезопасный путь к резервной копии.' }
    $script:recoveryBackup = $folder.FullName
    if ($folder.Name -cnotmatch '^\.fcrm-backup-(3\.5\.(?:236|237|238|239|240|241))-[0-9a-f]{32}$') { throw 'Некорректное имя резервной копии.' }
    $folderVersion = $Matches[1]
    $marker = Join-Path $folder.FullName 'transition-pending.json'
    Assert-SafeFile (Get-ExistingFile $marker) 'transition-pending.json'
    $journal = Get-Content -LiteralPath $marker -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($journal.schema -ne 1 -or $journal.version -cne $folderVersion -or $journal.target -ne $TargetPath -or -not $journal.files) {
        throw ('Не удалось проверить журнал незавершённого перехода: ' + $marker)
    }
    $records = @{}
    foreach ($name in $allFiles) {
        $property = $journal.files.PSObject.Properties[$name]
        if ($null -eq $property -or $null -eq $property.Value -or $property.Value.exists -isnot [bool]) {
            throw ('Некорректная запись резерва: ' + $name)
        }
        $record = $property.Value
        if ($record.exists) {
            if ($record.sha256 -isnot [string] -or $record.sha256 -cnotmatch '\A[0-9a-fA-F]{64}\z') { throw ('Некорректная сумма резерва: ' + $name) }
            $saved = Join-Path $folder.FullName $name
            $info = Get-ExistingFile $saved
            if (-not $info) { throw ('В резервной копии нет файла: ' + $name) }
            Assert-SafeFile $info $name
            if ((Get-FileHash -LiteralPath $saved -Algorithm SHA256).Hash -ne $record.sha256) { throw ('Резерв повреждён: ' + $name) }
        }
        Assert-SafeFile (Get-ExistingFile (Join-Path $TargetPath $name)) $name
        $records[$name] = @{ exists = $record.exists; sha256 = $record.sha256 }
    }

    $snapshotDir = Join-Path $folder.FullName ('interrupted-state-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $snapshotDir | Out-Null
    $snapshot = @{}
    foreach ($name in $allFiles) {
        $current = Join-Path $TargetPath $name
        $info = Get-ExistingFile $current
        if (-not $info) { $snapshot[$name] = @{ exists = $false; sha256 = $null }; continue }
        $hashBefore = (Get-FileHash -LiteralPath $current -Algorithm SHA256).Hash
        Copy-Item -LiteralPath $current -Destination (Join-Path $snapshotDir $name)
        if ((Get-FileHash -LiteralPath (Join-Path $snapshotDir $name) -Algorithm SHA256).Hash -ne $hashBefore) {
            throw ('Не удалось сохранить состояние перед восстановлением: ' + $name)
        }
        $snapshot[$name] = @{ exists = $true; sha256 = $hashBefore }
    }
    $snapshot | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $snapshotDir 'backup-index.json') -Encoding UTF8
    Write-Host ('Найден прерванный переход; восстанавливаю исходные файлы из ' + $folder.FullName)
    $script:recoveryStarted = $true
    $errors = Restore-Originals $folder.FullName $records
    if ($errors.Count) { throw ('Не удалось полностью восстановить файлы: ' + ($errors -join '; ')) }
    [IO.File]::Move($marker, (Join-Path $folder.FullName ('transition-recovered-' + [guid]::NewGuid().ToString('N') + '.json')))
    $script:recoveryStarted = $false
    Write-Host ('Исходные файлы восстановлены; состояние до восстановления сохранено в ' + $snapshotDir)
}

try {
    if ($PinnedCommit -cnotmatch '\A[0-9a-f]{40}\z' -or $ExpectedSha256 -cnotmatch '\A[0-9a-f]{64}\z') {
        throw 'Переходник ещё не привязан к конкретной проверенной сборке.'
    }
    $stage = 'проверка установленного расширения'
    $targetInfo = Get-Item -LiteralPath $TargetPath
    if (-not $targetInfo.PSIsContainer -or ($targetInfo.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Укажите обычную папку установленного расширения FCRM.'
    }
    $TargetPath = (Resolve-Path -LiteralPath $TargetPath).ProviderPath
    $stage = 'получение блокировки папки'
    $lockPath = Join-Path $TargetPath '.fcrm-transition.lock'
    Assert-SafeFile (Get-ExistingFile $lockPath) '.fcrm-transition.lock'
    try { $lockStream = [IO.File]::Open($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) }
    catch { throw 'Не удалось получить блокировку папки: другой переходник уже работает или нет доступа.' }
    $existingPending = @(Get-PendingTransitions)
    if ($existingPending.Count -gt 1) {
        throw ('Найдено несколько незавершённых переходов. Сохраните резервные копии и обратитесь за помощью: ' + (($existingPending | ForEach-Object { $_.FullName }) -join '; '))
    }
    $pendingVersion = $null
    if ($existingPending.Count -eq 1) {
        $recoveryBackup = $existingPending[0].FullName
        if ($existingPending[0].Name -cnotmatch '^\.fcrm-backup-(3\.5\.(?:236|237|238|239|240|241))-[0-9a-f]{32}$') { throw 'Некорректное имя резервной копии.' }
        $pendingVersion = ConvertTo-ChromeVersion $Matches[1]
    }
    $stage = 'проверка текущей версии перед восстановлением'
    $manifestPath = Join-Path $TargetPath 'manifest.json'
    $targetVersion = ConvertTo-ChromeVersion $ExpectedVersion
    $currentManifestInfo = Get-ExistingFile $manifestPath
    if ($currentManifestInfo) {
        Assert-SafeFile $currentManifestInfo 'manifest.json'
        $currentManifest = $null
        try { $currentManifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json }
        catch { $currentManifest = $null }
        if ($null -ne $currentManifest) {
            if (($null -ne $currentManifest.manifest_version -and $currentManifest.manifest_version -ne 3) -or
                ($null -ne $currentManifest.short_name -and $currentManifest.short_name -cne 'Ozon Structure')) {
                throw 'Текущая папка не похожа на расширение FCRM; восстановление не начиналось.'
            }
            $currentVersion = ConvertTo-ChromeVersion $currentManifest.version
            if ($currentVersion -and $currentVersion -gt $targetVersion) {
                throw 'Установленная версия новее: переходник не выполнит откат или восстановление.'
            }
            if ($currentVersion -and $pendingVersion -and $currentVersion -gt $pendingVersion) {
                throw 'Установленная версия новее незавершённого перехода: автоматическое восстановление не выполнено.'
            }
        }
    }
    $stage = 'восстановление прерванной установки'
    Recover-PendingTransition
    $stage = 'проверка установленного расширения'
    $updaterPath = Join-Path $TargetPath 'update.ps1'
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf) -or -not (Test-Path -LiteralPath $updaterPath -PathType Leaf)) {
        throw 'В папке FCRM не найдены manifest.json и update.ps1.'
    }
    $installed = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $installedVersion = Check-Manifest $installed $null
    if ($installedVersion -gt $targetVersion) { throw 'Установленная версия новее: переходник не выполнит откат.' }

    $work = Join-Path ([IO.Path]::GetTempPath()) ('fcrm-transition-' + [guid]::NewGuid().ToString('N'))
    $staging = Join-Path $work 'staging'
    $zipPath = Join-Path $work 'release.zip'
    New-Item -ItemType Directory -Path $staging -Force | Out-Null
    $stage = 'загрузка проверенного архива'
    Write-Host ('Загружаю сборку FCRM ' + $ExpectedVersion + ' по постоянному адресу...')
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $ArchiveUrl -OutFile $zipPath -UseBasicParsing
    $downloadSha = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
    if ($downloadSha -ne $ExpectedSha256) { throw 'Контрольная сумма архива не совпадает.' }

    $stage = 'проверка состава и версии архива'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        $names = @($zip.Entries | ForEach-Object { $_.FullName })
        foreach ($name in $names) {
            if ($name -cnotin $allFiles) { throw ('Неожиданный файл в архиве: ' + $name) }
        }
        foreach ($name in $allFiles) {
            if (@($names | Where-Object { $_ -ceq $name }).Count -ne 1) { throw ('Файл отсутствует или повторяется: ' + $name) }
        }
        $entry = $zip.GetEntry('manifest.json')
        $reader = [IO.StreamReader]::new($entry.Open(), [Text.Encoding]::UTF8, $true)
        try { $archiveManifest = $reader.ReadToEnd() | ConvertFrom-Json }
        finally { $reader.Dispose() }
        [void](Check-Manifest $archiveManifest $ExpectedVersion)
    } finally { $zip.Dispose() }
    [IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $staging)

    $stage = 'создание резервной копии'
    $backupDir = Join-Path $TargetPath ('.fcrm-backup-' + $ExpectedVersion + '-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $backupDir | Out-Null
    foreach ($name in $allFiles) {
        $current = Join-Path $TargetPath $name
        $info = Get-ExistingFile $current
        if ($null -eq $info) {
            $originals[$name] = @{ exists = $false; sha256 = $null }
            continue
        }
        Assert-SafeFile $info $name
        $hashBefore = (Get-FileHash -LiteralPath $current -Algorithm SHA256).Hash
        Copy-Item -LiteralPath $current -Destination (Join-Path $backupDir $name)
        if ((Get-FileHash -LiteralPath (Join-Path $backupDir $name) -Algorithm SHA256).Hash -ne $hashBefore) {
            throw ('Не удалось проверить резервную копию файла: ' + $name)
        }
        $originals[$name] = @{ exists = $true; sha256 = $hashBefore }
    }
    $originals | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $backupDir 'backup-index.json') -Encoding UTF8
    $pendingPath = Join-Path $backupDir 'transition-pending.json'
    $pendingTmp = $pendingPath + '.tmp'
    $journal = @{ schema = 1; version = $ExpectedVersion; target = $TargetPath; files = $originals } | ConvertTo-Json -Depth 6
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes($journal)
    $pendingStream = [IO.File]::Open($pendingTmp, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $pendingStream.Write($bytes, 0, $bytes.Length); $pendingStream.Flush($true) }
    finally { $pendingStream.Dispose() }
    [IO.File]::Move($pendingTmp, $pendingPath)
    $stage = 'установка архива установленным обновлятором'
    Write-Host 'Устанавливаю проверенный архив через существующий обновлятор...'
    $writeStarted = $true
    $global:LASTEXITCODE = 0
    $updaterOutput = @(& $updaterPath -ArchivePath $zipPath 6>&1)
    $scriptSucceeded = $?
    $updaterExitCode = $LASTEXITCODE
    if (-not $scriptSucceeded -or $updaterExitCode -ne 0) {
        $details = @($updaterOutput | ForEach-Object { $_.ToString() } | Where-Object { $_ -notmatch '(?i)готово|успех|success|complete' } | Select-Object -Last 4) -join ' '
        throw ('Установленный обновлятор завершился с ошибкой' + $(if ($details) { ': ' + $details } else { '.' }))
    }

    $stage = 'проверка установленного расширения'
    foreach ($name in $extensionFiles) {
        $expected = (Get-FileHash -LiteralPath (Join-Path $staging $name) -Algorithm SHA256).Hash
        $actual = (Get-FileHash -LiteralPath (Join-Path $TargetPath $name) -Algorithm SHA256).Hash
        if ($actual -ne $expected) { throw ('Установленный файл не совпадает с архивом: ' + $name) }
    }
    $newManifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    [void](Check-Manifest $newManifest $ExpectedVersion)

    $stage = 'обновление файлов обновлятора'
    foreach ($name in $updaterFiles) {
        Copy-Item -LiteralPath (Join-Path $staging $name) -Destination (Join-Path $TargetPath $name) -Force
    }
    foreach ($name in $allFiles) {
        $expected = (Get-FileHash -LiteralPath (Join-Path $staging $name) -Algorithm SHA256).Hash
        $actual = (Get-FileHash -LiteralPath (Join-Path $TargetPath $name) -Algorithm SHA256).Hash
        if ($actual -ne $expected) { throw ('Итоговый файл не совпадает с проверенным архивом: ' + $name) }
    }
    [IO.File]::Move($pendingPath, (Join-Path $backupDir 'transition-complete.json'))
    $completed = $true
    Write-Host ('Готово! Расширение и обновлятор проверены: ' + $ExpectedVersion)
    Write-Host ('Резервная копия: ' + $backupDir)
    Write-Host 'Перезагрузите расширение на chrome://extensions и обновите Jira.'
} catch {
    $failure = $_.Exception.Message
    Write-Host ('Ошибка на этапе «' + $stage + '»: ' + $failure)
    if ($writeStarted) {
        $rollbackErrors = Restore-Originals $backupDir $originals
        if ($rollbackErrors.Count) {
            Write-Host ('Не удалось полностью восстановить файлы: ' + ($rollbackErrors -join '; '))
        } else {
            if ($pendingPath -and (Test-Path -LiteralPath $pendingPath -PathType Leaf)) {
                try { [IO.File]::Move($pendingPath, (Join-Path $backupDir 'transition-rolled-back.json')) }
                catch { Write-Host ('Файлы восстановлены, но журнал остался в резервной копии: ' + $pendingPath) }
            }
            Write-Host 'Исходные файлы расширения и обновлятора восстановлены и проверены.'
        }
    } elseif ($recoveryStarted) {
        Write-Host ('Не удалось завершить восстановление прерванной установки. Исходный резерв: ' + $recoveryBackup)
    } else {
        Write-Host 'Новая установка не начиналась; текущие файлы на этом шаге не изменены.'
    }
    if ($backupDir) { Write-Host ('Резервная копия: ' + $backupDir) }
    elseif ($recoveryBackup) { Write-Host ('Резервная копия: ' + $recoveryBackup) }
} finally {
    if ($work -and (Test-Path -LiteralPath $work)) {
        try { Remove-Item -LiteralPath $work -Recurse -Force } catch { Write-Host ('Не удалось очистить временную папку: ' + $work) }
    }
    if ($lockStream) { $lockStream.Dispose() }
}
if (-not $completed) { exit 1 }
exit 0
