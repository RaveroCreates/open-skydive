Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
Name "Ravero 1.5 login repair"
OutFile "Ravero-1.5-Offline-Patch.exe"
InstallDir "$LOCALAPPDATA\Programs\Ravero"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
ShowInstDetails nevershow
AutoCloseWindow true
BrandingText "Ravero   /   Windows x64"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Ravero"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
VIProductVersion "1.5.1.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "Ravero"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Ravero Login Repair"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "1.5.1"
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
  StrCmp $1 "1.5.0" 0 wrong
  StrCmp $0 "" wrong
  StrCpy $INSTDIR "$0"
  IfFileExists "$INSTDIR\Ravero.exe" 0 wrong
  IfFileExists "$INSTDIR\resources\app\ui\ravero-connect.mjs" 0 wrong
  IfFileExists "$INSTDIR\resources\app\desktop\codex-planner.mjs" 0 wrong
  Goto check
wrong:
  MessageBox MB_ICONSTOP "This patch requires the installed version of Ravero 1.5.0. No files changed." /SD IDOK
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
  File /r "offline\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\Ravero.lnk" "$INSTDIR\Ravero.exe"
  CreateShortCut "$DESKTOP\Ravero.lnk" "$INSTDIR\Ravero.exe"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "Ravero"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "1.5.1"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\Ravero.exe"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  IfSilent +2
  Exec '"$INSTDIR\Ravero.exe"'
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  Delete "$SMPROGRAMS\Ravero.lnk"
  Delete "$DESKTOP\Ravero.lnk"
  DeleteRegKey HKCU "${UNKEY}"
  !include "../installer/remove.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
