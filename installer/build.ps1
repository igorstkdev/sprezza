<#
  Monta o instalador do Sprezza (fatia 12): installer\out\Sprezza-Setup-<versão>.exe
  Uso (na raiz do repositório):  pnpm build:installer
  Dependências baixadas dos sites oficiais em A:\Ferramentas\sprezza-installer-deps
  (node-v22 win-x64 zip, PostgreSQL 16 binaries zip extraído em pg16\, WinSW-x64.exe)
  e Inno Setup 7 em A:\Ferramentas\InnoSetup7. Outras pastas: -DepsDir e -Iscc.
#>
param(
  [string] $DepsDir = 'A:\Ferramentas\sprezza-installer-deps',
  [string] $Iscc = 'A:\Ferramentas\InnoSetup7\ISCC.exe'
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Staging = Join-Path $PSScriptRoot 'staging'
$Version = (Get-Content (Join-Path $Root 'apps\api\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version

function Step([string] $m) { Write-Host "==> $m" }
function Run([string] $exe, [string[]] $a) { & $exe @a; if ($LASTEXITCODE -ne 0) { throw "$exe $a falhou ($LASTEXITCODE)" } }

if (Test-Path $Staging) { Remove-Item -Recurse -Force $Staging }
New-Item -ItemType Directory -Force -Path $Staging | Out-Null

Step 'Web: vite build'
Push-Location $Root
try { Run 'pnpm' @('--filter', '@sprezza/web', 'build') } finally { Pop-Location }
Copy-Item -Recurse (Join-Path $Root 'apps\web\dist') (Join-Path $Staging 'web')

Step 'API: bundle e dependências de produção'
Push-Location (Join-Path $Root 'apps\api')
try { Run 'node' @('build.mjs') } finally { Pop-Location }
# node_modules com pastas reais (hoisted): junções do pnpm têm caminho absoluto e não sobrevivem ao instalador.
$api = Join-Path $Staging 'api'
Push-Location $Root
try { Run 'pnpm' @('--filter', '@sprezza/api', 'deploy', '--prod', '--legacy', '--config.node-linker=hoisted', $api) } finally { Pop-Location }
foreach ($junk in 'dist', 'logs', 'data', 'test-files', 'src', 'test', 'db', 'dev-license', 'build.mjs', 'drizzle.config.ts', 'tsconfig.json', 'vitest.config.ts') {
  $j = Join-Path $api $junk
  if (Test-Path $j) { Remove-Item -Recurse -Force $j }
}
Copy-Item -Recurse (Join-Path $Root 'apps\api\dist') (Join-Path $api 'dist')
Copy-Item -Recurse (Join-Path $Root 'apps\api\db\migrations') (Join-Path $api 'migrations')

Step 'Node.js portátil'
$nodeZip = Get-ChildItem $DepsDir -Filter 'node-v22*-win-x64.zip' | Select-Object -First 1
if (-not $nodeZip) { throw "Node 22 win-x64 zip não encontrado em $DepsDir" }
$tmp = Join-Path $Staging 'node-tmp'
Expand-Archive -Path $nodeZip.FullName -DestinationPath $tmp
New-Item -ItemType Directory -Force -Path (Join-Path $Staging 'node') | Out-Null
Copy-Item (Join-Path (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName 'node.exe') (Join-Path $Staging 'node')
Remove-Item -Recurse -Force $tmp

Step 'PostgreSQL 16 (bin, lib, share)'
$pg = Join-Path $DepsDir 'pg16\pgsql'
if (-not (Test-Path (Join-Path $pg 'bin\postgres.exe'))) { throw "PostgreSQL 16 extraído não encontrado em $pg" }
foreach ($d in 'bin', 'lib', 'share') { Copy-Item -Recurse (Join-Path $pg $d) (Join-Path $Staging "pgsql\$d") }

Step 'WinSW (serviço da API)'
New-Item -ItemType Directory -Force -Path (Join-Path $Staging 'service') | Out-Null
Copy-Item (Join-Path $DepsDir 'WinSW-x64.exe') (Join-Path $Staging 'service\SprezzaAPI.exe')

Step "Inno Setup: Sprezza-Setup-$Version.exe"
Run $Iscc @("/DAppVersion=$Version", (Join-Path $PSScriptRoot 'sprezza.iss'))
Write-Host "Pronto: $(Join-Path $PSScriptRoot "out\Sprezza-Setup-$Version.exe")"
