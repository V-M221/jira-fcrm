import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [commit, sha256, output] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(commit || '') || !/^[0-9a-f]{64}$/.test(sha256 || '') || !output) {
  throw new Error('Usage: node scripts/make-fcrm-transition-3.5.236.mjs <40-char commit> <64-char archive SHA-256> <new output .bat>');
}
let template = await readFile(new URL('./transition-fcrm-3.5.236.template.ps1', import.meta.url), 'utf8');
for (const [needle, value] of [['__FCRM_COMMIT__',commit], ['__FCRM_SHA256__',sha256]]) {
  if (template.split(needle).length !== 2) throw new Error('Expected exactly one placeholder: ' + needle);
  template = template.replace(needle, value);
}
const marker = '# FCRM-POWERSHELL-START';
if (template.includes(marker)) throw new Error('Unexpected PowerShell marker in template');
const header = [
  '@echo off',
  'setlocal',
  'chcp 65001 >nul',
  'set "FCRM_TRANSITION_BAT=%~f0"',
  'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$f=[IO.File]::ReadAllText($env:FCRM_TRANSITION_BAT,[Text.Encoding]::UTF8); $m=[char]35+\' FCRM-POWERSHELL-START\'; $i=$f.LastIndexOf($m); if($i -lt 0){Write-Error \'Invalid installer\';exit 1}; & ([scriptblock]::Create($f.Substring($i+$m.Length))); exit $LASTEXITCODE"',
  'set "FCRM_TRANSITION_RC=%ERRORLEVEL%"',
  'echo.',
  'pause',
  'exit /b %FCRM_TRANSITION_RC%',
  marker,
].join('\r\n');
const result = Buffer.from(header + '\r\n' + template.replace(/\r?\n/g, '\r\n'), 'utf8');
const path = resolve(output);
await writeFile(path, result, {flag:'wx'});
console.log('Prepared ' + path + ' sha256=' + createHash('sha256').update(result).digest('hex'));
