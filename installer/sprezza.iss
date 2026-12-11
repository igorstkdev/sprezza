; Sprezza — instalador para Windows (fatia 12, §11.2).
; Compilado por installer\build.ps1 (Inno Setup 7). Os arquivos vêm de installer\staging.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{6F1C2A0E-5B3D-4E7A-9C1F-53A7E0D2B812}
AppName=Sprezza
AppVersion={#AppVersion}
AppPublisher=Sprezza
DefaultDirName={autopf}\Sprezza
DefaultGroupName=Sprezza
DisableProgramGroupPage=yes
OutputDir=out
OutputBaseFilename=Sprezza-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
WizardStyle=modern
SetupLogging=yes
UninstallDisplayName=Sprezza
CloseApplications=no

[Languages]
Name: "ptbr"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Files]
Source: "staging\node\*"; DestDir: "{app}\node"; Flags: recursesubdirs ignoreversion
Source: "staging\pgsql\*"; DestDir: "{app}\pgsql"; Flags: recursesubdirs ignoreversion
Source: "staging\api\*"; DestDir: "{app}\api"; Flags: recursesubdirs ignoreversion
Source: "staging\web\*"; DestDir: "{app}\web"; Flags: recursesubdirs ignoreversion
Source: "staging\service\SprezzaAPI.exe"; DestDir: "{app}\service"; Flags: ignoreversion
Source: "scripts\*.ps1"; DestDir: "{app}\scripts"; Flags: ignoreversion
Source: "TESTE-INSTALACAO.md"; DestDir: "{app}"; Flags: ignoreversion

[Registry]
Root: HKLM; Subkey: "Software\Sprezza"; ValueType: string; ValueName: "DataDir"; ValueData: "{code:GetDataDir}"; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Sprezza"; ValueType: string; ValueName: "HttpsPort"; ValueData: "{code:GetHttpsPort}"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na área de trabalho"; GroupDescription: "Atalhos:"

[Icons]
Name: "{group}\Abrir o Sprezza"; Filename: "https://localhost:{code:GetHttpsPort}/"
Name: "{autodesktop}\Sprezza"; Filename: "https://localhost:{code:GetHttpsPort}/"; Tasks: desktopicon

[UninstallDelete]
; Gravados pelo install.ps1 (não pelo instalador): XML e logs do WinSW.
Type: files; Name: "{app}\service\SprezzaAPI.xml"
Type: files; Name: "{app}\service\*.log"
Type: dirifempty; Name: "{app}\service"
Type: dirifempty; Name: "{app}"

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\scripts\uninstall.ps1"" -AppDir ""{app}"""; Flags: runhidden waituntilterminated; RunOnceId: "SprezzaServicos"

[Code]
var
  IsUpdate: Boolean;
  ExistingDataDir, ExistingPort: String;
  DataDirPage: TInputDirWizardPage;
  PortsPage: TInputQueryWizardPage;
  LicensePage: TInputFileWizardPage;
  AdminPage: TInputQueryWizardPage;

function InitializeSetup(): Boolean;
begin
  IsUpdate := RegQueryStringValue(HKLM, 'Software\Sprezza', 'DataDir', ExistingDataDir) and DirExists(ExistingDataDir);
  if not RegQueryStringValue(HKLM, 'Software\Sprezza', 'HttpsPort', ExistingPort) then ExistingPort := '8443';
  Result := True;
end;

procedure InitializeWizard();
begin
  DataDirPage := CreateInputDirPage(wpSelectDir, 'Pasta de dados',
    'Onde ficam o banco, os anexos, os backups e o certificado?',
    'Escolha uma pasta com espaço e incluída na rotina de cópia da empresa. Ela é mantida se o Sprezza for desinstalado.',
    False, '');
  DataDirPage.Add('Pasta de dados:');
  DataDirPage.Values[0] := ExpandConstant('{commonappdata}\Sprezza');

  PortsPage := CreateInputQueryPage(DataDirPage.ID, 'Portas',
    'Em que portas o Sprezza atende?',
    'Os usuários acessam o Sprezza pelo navegador na porta HTTPS. O banco atende só nesta máquina.');
  PortsPage.Add('Porta HTTPS (navegador):', False);
  PortsPage.Add('Porta do PostgreSQL (somente local):', False);
  PortsPage.Values[0] := '8443';
  PortsPage.Values[1] := '5442';

  LicensePage := CreateInputFilePage(PortsPage.ID, 'Licença',
    'Selecione o arquivo de licença do Sprezza.',
    'A licença (.lic) define a organização e o número de usuários ativos. A organização é criada com os dados dela.');
  LicensePage.Add('Arquivo de licença:', 'Licença do Sprezza (*.lic)|*.lic|Todos os arquivos|*.*', '.lic');

  AdminPage := CreateInputQueryPage(LicensePage.ID, 'Administrador inicial',
    'Quem administra o Sprezza?',
    'A senha abaixo é provisória: ela será trocada no primeiro acesso.');
  AdminPage.Add('Usuário:', False);
  AdminPage.Add('Nome completo:', False);
  AdminPage.Add('E-mail:', False);
  AdminPage.Add('Senha provisória (mínimo 10 caracteres):', True);
  AdminPage.Add('Repita a senha:', True);
  AdminPage.Values[0] := 'admin';
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := IsUpdate and ((PageID = DataDirPage.ID) or (PageID = PortsPage.ID) or
    (PageID = LicensePage.ID) or (PageID = AdminPage.ID));
end;

function IsPort(S: String): Boolean;
var N: Integer;
begin
  N := StrToIntDef(S, -1);
  Result := (N >= 1) and (N <= 65535);
end;

function IsEmptyDir(Dir: String): Boolean;
var FindRec: TFindRec;
begin
  Result := True;
  if FindFirst(AddBackslash(Dir) + '*', FindRec) then
  try
    repeat
      if (FindRec.Name <> '.') and (FindRec.Name <> '..') then
      begin
        Result := False;
        Exit;
      end;
    until not FindNext(FindRec);
  finally
    FindClose(FindRec);
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = DataDirPage.ID then
  begin
    // A pasta de dados recebe banco, anexos e backups: não pode ser uma pasta já em uso.
    if DirExists(DataDirPage.Values[0]) and not IsEmptyDir(DataDirPage.Values[0]) then
    begin
      MsgBox('A pasta de dados precisa estar vazia ou ainda não existir. Escolha, por exemplo, ' +
        AddBackslash(DataDirPage.Values[0]) + 'Sprezza.', mbError, MB_OK);
      Result := False;
    end;
  end
  else if CurPageID = PortsPage.ID then
  begin
    if not IsPort(PortsPage.Values[0]) or not IsPort(PortsPage.Values[1]) or (PortsPage.Values[0] = PortsPage.Values[1]) then
    begin
      MsgBox('Informe duas portas diferentes, entre 1 e 65535.', mbError, MB_OK);
      Result := False;
    end;
  end
  else if CurPageID = LicensePage.ID then
  begin
    if not FileExists(LicensePage.Values[0]) then
    begin
      MsgBox('Selecione o arquivo de licença (.lic) recebido do fornecedor.', mbError, MB_OK);
      Result := False;
    end;
  end
  else if CurPageID = AdminPage.ID then
  begin
    if (Trim(AdminPage.Values[0]) = '') or (Trim(AdminPage.Values[1]) = '') or (Pos('@', AdminPage.Values[2]) < 2) then
    begin
      MsgBox('Preencha usuário, nome e um e-mail válido.', mbError, MB_OK);
      Result := False;
    end
    else if Length(AdminPage.Values[3]) < 10 then
    begin
      MsgBox('A senha provisória precisa de no mínimo 10 caracteres.', mbError, MB_OK);
      Result := False;
    end
    else if AdminPage.Values[3] <> AdminPage.Values[4] then
    begin
      MsgBox('As senhas não conferem.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function GetDataDir(Param: String): String;
begin
  if IsUpdate then Result := ExistingDataDir else Result := DataDirPage.Values[0];
end;

function GetHttpsPort(Param: String): String;
begin
  if IsUpdate then Result := ExistingPort else Result := PortsPage.Values[0];
end;

function PowerShell(Script, Args: String; var Code: Integer): Boolean;
begin
  Result := Exec('powershell.exe',
    '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\scripts\') + Script + '" ' + Args,
    '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var Code: Integer;
begin
  Result := '';
  // Atualização: os serviços param antes de os arquivos serem trocados.
  if IsUpdate then
    Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -Command "foreach ($s in ''SprezzaAPI'',''SprezzaPostgreSQL'') { if (Get-Service $s -EA 0) { Stop-Service $s -Force } }"',
      '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
  Args, PwFile: String;
begin
  if CurStep <> ssPostInstall then Exit;
  if IsUpdate then
  begin
    WizardForm.StatusLabel.Caption := 'Fazendo backup e atualizando o banco...';
    if not PowerShell('install.ps1', '-AppDir "' + ExpandConstant('{app}') + '" -DataDir "' + ExistingDataDir + '" -Update', Code) then
      MsgBox('A atualização não terminou (código ' + IntToStr(Code) + '). O serviço do Sprezza ficou parado e há um backup "pre-update" em ' +
        ExistingDataDir + '\backups. Detalhes em ' + ExistingDataDir + '\logs\instalacao.log.', mbCriticalError, MB_OK);
    Exit;
  end;
  // A senha provisória vai por arquivo temporário (apagado pelo script), nunca pela linha de comando.
  PwFile := ExpandConstant('{tmp}\admin-pw.txt');
  SaveStringToFile(PwFile, AdminPage.Values[3], False);
  Args := '-AppDir "' + ExpandConstant('{app}') + '" -DataDir "' + DataDirPage.Values[0] + '"' +
    ' -HttpsPort ' + PortsPage.Values[0] + ' -PgPort ' + PortsPage.Values[1] +
    ' -LicenseFile "' + LicensePage.Values[0] + '"' +
    ' -AdminUser "' + AdminPage.Values[0] + '" -AdminName "' + AdminPage.Values[1] + '" -AdminEmail "' + AdminPage.Values[2] + '"' +
    ' -AdminPasswordFile "' + PwFile + '"';
  WizardForm.StatusLabel.Caption := 'Configurando o banco, o certificado e os serviços...';
  if not PowerShell('install.ps1', Args, Code) then
  begin
    DeleteFile(PwFile);
    MsgBox('A configuração do Sprezza falhou (código ' + IntToStr(Code) + '). Detalhes em ' +
      DataDirPage.Values[0] + '\logs\instalacao.log.', mbCriticalError, MB_OK);
  end;
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  if IsUpdate then
    Result := 'Atualização do Sprezza instalado.' + NewLine + NewLine +
      'Antes de atualizar o banco será feito um backup automático em:' + NewLine + Space + ExistingDataDir + '\backups'
  else
    Result := MemoDirInfo + NewLine + NewLine +
      'Pasta de dados:' + NewLine + Space + DataDirPage.Values[0] + NewLine + NewLine +
      'Endereço:' + NewLine + Space + 'https://<este servidor>:' + PortsPage.Values[0] + NewLine + NewLine +
      'Administrador inicial:' + NewLine + Space + AdminPage.Values[0] + ' (troca de senha no primeiro acesso)';
end;
