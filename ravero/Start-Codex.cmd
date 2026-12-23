@echo off
setlocal
cd /d "%~dp0"
set "RAVERO_WAKE=1"
echo In Connections choose ChatGPT / Codex. Use the official login or confirm an existing session.
echo After the connection test, select Codex as your vision model. No Munito key is required.
start "" "%~dp0Ravero.exe"
