@echo off
setlocal
set "FCRM_DIR=%USERPROFILE%\Desktop\fin_jira"
set "FCRM_ZIP=%TEMP%\FCRM-3.5.235.zip"
if not exist "%FCRM_DIR%\update.ps1" goto missing
echo Checking installed FCRM version...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $p=Join-Path $env:USERPROFILE 'Desktop\fin_jira\manifest.json'; $m=ConvertFrom-Json -InputObject (Get-Content -LiteralPath $p -Raw -Encoding UTF8); if ($m.manifest_version -ne 3 -or $m.short_name -ne 'Ozon Structure') {throw 'Invalid FCRM folder'}; if ([version]$m.version -gt [version]'3.5.235') {throw 'Installed version is newer than 3.5.235'}"
if errorlevel 1 goto failed
echo Downloading FCRM 3.5.235...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; $z=Join-Path $env:TEMP 'FCRM-3.5.235.zip'; Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/V-M221/jira-fcrm/fde199f44fdf7a57f2068f56e10541ed4fec646e/releases/FCRM-Chrome-3.5.235.zip' -OutFile $z; if ((Get-FileHash -LiteralPath $z -Algorithm SHA256).Hash -ne 'a2ad00296d553cae55dcf4a6ae1acfd3edb9cbfd7421b7f1d0e8c0a4f2c93966') {throw 'Archive checksum mismatch'}"
if errorlevel 1 goto failed
echo Installing verified archive...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%FCRM_DIR%\update.ps1" -ArchivePath "%FCRM_ZIP%"
if errorlevel 1 goto failed
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $p=Join-Path $env:USERPROFILE 'Desktop\fin_jira\manifest.json'; $m=ConvertFrom-Json -InputObject (Get-Content -LiteralPath $p -Raw -Encoding UTF8); if ($m.version -ne '3.5.235') {throw 'Installed version is not 3.5.235'}"
if errorlevel 1 goto failed
echo.
echo FCRM 3.5.235 installed. Reload the extension at chrome://extensions and refresh Jira.
pause
exit /b 0
:missing
echo Could not find %%USERPROFILE%%\Desktop\fin_jira\update.ps1.
echo No changes were made.
pause
exit /b 1
:failed
echo.
echo Update failed. Please share the message above.
pause
exit /b 1
