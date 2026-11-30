; Inno Setup 6 script for the redistributable Windows desktop app.
; Build the onedir first with scripts/build_desktop.py --no-data-dir, then:
;   ISCC.exe /DAppVersion=0.7.1 packaging\ashare-desktop.iss

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{96D780A5-746D-5B77-83B8-F771F2E06C60}}
AppName=A股研究台
AppVersion={#AppVersion}
; Publisher intentionally blank.
DefaultDirName={autopf}\ashare-desktop
DefaultGroupName=A股研究台
AllowNoIcons=yes
OutputDir=..\dist\desktop
OutputBaseFilename=ashare-desktop-setup-{#AppVersion}
SetupIconFile=ashare.ico
UninstallDisplayIcon={app}\ashare-desktop.exe
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
DisableProgramGroupPage=yes
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "..\dist\desktop\ashare-desktop\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\A股研究台"; Filename: "{app}\ashare-desktop.exe"; WorkingDir: "{app}"
Name: "{group}\卸载 A股研究台"; Filename: "{uninstallexe}"
Name: "{autodesktop}\A股研究台"; Filename: "{app}\ashare-desktop.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\ashare-desktop.exe"; Description: "{cm:LaunchProgram,A股研究台}"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent
