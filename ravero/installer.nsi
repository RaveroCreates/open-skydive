Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
Name "Ravero"
OutFile "Ravero-1.5.1-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Ravero"
RequestExecutionLevel user
SetCompressor zlib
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
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Ravero Setup"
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
  SetOutPath "$INSTDIR"
  File /r "payload\*"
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
  !include "remove.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
