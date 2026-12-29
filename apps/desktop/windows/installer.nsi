!include "MUI2.nsh"

Name "Vesten"
OutFile "Vesten_0.7.11_windows-x64-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Vesten"
InstallDirRegKey HKCU "Software\Vesten" "InstallDir"
RequestExecutionLevel user
Unicode true
SetCompressor /SOLID lzma

VIProductVersion "0.7.11.0"
VIAddVersionKey "ProductName" "Vesten"
VIAddVersionKey "FileDescription" "Vesten Desktop Installer"
VIAddVersionKey "CompanyName" "Vesten"
VIAddVersionKey "LegalCopyright" "Copyright Vesten"
VIAddVersionKey "FileVersion" "0.7.11.0"
VIAddVersionKey "ProductVersion" "0.7.11"

!define MUI_ICON "..\assets\icon.ico"
!define MUI_UNICON "..\assets\icon.ico"
!define MUI_ABORTWARNING
!define MUI_BGCOLOR F5F4F0
!define MUI_TEXTCOLOR 17191F
!define MUI_WELCOMEFINISHPAGE_BITMAP "wizard.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP_NOSTRETCH
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_HEADERIMAGE_BITMAP_NOSTRETCH
!define MUI_WELCOMEPAGE_TITLE "Install Vesten 0.7.11"
!define MUI_WELCOMEPAGE_TEXT "Private end-to-end encrypted messaging, Moments, Embers, Crews, and Plans for your real friends.$\r$\n$\r$\nClick Next to select your install directory."
!define MUI_FINISHPAGE_TITLE "Vesten is ready"
!define MUI_FINISHPAGE_TEXT "Vesten 0.7.11 has been installed on your PC.$\r$\n$\r$\nShortcuts were added to your Start Menu and Desktop."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Vesten.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Vesten now"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "Vesten" SecMain
  SectionIn RO
  ClearErrors
  SetOutPath "$INSTDIR"
  IfErrors 0 +3
    MessageBox MB_ICONSTOP "Could not create the install folder. Check permissions and disk space."
    Abort

  ClearErrors
  SetOverwrite on
  File /oname=Vesten.exe "..\..\..\target\release\vesten.exe"
  IfErrors 0 +4
    Sleep 1500
    ClearErrors
    File /oname=Vesten.exe "..\..\..\target\release\vesten.exe"
  IfErrors 0 +3
    MessageBox MB_ICONSTOP "Failed to copy Vesten.exe. Close any running Vesten window and try again."
    Abort

  ClearErrors
  File /oname=vesten.ico "..\assets\icon.ico"
  IfErrors 0 +2
    DetailPrint "Skipping optional standalone icon copy."

  WriteRegStr HKCU "Software\Vesten" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Vesten" "Version" "0.7.11"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "DisplayName" "Vesten"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "DisplayVersion" "0.7.11"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "Publisher" "Vesten"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "UninstallString" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "QuietUninstallString" "$\"$INSTDIR\Uninstall.exe$\" /S"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "DisplayIcon" "$INSTDIR\Vesten.exe,0"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten" "NoRepair" 1
  WriteRegStr HKCU "Software\Classes\AppUserModelId\tech.vesten.desktop" "DisplayName" "Vesten"
  WriteRegStr HKCU "Software\Classes\AppUserModelId\tech.vesten.desktop" "IconUri" "$INSTDIR\vesten.ico"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Vesten"
  CreateShortcut "$SMPROGRAMS\Vesten\Vesten.lnk" "$INSTDIR\Vesten.exe" "" "$INSTDIR\Vesten.exe" 0
  CreateShortcut "$SMPROGRAMS\Vesten\Uninstall Vesten.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\Uninstall.exe" 0
  CreateShortcut "$DESKTOP\Vesten.lnk" "$INSTDIR\Vesten.exe" "" "$INSTDIR\Vesten.exe" 0
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\Vesten\Vesten.lnk"
  Delete "$SMPROGRAMS\Vesten\Uninstall Vesten.lnk"
  RMDir "$SMPROGRAMS\Vesten"
  Delete "$DESKTOP\Vesten.lnk"
  Delete "$INSTDIR\Vesten.exe"
  Delete "$INSTDIR\vesten.ico"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vesten"
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\tech.vesten.desktop"
  DeleteRegKey HKCU "Software\Vesten"
  RMDir "$INSTDIR"
SectionEnd
