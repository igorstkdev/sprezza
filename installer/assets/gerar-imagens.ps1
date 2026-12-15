<#
  Gera as imagens do assistente de instalação a partir do ícone da marca
  (sprezza-icone-app-512.png). Rode de novo só se a logo mudar.
  Saída: assistente-*.bmp (lateral, 100% e 200%) e assistente-pequena-*.bmp (canto, 100% e 200%).
#>
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$dir = $PSScriptRoot
$icon = [System.Drawing.Image]::FromFile((Join-Path $dir 'sprezza-icone-app-512.png'))
$navy = [System.Drawing.Color]::FromArgb(22, 26, 54)
$emerald = [System.Drawing.Color]::FromArgb(16, 185, 129)
$white = [System.Drawing.Color]::FromArgb(255, 255, 255)

function New-Pill($g, [System.Drawing.Color] $c, [float] $x, [float] $y, [float] $w, [float] $h) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc($x, $y, $h, $h, 90, 180)
  $p.AddArc($x + $w - $h, $y, $h, $h, 270, 180)
  $p.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush($c)), $p)
}

function Save-Side([int] $scale) {
  $w = 164 * $scale; $h = 314 * $scale
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear($navy)
  $s = 96 * $scale
  $g.DrawImage($icon, [int](($w - $s) / 2), 40 * $scale, $s, $s)
  # O cronograma da marca: barras em pílula, uma em esmeralda.
  $bars = @(@(18, 196, 82, $white), @(46, 218, 92, $emerald), @(86, 240, 60, $white), @(60, 262, 78, $white))
  foreach ($b in $bars) {
    $alpha = 255
    if ($b[3] -eq $white) { $alpha = 200 }
    $c = [System.Drawing.Color]::FromArgb($alpha, $b[3])
    New-Pill $g $c ($b[0] * $scale) ($b[1] * $scale) ($b[2] * $scale) (12 * $scale)
  }
  $bmp.Save((Join-Path $dir "assistente-$($scale)00.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
  $g.Dispose(); $bmp.Dispose()
}

function Save-Small([int] $scale) {
  $s = 55 * $scale
  $bmp = New-Object System.Drawing.Bitmap($s, $s)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear($white)
  $g.DrawImage($icon, 2 * $scale, 2 * $scale, $s - 4 * $scale, $s - 4 * $scale)
  $bmp.Save((Join-Path $dir "assistente-pequena-$($scale)00.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
  $g.Dispose(); $bmp.Dispose()
}

Save-Side 1; Save-Side 2; Save-Small 1; Save-Small 2
$icon.Dispose()
Write-Host 'Imagens do assistente geradas.'
