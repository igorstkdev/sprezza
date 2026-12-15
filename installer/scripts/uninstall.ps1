<#
  Sprezza — remoção dos serviços (fatia 12). A pasta de dados (banco, anexos,
  backups, certificado e configuração) é mantida de propósito.
#>
param([Parameter(Mandatory)] [string] $AppDir, [string] $DataDir)
$ErrorActionPreference = 'Continue'
$winsw = Join-Path $AppDir 'service\SprezzaAPI.exe'
if (Get-Service -Name 'SprezzaAPI' -ErrorAction SilentlyContinue) {
  Stop-Service -Name 'SprezzaAPI' -Force -ErrorAction SilentlyContinue
  if (Test-Path $winsw) { & $winsw uninstall | Out-Null }
}
if (Get-Service -Name 'SprezzaPostgreSQL' -ErrorAction SilentlyContinue) {
  Stop-Service -Name 'SprezzaPostgreSQL' -Force -ErrorAction SilentlyContinue
  & (Join-Path $AppDir 'pgsql\bin\pg_ctl.exe') unregister -N SprezzaPostgreSQL | Out-Null
}
Remove-NetFirewallRule -Name 'Sprezza-HTTPS' -ErrorAction SilentlyContinue
# A autoridade local sai da lista de confiança do computador (o certificado fica na pasta de dados).
if ($DataDir) {
  $cfgFile = Join-Path $DataDir 'config\sprezza.config.json'
  if (Test-Path $cfgFile) {
    $thumb = ([IO.File]::ReadAllText($cfgFile, [Text.Encoding]::UTF8) | ConvertFrom-Json).tls.caThumbprint
    if ($thumb) { Remove-Item -Path "Cert:\LocalMachine\Root\$thumb" -Force -ErrorAction SilentlyContinue }
  }
}
