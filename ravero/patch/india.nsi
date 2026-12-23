Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
Name "Ravero 1.5 speech repair"
!ifdef OFFLINE
OutFile "Ravero-1.5.4-India-Offline.exe"
!else
OutFile "Ravero-1.5.4-India-Patch.exe"
!endif
InstallDir "$LOCALAPPDATA\Programs\Ravero"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
ShowInstDetails show
AutoCloseWindow true
BrandingText "Ravero   /   Windows x64"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Ravero"
!insertmacro MUI_PAGE_INSTFILES


!insertmacro MUI_LANGUAGE "English"
VIProductVersion "1.5.4.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "Ravero"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Ravero Speech Repair"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "1.5.4"
VIAddVersionKey /LANG=${LANG_ENGLISH} "LegalCopyright" "Apache-2.0 and bundled licenses"
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Ravero requires 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd
Section "Ravero"
  SetShellVarContext current
  SetRegView 64
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  ReadRegStr $1 HKCU "${UNKEY}" "DisplayVersion"
  StrCmp $1 "1.5.0" supported
  StrCmp $1 "1.5.1-mini" supported
  StrCmp $1 "1.5.1" supported
  StrCmp $1 "1.5.2" supported
  StrCmp $1 "1.5.3" supported
  StrCmp $1 "1.5.4" 0 wrong
supported:
  StrCmp $0 "" wrong
  StrCpy $INSTDIR "$0"
  IfFileExists "$INSTDIR\Ravero.exe" 0 wrong
  IfFileExists "$INSTDIR\resources\app\ui\ravero-connect.mjs" 0 wrong
  IfFileExists "$INSTDIR\resources\app\desktop\codex-planner.mjs" 0 wrong
  Goto check
wrong:
  MessageBox MB_ICONSTOP "This patch requires the installed version of Ravero 1.5.x. No files changed." /SD IDOK
  SetErrorLevel 2
  Abort
check:
  ClearErrors
  FileOpen $2 "$INSTDIR\Ravero.exe" a
  IfErrors busy
  FileClose $2
  Goto ready
busy:
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Quit Ravero completely, including its tray icon, then click Retry." /SD IDCANCEL IDRETRY check
  SetErrorLevel 3
  Abort
ready:
  IfFileExists "$INSTDIR\resources\india154\threads.txt" update
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\india"
  File /r "setup\*"
!ifdef OFFLINE
  SetOutPath "$PLUGINSDIR\india\offline"
  File "offline\*"
  DetailPrint "Verifying offline speech files and tuning CPU ..."
!else
  DetailPrint "Downloading and verifying 121 MB of offline voice files. This can take several minutes."
!endif
  nsExec::ExecToLog '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "$PLUGINSDIR\india\install.ps1" -Destination "$INSTDIR\resources\india154"'
  Pop $2
  StrCmp $2 "0" 0 failed
  IfFileExists "$INSTDIR\resources\india154\threads.txt" update
failed:
  MessageBox MB_ICONSTOP "Voice setup failed. Check the details and your connection. Reopen the patch to retry. Verified downloads are cached and your previous app is unchanged." /SD IDOK
  SetErrorLevel 4
  Abort
update:
  SetOutPath "$INSTDIR"
  File /r "input\*"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "1.5.4"
  IfSilent +2
  Exec '"$INSTDIR\Ravero.exe"'
SectionEnd
