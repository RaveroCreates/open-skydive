@echo off
setlocal
set "RAVERO_WAKE=1"
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; $k=Read-Host 'Munito API key (hidden, blank for offline demo)' -AsSecureString; if($k.Length -gt 0){ $env:CHAT_API_KEY=([System.Net.NetworkCredential]::new('', $k)).Password; $env:CHAT_BASE_URL='https://api.munito.ai/inference/v1'; $env:CHAT_MODEL='deepseek-ai/deepseek-v4.1-flash-1017'; $env:RAVERO_SESSION='1'; $env:ELECTRON_RUN_AS_NODE='1'; try { $test=Start-Process -FilePath '.\Ravero.exe' -ArgumentList 'check-munito.mjs' -Wait -PassThru -NoNewWindow } finally { Remove-Item Env:ELECTRON_RUN_AS_NODE }; if($test.ExitCode -ne 0){ Write-Host 'Vision test failed. Opening the app for troubleshooting.' } }; Start-Process -FilePath '.\Ravero.exe' -WorkingDirectory $PWD.Path; Remove-Item Env:CHAT_API_KEY -ErrorAction SilentlyContinue"
pause
