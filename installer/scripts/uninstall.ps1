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
