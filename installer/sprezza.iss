; Sprezza — instalador para Windows (fatia 12, §11.2).
; Compilado por installer\build.ps1 (Inno Setup 7). Os arquivos vêm de installer\staging.
; Versão do cliente (14/12/2026, pedido do Igor): mesma estrutura do instalador do Quote — tudo
; embutido, senha provisória gerada e mostrada no fim, conferência de portas e abrir no navegador.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{6F1C2A0E-5B3D-4E7A-9C1F-53A7E0D2B812}
AppName=Sprezza
AppVersion={#AppVersion}
AppVerName=Sprezza {#AppVersion}
AppPublisher=Sprezza
AppComments=Gestão de projetos para PMOs
VersionInfoVersion={#AppVersion}
SetupIconFile=assets\sprezza.ico
UninstallDisplayIcon={app}\sprezza.ico
WizardImageFile=assets\assistente-100.bmp,assets\assistente-200.bmp
WizardSmallImageFile=assets\assistente-pequena-100.bmp,assets\assistente-pequena-200.bmp
MinVersion=10.0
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

[Messages]
ptbr.WelcomeLabel2=Este assistente vai instalar o [name/ver] neste computador, que passará a ser o servidor do Sprezza.%n%nTudo o que é preciso vai junto (banco de dados PostgreSQL e Node.js): não é necessário internet nem instalar mais nada.%n%nAs pessoas acessam pelo navegador, de qualquer máquina da rede.
ptbr.FinishedHeadingLabel=Instalação concluída

[Files]
Source: "staging\node\*"; DestDir: "{app}\node"; Flags: recursesubdirs ignoreversion
Source: "staging\pgsql\*"; DestDir: "{app}\pgsql"; Flags: recursesubdirs ignoreversion
Source: "staging\api\*"; DestDir: "{app}\api"; Flags: recursesubdirs ignoreversion
Source: "staging\web\*"; DestDir: "{app}\web"; Flags: recursesubdirs ignoreversion
Source: "staging\service\SprezzaAPI.exe"; DestDir: "{app}\service"; Flags: ignoreversion
Source: "scripts\*.ps1"; DestDir: "{app}\scripts"; Flags: ignoreversion
Source: "TESTE-INSTALACAO.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "assets\sprezza.ico"; DestDir: "{app}"; Flags: ignoreversion

[INI]
Filename: "{app}\Sprezza.url"; Section: "InternetShortcut"; Key: "URL"; String: "https://localhost:{code:GetHttpsPort}/"
Filename: "{app}\Sprezza.url"; Section: "InternetShortcut"; Key: "IconFile"; String: "{app}\sprezza.ico"
Filename: "{app}\Sprezza.url"; Section: "InternetShortcut"; Key: "IconIndex"; String: "0"

[Registry]
Root: HKLM; Subkey: "Software\Sprezza"; ValueType: string; ValueName: "DataDir"; ValueData: "{code:GetDataDir}"; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Sprezza"; ValueType: string; ValueName: "HttpsPort"; ValueData: "{code:GetHttpsPort}"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na área de trabalho"; GroupDescription: "Atalhos:"

[Icons]
Name: "{group}\Abrir o Sprezza"; Filename: "{app}\Sprezza.url"; IconFilename: "{app}\sprezza.ico"; Comment: "Abrir o Sprezza no navegador"
Name: "{autodesktop}\Sprezza"; Filename: "{app}\Sprezza.url"; IconFilename: "{app}\sprezza.ico"; Tasks: desktopicon

[Run]
Filename: "https://localhost:{code:GetHttpsPort}/"; Description: "Abrir o Sprezza no navegador"; Flags: postinstall shellexec nowait skipifsilent; Check: InstalacaoOk

[UninstallDelete]
; Gravados pelo install.ps1 (não pelo instalador): XML e logs do WinSW.
Type: files; Name: "{app}\service\SprezzaAPI.xml"
Type: files; Name: "{app}\service\*.log"
Type: files; Name: "{app}\Sprezza.url"
Type: dirifempty; Name: "{app}\service"
Type: dirifempty; Name: "{app}"

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\scripts\uninstall.ps1"" -AppDir ""{app}"" -DataDir ""{reg:HKLM\Software\Sprezza,DataDir|}"""; Flags: runhidden waituntilterminated; RunOnceId: "SprezzaServicos"

[Code]
var
  IsUpdate: Boolean;
  ExistingDataDir, ExistingPort: String;
  DataDirPage: TInputDirWizardPage;
  PortsPage: TInputQueryWizardPage;
  LicensePage: TInputFileWizardPage;
  AdminPage: TInputQueryWizardPage;
  MemoFinal: TNewMemo;
  Falhou: Boolean;
  AdminCriado: Boolean;
  AdminLogin, AdminSenha: String;

function InstalacaoOk: Boolean;
begin
  Result := not Falhou;
end;

{ Porta livre nesta máquina? Confere quem já escuta e tenta abrir (mesma conferência do Quote). }
function PortaLivre(Porta: String): Boolean;
var Codigo: Integer;
begin
  Result := Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -Command "if (Get-NetTCPConnection -State Listen -LocalPort ' + Porta + ' -ErrorAction SilentlyContinue) { exit 1 }; try { $l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Any, ' + Porta + '); $l.Start(); $l.Stop(); exit 0 } catch { exit 1 }"',
    '', SW_HIDE, ewWaitUntilTerminated, Codigo) and (Codigo = 0);
end;

function LoginValido(S: String): Boolean;
var I: Integer; C: Char;
begin
  Result := (Length(S) >= 3) and (Length(S) <= 40);
  for I := 1 to Length(S) do
  begin
    C := S[I];
    if not (((C >= 'a') and (C <= 'z')) or ((C >= '0') and (C <= '9')) or (C = '.') or (C = '-') or (C = '_')) then
      Result := False;
  end;
end;

{ Primeira licença (.lic) que estiver na mesma pasta do instalador, para já vir preenchida. }
function LicencaAoLado: String;
var FindRec: TFindRec;
begin
  Result := '';
  if FindFirst(ExpandConstant('{src}\*.lic'), FindRec) then
  try
    Result := ExpandConstant('{src}\') + FindRec.Name;
  finally
    FindClose(FindRec);
  end;
end;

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
  LicensePage.Values[0] := LicencaAoLado;

  AdminPage := CreateInputQueryPage(LicensePage.ID, 'Administrador inicial',
    'Quem administra o Sprezza?',
    'O administrador recebe uma senha provisória no fim da instalação e escolhe a dele no primeiro acesso.');
  AdminPage.Add('Usuário (letras minúsculas, números, ponto, hífen):', False);
  AdminPage.Add('Nome completo:', False);
  AdminPage.Add('E-mail:', False);
  AdminPage.Values[0] := 'admin';

  MemoFinal := TNewMemo.Create(WizardForm);
  MemoFinal.Parent := WizardForm.FinishedPage;
  MemoFinal.Left := WizardForm.FinishedLabel.Left;
  MemoFinal.Width := WizardForm.FinishedLabel.Width;
  MemoFinal.ReadOnly := True;
  MemoFinal.ScrollBars := ssVertical;
  MemoFinal.Visible := False;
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
    end
    else if not PortaLivre(PortsPage.Values[0]) then
    begin
      MsgBox('A porta ' + PortsPage.Values[0] + ' já está em uso neste computador. Escolha outra (por exemplo, 8444).', mbError, MB_OK);
      Result := False;
    end
    else if not PortaLivre(PortsPage.Values[1]) then
    begin
      MsgBox('A porta ' + PortsPage.Values[1] + ' já está em uso neste computador. Escolha outra (por exemplo, 5443).', mbError, MB_OK);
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
    AdminPage.Values[0] := Lowercase(Trim(AdminPage.Values[0]));
    if not LoginValido(AdminPage.Values[0]) then
    begin
      MsgBox('Usuário do administrador: de 3 a 40 caracteres, só letras minúsculas sem acento, números, ponto, hífen ou sublinhado.', mbError, MB_OK);
      Result := False;
    end
    else if (Trim(AdminPage.Values[1]) = '') or (Pos('@', AdminPage.Values[2]) < 2) then
    begin
      MsgBox('Preencha o nome e um e-mail válido.', mbError, MB_OK);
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

procedure LerAdmin;
var Linhas: TArrayOfString;
begin
  AdminCriado := False;
  if LoadStringsFromFile(ExpandConstant('{tmp}\admin.txt'), Linhas) and (GetArrayLength(Linhas) >= 3) and (Linhas[0] = 'criado') then
  begin
    AdminCriado := True;
    AdminLogin := Linhas[1];
    AdminSenha := Linhas[2];
  end;
  DeleteFile(ExpandConstant('{tmp}\admin.txt'));
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
  Args: String;
begin
  if CurStep <> ssPostInstall then Exit;
  if IsUpdate then
  begin
    WizardForm.StatusLabel.Caption := 'Fazendo backup e atualizando o banco...';
    if not PowerShell('install.ps1', '-AppDir "' + ExpandConstant('{app}') + '" -DataDir "' + ExistingDataDir + '" -Update', Code) then
    begin
      Falhou := True;
      MsgBox('A atualização não terminou (código ' + IntToStr(Code) + '). O serviço do Sprezza ficou parado e há um backup "pre-update" em ' +
        ExistingDataDir + '\backups. Detalhes em ' + ExistingDataDir + '\logs\instalacao.log.', mbCriticalError, MB_OK);
    end;
    Exit;
  end;
  // A senha provisória é gerada pelo script e volta por arquivo temporário, nunca pela linha de comando.
  Args := '-AppDir "' + ExpandConstant('{app}') + '" -DataDir "' + DataDirPage.Values[0] + '"' +
    ' -HttpsPort ' + PortsPage.Values[0] + ' -PgPort ' + PortsPage.Values[1] +
    ' -LicenseFile "' + LicensePage.Values[0] + '"' +
    ' -AdminUser "' + AdminPage.Values[0] + '" -AdminName "' + AdminPage.Values[1] + '" -AdminEmail "' + AdminPage.Values[2] + '"' +
    ' -AdminOutFile "' + ExpandConstant('{tmp}\admin.txt') + '"';
  WizardForm.StatusLabel.Caption := 'Configurando o banco, o certificado e os serviços...';
  if PowerShell('install.ps1', Args, Code) then
    LerAdmin
  else
  begin
    Falhou := True;
    DeleteFile(ExpandConstant('{tmp}\admin.txt'));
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
      'Administrador inicial:' + NewLine + Space + AdminPage.Values[0] + ' (senha provisória mostrada no fim da instalação)';
end;

function Endereco: String;
begin
  Result := 'https://' + Lowercase(GetComputerNameString) + ':' + GetHttpsPort('');
end;

procedure MostrarFinal;
var Texto: String;
begin
  if Falhou then
  begin
    WizardForm.FinishedLabel.Caption := 'A instalação não foi concluída. Veja ' + GetDataDir('') +
      '\logs\instalacao.log e rode o instalador de novo.';
    exit;
  end;
  WizardForm.FinishedLabel.Caption := 'O Sprezza está instalado e já está funcionando. ' +
    'Ele inicia sozinho com o Windows e faz backup do banco todos os dias.';
  Texto := 'Acesse pelo navegador, de qualquer máquina da rede:' + #13#10 + '    ' + Endereco + #13#10 +
    '    (neste computador: https://localhost:' + GetHttpsPort('') + ')' + #13#10#13#10 +
    'A conexão é segura neste computador: a instalação criou uma autoridade local e já confia nela. ' +
    'Nas outras máquinas da rede, importe ' + GetDataDir('') + '\sprezza-autoridade.cer em ' +
    '"Autoridades de Certificação Raiz Confiáveis" (ou distribua por política de grupo).' + #13#10#13#10;
  if AdminCriado then
    Texto := Texto + 'Administrador:  ' + AdminLogin + #13#10 + 'Senha provisória:  ' + AdminSenha + #13#10#13#10 +
      'ANOTE A SENHA AGORA: ela não será mostrada de novo. No primeiro acesso o Sprezza pede para trocá-la.'
  else
    Texto := Texto + 'Os usuários e senhas existentes foram mantidos.';
  MemoFinal.Top := WizardForm.FinishedLabel.Top + WizardForm.FinishedLabel.Height + ScaleY(12);
  MemoFinal.Height := ScaleY(170);
  MemoFinal.Text := Texto;
  MemoFinal.Visible := True;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpFinished then MostrarFinal;
end;
