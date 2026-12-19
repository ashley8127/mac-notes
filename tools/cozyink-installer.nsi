; CozyInk Windows installer (NSIS, per-user, unsigned).
; Built with the Linux makensis from the electron-builder
; win-unpacked output, because electron-builder's own NSIS target
; needs Wine on Linux. Same contract as the package.json nsis
; config: one-click style per-user install, shortcuts, in-app
; update runs it as: CozyInk-<v>-win-x64.exe /S --updated --force-run
; User data (%APPDATA%\mac-notes) is never touched, uninstall
; included.
!ifndef VERSION
  !define VERSION "1.4.0"
!endif
!ifndef APPDIR
  !define APPDIR "..\dist\win-unpacked"
!endif
!ifndef OUTFILE
  !define OUTFILE "..\dist\CozyInk-${VERSION}-win-x64.exe"
!endif

Unicode True
Name "CozyInk"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\CozyInk"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "CozyInk"
VIAddVersionKey "FileDescription" "CozyInk installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

!include "MUI2.nsh"
!include "FileFunc.nsh"
!define MUI_ICON "..\build\icon.ico"
!define MUI_UNICON "..\build\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\CozyInk.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var ForceRun

Function .onInit
  StrCpy $ForceRun "0"
  ${GetParameters} $R0
  ${GetOptions} $R0 "--force-run" $R1
  IfErrors +2
    StrCpy $ForceRun "1"
  ClearErrors
FunctionEnd

Section "CozyInk" SecMain
  SetOutPath "$INSTDIR"
  File /r "${APPDIR}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall CozyInk.exe"
  CreateShortcut "$DESKTOP\CozyInk.lnk" "$INSTDIR\CozyInk.exe" "" "$INSTDIR\CozyInk.exe" 0
  CreateDirectory "$SMPROGRAMS\CozyInk"
  CreateShortcut "$SMPROGRAMS\CozyInk\CozyInk.lnk" "$INSTDIR\CozyInk.exe" "" "$INSTDIR\CozyInk.exe" 0
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CozyInk" \
    "DisplayName" "CozyInk"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CozyInk" \
    "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CozyInk" \
    "Publisher" "ashley8127"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CozyInk" \
    "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CozyInk" \
    "UninstallString" '"$INSTDIR\Uninstall CozyInk.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CozyInk" \
    "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CozyInk" \
    "NoRepair" 1
  ; In-app update: silent install, then relaunch when asked.
  IfSilent 0 done
    StrCmp $ForceRun "1" 0 done
      Exec '"$INSTDIR\CozyInk.exe"'
  done:
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\CozyInk.lnk"
  Delete "$SMPROGRAMS\CozyInk\CozyInk.lnk"
  RMDir "$SMPROGRAMS\CozyInk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CozyInk"
  RMDir /r "$INSTDIR"
  ; %APPDATA%\mac-notes (the library) is deliberately kept.
SectionEnd
