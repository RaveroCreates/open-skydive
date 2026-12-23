@echo off
setlocal
cd /d "%~dp0"
set "RAVERO_AUTO=1"
set "RAVERO_WAKE=1"
set "RAVERO_EXTRA_MODELS=1"
set "RAVERO_BACKUP_KEY="
echo Ravero Auto - select ChatGPT / Codex in Connections.
echo If Codex reaches quota, your tasks, screen images and recent Auto context may go to Munito.
echo Auto uses DeepSeek, Inkling and GLM within Munito. Your Codex credentials stay separate.
echo To opt out, close this window and use Start-Codex.cmd instead.
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $path=Join-Path $env:LOCALAPPDATA 'RaveroAuto.key'; if(Test-Path -LiteralPath $path){$k=Get-Content -LiteralPath $path -Raw | ConvertTo-SecureString}else{if((Read-Host 'Allow handoff and save a Windows-encrypted key? Type YES') -ne 'YES'){exit 1}; $k=Read-Host 'Munito API key' -AsSecureString; if(!$k.Length){exit 1}; [IO.File]::WriteAllText($path,(ConvertFrom-SecureString $k))}; $env:RAVERO_MUNITO_KEY=([System.Net.NetworkCredential]::new('', $k)).Password; try {Start-Process -FilePath '.\Ravero.exe' -WorkingDirectory $PWD.Path} finally {Remove-Item Env:RAVERO_MUNITO_KEY}"
if errorlevel 1 pause
