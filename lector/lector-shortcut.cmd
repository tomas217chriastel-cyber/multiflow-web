@echo off
rem Lector: puts a "Lector" shortcut with the Lector icon on your desktop.
rem It opens https://tomas217chriastel-cyber.github.io/multiflow-web/lector/ in its own window (Edge or Chrome). Nothing is installed.
title Lector shortcut
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t = Get-Content -LiteralPath '%~f0' -Raw; Invoke-Expression $t.Substring($t.IndexOf('#PS' + 'START'))"
echo.
pause
exit /b
#PSSTART
$ErrorActionPreference = 'Stop'
$url = 'https://tomas217chriastel-cyber.github.io/multiflow-web/lector/'
$dir = Join-Path $env:LOCALAPPDATA 'Lector'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$ico = Join-Path $dir 'lector.ico'
try { Invoke-WebRequest -Uri ($url + 'icons/lector.ico') -OutFile $ico -UseBasicParsing } catch { Write-Host 'Could not download the icon; the shortcut gets the browser icon.' }
$browsers = @(
  (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
  (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
)
$exe = $browsers | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Lector.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
if ($exe) { $s.TargetPath = $exe; $s.Arguments = '--app=' + $url; $s.WorkingDirectory = Split-Path $exe }
else { $s.TargetPath = Join-Path $env:WINDIR 'explorer.exe'; $s.Arguments = $url }
if (Test-Path $ico) { $s.IconLocation = $ico + ',0' }
$s.Description = 'Lector: After Effects, Premiere Pro and FL Studio'
$s.Save()
Write-Host 'Done: "Lector" is on your desktop.'
