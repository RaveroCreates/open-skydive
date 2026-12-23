Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
Name "Ravero 1.5.7 Hinglish agent"
OutFile "Ravero-1.5.7-Agent-Patch.exe"
InstallDir "$LOCALAPPDATA\Programs\Ravero"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
ShowInstDetails nevershow
AutoCloseWindow true
BrandingText "Ravero   /   Windows x64"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Ravero"
!insertmacro MUI_PAGE_INSTFILES


!insertmacro MUI_LANGUAGE "English"
VIProductVersion "1.5.7.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "Ravero"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Ravero Hinglish Agent"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "1.5.7"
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
  StrCmp $1 "1.5.4" supported
  StrCmp $1 "1.5.5" supported
  StrCmp $1 "1.5.6" supported
  StrCmp $1 "1.5.7" 0 wrong
supported:
  StrCmp $0 "" wrong
  StrCpy $INSTDIR "$0"
  IfFileExists "$INSTDIR\Ravero.exe" 0 wrong
  IfFileExists "$INSTDIR\resources\app\ui\ravero-connect.mjs" 0 wrong
  IfFileExists "$INSTDIR\resources\app\desktop\codex-planner.mjs" 0 wrong
  IfFileExists "$INSTDIR\resources\india154\model.bin" 0 wrong
  IfFileExists "$INSTDIR\resources\india154\kws\tokens.txt" 0 wrong
  IfFileExists "$INSTDIR\resources\app\desktop\india.mjs" 0 wrong
  Goto check
wrong:
  MessageBox MB_ICONSTOP "This patch requires the installed version of Ravero 1.5.4 through 1.5.6 with the India voice pack. No files changed." /SD IDOK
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
  SetOutPath "$INSTDIR"
  File /r "input\*"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "1.5.7"
  IfSilent +2
  Exec '"$INSTDIR\Ravero.exe"'
SectionEnd
