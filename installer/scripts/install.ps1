<#
  Sprezza — configuração da instalação no Windows (fatia 12, §11.2 e §11.3).
  Chamado pelo instalador (Inno Setup) depois de copiar os arquivos.

  Instalação nova:
    install.ps1 -AppDir <pasta do programa> -DataDir <pasta de dados> -HttpsPort 8443 -PgPort 5442 `
      -LicenseFile <arquivo.lic> -AdminUser <usuário> -AdminName <nome> -AdminEmail <e-mail> -AdminOutFile <arquivo>
    A senha provisória do Administrador é gerada aqui (como no instalador do Quote) e gravada em
    -AdminOutFile ("criado", usuário, senha) para o assistente mostrar na última tela. Com
    -AdminPasswordFile a senha vem pronta de um arquivo (ensaios).
  Atualização (pacote novo sobre instalação existente):
    install.ps1 -AppDir <pasta> -DataDir <pasta> -Update
  Ensaio sem serviços nem elevação (desenvolvimento):
    acrescente -NoServices; o PostgreSQL sobe com pg_ctl e a API não é registrada.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $AppDir,
  [Parameter(Mandatory)] [string] $DataDir,
  [int] $HttpsPort = 8443,
  [int] $PgPort = 5442,
  [string] $LicenseFile,
  [string] $AdminUser,
  [string] $AdminName,
  [string] $AdminEmail,
  [string] $AdminPasswordFile,
  [string] $AdminOutFile,
  [switch] $Update,
  [switch] $NoServices
)

$ErrorActionPreference = 'Stop'
$PgServiceName = 'SprezzaPostgreSQL'
$ApiServiceName = 'SprezzaAPI'

$Node = Join-Path $AppDir 'node\node.exe'
$PgBin = Join-Path $AppDir 'pgsql\bin'
$ApiDir = Join-Path $AppDir 'api'
$PgData = Join-Path $DataDir 'pgdata'
$ConfigDir = Join-Path $DataDir 'config'
$ConfigFile = Join-Path $ConfigDir 'sprezza.config.json'
$LogsDir = Join-Path $DataDir 'logs'
$InstallLog = Join-Path $LogsDir 'instalacao.log'

New-Item -ItemType Directory -Force -Path $DataDir, $ConfigDir, $LogsDir, (Join-Path $DataDir 'files'), (Join-Path $DataDir 'backups') | Out-Null

function Write-Step([string] $msg) {
  $line = "$(Get-Date -Format s)  $msg"
  Write-Host $line
  Add-Content -Path $InstallLog -Value $line -Encoding UTF8
}

function New-Secret([int] $bytes = 24) {
  $b = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  # base64url: sem caracteres que precisem de escape na URL de conexão
  return [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

# Senha provisória legível (sem 0/O, 1/l/I), 3 blocos de 4: troca obrigatória no primeiro acesso (USR-07).
function New-TempPassword {
  $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  $b = New-Object byte[] 12
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  $chars = $b | ForEach-Object { $alphabet[$_ % $alphabet.Length] }
  return ('Spz-' + (-join $chars[0..3]) + '-' + (-join $chars[4..7]) + '-' + (-join $chars[8..11]))
}

function Invoke-Native([string] $exe, [string[]] $arguments) {
  & $exe @arguments 2>&1 | ForEach-Object { Add-Content -Path $InstallLog -Value "    $_" -Encoding UTF8 }
  if ($LASTEXITCODE -ne 0) { throw "$([IO.Path]::GetFileName($exe)) terminou com código $LASTEXITCODE (veja $InstallLog)" }
}

function Invoke-OpsCli([string[]] $arguments, [hashtable] $extraEnv = @{}) {
  $env:SPREZZA_CONFIG = $ConfigFile
  $env:NODE_ENV = 'production'
  $env:SPREZZA_MIGRATIONS_DIR = Join-Path $ApiDir 'migrations'
  foreach ($k in $extraEnv.Keys) { Set-Item -Path "env:$k" -Value $extraEnv[$k] }
  try {
    Invoke-Native $Node (@((Join-Path $ApiDir 'dist\ops-cli.mjs')) + $arguments)
  } finally {
    foreach ($k in $extraEnv.Keys) { Remove-Item -Path "env:$k" -ErrorAction SilentlyContinue }
  }
}

function Start-Postgres {
  if ($NoServices) {
    & (Join-Path $PgBin 'pg_ctl.exe') status -D $PgData *> $null
    if ($LASTEXITCODE -eq 0) { return }
    # Sem redirecionar a saída: o postgres herdaria o pipe e o script nunca veria o fim dele.
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = Join-Path $PgBin 'pg_ctl.exe'
    $psi.Arguments = "start -D `"$PgData`" -l `"$(Join-Path $LogsDir 'postgresql.log')`" -w"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    # Pipes próprios do pg_ctl: o postgres não herda a saída deste script.
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $p.WaitForExit()
    if ($p.ExitCode -ne 0) { throw "pg_ctl start terminou com código $($p.ExitCode) (veja $(Join-Path $LogsDir 'postgresql.log'))" }
  } else {
    Start-Service -Name $PgServiceName
    (Get-Service -Name $PgServiceName).WaitForStatus('Running', [TimeSpan]::FromSeconds(60))
  }
}

function Write-ApiServiceXml {
  $xml = @"
<service>
  <id>$ApiServiceName</id>
  <name>Sprezza (API e interface web)</name>
  <description>Sprezza: gestão de projetos. Serve a API e a interface web por HTTPS.</description>
  <executable>$Node</executable>
  <arguments>"$(Join-Path $ApiDir 'dist\server.mjs')"</arguments>
  <workingdirectory>$ApiDir</workingdirectory>
  <depend>$PgServiceName</depend>
  <startmode>Automatic</startmode>
  <delayedAutoStart>true</delayedAutoStart>
  <onfailure action="restart" delay="10 sec"/>
  <onfailure action="restart" delay="30 sec"/>
  <env name="SPREZZA_CONFIG" value="$ConfigFile"/>
  <env name="NODE_ENV" value="production"/>
  <env name="SPREZZA_MIGRATIONS_DIR" value="$(Join-Path $ApiDir 'migrations')"/>
  <logpath>$LogsDir</logpath>
  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>8</keepFiles></log>
</service>
"@
  $serviceDir = Join-Path $AppDir 'service'
  [IO.File]::WriteAllText((Join-Path $serviceDir "$ApiServiceName.xml"), $xml, (New-Object System.Text.UTF8Encoding($false)))
  return (Join-Path $serviceDir "$ApiServiceName.exe")
}


# HTTPS confiável (pedido do Igor, 14/12/2026): em vez de um certificado autoassinado, a
# instalação cria uma autoridade local, emite com ela o certificado do servidor (nome da
# máquina, localhost e IPs) e coloca a autoridade em "Autoridades de Certificação Raiz
# Confiáveis" do computador. A chave privada da autoridade é apagada logo depois de
# assinar: ela não emite mais nada. Edge e Chrome deixam de mostrar "Não seguro".
function New-TrustedCertificate([string] $pfxPath, [string] $pfxPassword) {
  $hostName = [System.Net.Dns]::GetHostName()
  $fqdn = $hostName
  try { $fqdn = [System.Net.Dns]::GetHostEntry($hostName).HostName } catch { }
  $myStore = if ($NoServices) { 'Cert:\CurrentUser\My' } else { 'Cert:\LocalMachine\My' }
  $ca = New-SelfSignedCertificate -Subject "CN=Sprezza Autoridade Local ($hostName)" -FriendlyName 'Sprezza Autoridade Local' `
    -CertStoreLocation $myStore -KeyUsage CertSign, CRLSign, DigitalSignature -KeyUsageProperty Sign `
    -TextExtension @('2.5.29.19={critical}{text}ca=1&pathlength=0') -NotAfter (Get-Date).AddYears(10) `
    -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256
  $dns = @($hostName, 'localhost') + @($fqdn | Where-Object { $_ -and $_ -ne $hostName })
  $ips = @('127.0.0.1') + @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { $_.IPAddress })
  $san = '2.5.29.17={text}' + ((@($dns | ForEach-Object { "DNS=$_" }) + @($ips | Select-Object -Unique | ForEach-Object { "IPAddress=$_" })) -join '&')
  # 825 dias: o máximo que navegadores aceitam também para autoridade local; a atualização renova antes de vencer.
  $cert = New-SelfSignedCertificate -Subject "CN=$hostName" -Signer $ca -FriendlyName 'Sprezza HTTPS' -CertStoreLocation $myStore `
    -TextExtension @($san, '2.5.29.37={text}1.3.6.1.5.5.7.3.1') -KeyUsage DigitalSignature, KeyEncipherment `
    -NotAfter (Get-Date).AddDays(825) -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyExportPolicy Exportable
  Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password (ConvertTo-SecureString $pfxPassword -AsPlainText -Force) | Out-Null
  $caFile = Join-Path $DataDir 'sprezza-autoridade.cer'
  Export-Certificate -Cert $ca -FilePath $caFile | Out-Null
  # Sem a chave privada da autoridade em lugar nenhum.
  Remove-Item -Path "$myStore\$($cert.Thumbprint)", "$myStore\$($ca.Thumbprint)" -Force
  if (-not $NoServices) {
    Import-Certificate -FilePath $caFile -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
  }
  return [ordered]@{ caThumbprint = $ca.Thumbprint; notAfter = $cert.NotAfter.ToString('s') }
}

# Remove da lista de confiança a autoridade antiga (troca de certificado).
function Remove-OldAuthority([string] $thumbprint) {
  if ($thumbprint -and -not $NoServices) {
    Remove-Item -Path "Cert:\LocalMachine\Root\$thumbprint" -Force -ErrorAction SilentlyContinue
  }
}

# ------------------------------------------------------------------ atualização
if ($Update) {
  if (-not (Test-Path $ConfigFile)) { throw "Instalação não encontrada em $DataDir (falta $ConfigFile)." }
  Write-Step 'Atualização: iniciando o PostgreSQL'
  Start-Postgres
  # INS-05: backup "pre-update" e só depois as migrações; se o backup falhar, nada migra.
  Write-Step 'Atualização: backup antes e migrações'
  try {
    Invoke-OpsCli @('update')
  } catch {
    Write-Step "FALHA na atualização: $($_.Exception.Message). O serviço da API ficou parado; o backup 'pre-update' está em $(Join-Path $DataDir 'backups')."
    throw
  }
  # HTTPS confiável: instalações antigas (certificado autoassinado) ou perto de vencer ganham
  # certificado novo emitido pela autoridade local. O caminho e a senha do PFX continuam os mesmos.
  $cfg = [IO.File]::ReadAllText($ConfigFile, [Text.Encoding]::UTF8) | ConvertFrom-Json
  $renew = (-not $cfg.tls.caThumbprint) -or (-not $cfg.tls.notAfter) -or ([datetime]$cfg.tls.notAfter -lt (Get-Date).AddDays(120))
  if ($cfg.tls -and $renew) {
    Write-Step 'Atualização: certificado HTTPS confiável (autoridade local)'
    $old = $cfg.tls.caThumbprint
    $info = New-TrustedCertificate -pfxPath $cfg.tls.pfx -pfxPassword $cfg.tls.passphrase
    Remove-OldAuthority $old
    $cfg.tls | Add-Member -NotePropertyName caThumbprint -NotePropertyValue $info.caThumbprint -Force
    $cfg.tls | Add-Member -NotePropertyName notAfter -NotePropertyValue $info.notAfter -Force
    [IO.File]::WriteAllText($ConfigFile, ($cfg | ConvertTo-Json -Depth 6), (New-Object System.Text.UTF8Encoding($false)))
    Remove-Item -Path (Join-Path $DataDir 'sprezza-certificado.cer') -Force -ErrorAction SilentlyContinue
  }
  if (-not $NoServices) {
    # O WinSW 2 lê o XML a cada início do serviço: basta regravar e iniciar.
    Write-ApiServiceXml | Out-Null
    Start-Service -Name $ApiServiceName
  }
  Write-Step 'Atualização concluída'
  exit 0
}

# ------------------------------------------------------------- instalação nova
if (Test-Path (Join-Path $PgData 'PG_VERSION')) { throw "Já existe um banco em $PgData. Use a atualização ou escolha outra pasta de dados." }
foreach ($v in 'LicenseFile', 'AdminUser', 'AdminName', 'AdminEmail') {
  if (-not (Get-Variable -Name $v -ValueOnly)) { throw "Parâmetro obrigatório na instalação nova: -$v" }
}
if ($AdminPasswordFile) {
  $adminPassword = [IO.File]::ReadAllText($AdminPasswordFile, [Text.Encoding]::UTF8).Trim()
  Remove-Item -Force $AdminPasswordFile
} else {
  $adminPassword = New-TempPassword
}
if ($adminPassword.Length -lt 10) { throw 'A senha provisória do Administrador precisa de no mínimo 10 caracteres (USR-07).' }

$pgSuperPassword = New-Secret
$appPassword = New-Secret
$pfxPassword = New-Secret

Write-Step "Banco: initdb em $PgData"
$pwFile = Join-Path $env:TEMP "sprezza-pw-$([guid]::NewGuid()).txt"
[IO.File]::WriteAllText($pwFile, $pgSuperPassword, (New-Object System.Text.UTF8Encoding($false)))
try {
  Invoke-Native (Join-Path $PgBin 'initdb.exe') @('-D', $PgData, '-U', 'postgres', "--pwfile=$pwFile", '--auth=scram-sha-256', '-E', 'UTF8', '--locale=C', '--locale-provider=icu', '--icu-locale=pt-BR')
} finally {
  Remove-Item -Force $pwFile -ErrorAction SilentlyContinue
}
# Só conexões locais: a rede chega pela API (HTTPS), nunca direto no banco.
Add-Content -Path (Join-Path $PgData 'postgresql.conf') -Encoding UTF8 -Value @"

# --- Sprezza ---
port = $PgPort
listen_addresses = 'localhost'
"@

if (-not $NoServices) {
  Write-Step "Banco: serviço $PgServiceName"
  Invoke-Native (Join-Path $PgBin 'pg_ctl.exe') @('register', '-N', $PgServiceName, '-D', $PgData, '-S', 'auto', '-U', 'NT AUTHORITY\NetworkService')
  & icacls $PgData /grant 'NT AUTHORITY\NetworkService:(OI)(CI)F' /T /Q | Out-Null
  & icacls $LogsDir /grant 'NT AUTHORITY\NetworkService:(OI)(CI)M' /Q | Out-Null
}
Start-Postgres

Write-Step 'HTTPS: autoridade local e certificado do servidor'
$hostName = [System.Net.Dns]::GetHostName()
$pfxPath = Join-Path $ConfigDir 'sprezza.pfx'
$tlsInfo = New-TrustedCertificate -pfxPath $pfxPath -pfxPassword $pfxPassword

Write-Step 'Configuração da instalação'
$config = [ordered]@{
  dataDir          = $DataDir
  databaseOwnerUrl = "postgres://postgres:$([Uri]::EscapeDataString($pgSuperPassword))@localhost:$PgPort/sprezza"
  databaseUrl      = "postgres://sprezza_app:$([Uri]::EscapeDataString($appPassword))@localhost:$PgPort/sprezza"
  port             = $HttpsPort
  host             = '0.0.0.0'
  tls              = [ordered]@{ pfx = $pfxPath; passphrase = $pfxPassword; caThumbprint = $tlsInfo.caThumbprint; notAfter = $tlsInfo.notAfter }
  filesDir         = Join-Path $DataDir 'files'
  backupDir        = Join-Path $DataDir 'backups'
  logsDir          = $LogsDir
  pgBinDir         = $PgBin
  webDist          = Join-Path $AppDir 'web'
  timeZone         = 'America/Sao_Paulo'
  backup           = [ordered]@{ retentionDays = 30 }
}
[IO.File]::WriteAllText($ConfigFile, ($config | ConvertTo-Json -Depth 4), (New-Object System.Text.UTF8Encoding($false)))
if (-not $NoServices) {
  # Senhas do banco e do certificado: só o sistema e os administradores leem.
  # Backups (dump do banco inteiro) e anexos também: o serviço da API roda como SYSTEM.
  foreach ($d in $ConfigDir, (Join-Path $DataDir 'backups'), (Join-Path $DataDir 'files')) {
    & icacls $d /inheritance:r /grant:r 'NT AUTHORITY\SYSTEM:(OI)(CI)F' 'BUILTIN\Administrators:(OI)(CI)F' /Q | Out-Null
  }
}

Write-Step 'Banco: migrações, organização da licença e Administrador inicial'
Invoke-OpsCli @('init', '--license', $LicenseFile, '--admin-username', $AdminUser, '--admin-name', $AdminName, '--admin-email', $AdminEmail) @{ SPREZZA_ADMIN_PASSWORD = $adminPassword }
if ($AdminOutFile) {
  # Lido e apagado pelo assistente logo em seguida (fica em {tmp}, que o Inno Setup remove).
  [IO.File]::WriteAllLines($AdminOutFile, [string[]]@('criado', $AdminUser, $adminPassword), (New-Object System.Text.UTF8Encoding($false)))
}
$adminPassword = $null

if (-not $NoServices) {
  Write-Step "API: serviço $ApiServiceName"
  $winsw = Write-ApiServiceXml
  Invoke-Native $winsw @('install')
  Start-Service -Name $ApiServiceName
  Write-Step "Firewall: porta $HttpsPort"
  New-NetFirewallRule -DisplayName 'Sprezza HTTPS' -Name 'Sprezza-HTTPS' -Direction Inbound -Protocol TCP -LocalPort $HttpsPort -Action Allow -Profile Domain, Private | Out-Null
}

Write-Step "Instalação concluída: https://$($hostName):$HttpsPort"
