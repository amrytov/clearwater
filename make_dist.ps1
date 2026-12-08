# Собирает dist/Clearwater-Wallpaper (+ zip) из готовых HTML-сборок и обвязки в packaging/.
#   powershell -NoProfile -ExecutionPolicy Bypass -File make_dist.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path $root 'dist\Clearwater-Wallpaper'
$wp = Join-Path $dist 'wallpapers'

if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory -Force -Path $wp | Out-Null

Copy-Item (Join-Path $root 'wallpaper\clearwater.html') (Join-Path $wp 'Clearwater.html')
Copy-Item (Join-Path $root 'wallpaper\cyprus.html')    (Join-Path $wp 'Clearwater-Cyprus.html')

foreach ($p in 'install.ps1', 'install.cmd', 'README.txt', 'THIRD-PARTY.txt', 'LivelyProperties.json', 'LivelyProperties-classic.json') {
    Copy-Item (Join-Path $root "packaging\$p") (Join-Path $dist $p)
}
Copy-Item (Join-Path $root 'LICENSE') (Join-Path $dist 'LICENSE.txt')

# превью для библиотеки Lively — из снятых кадров
Add-Type -AssemblyName System.Drawing
function Convert-Preview($src, $dst) {
    if (-not (Test-Path $src)) { throw "нет файла превью: $src" }
    $img = [System.Drawing.Image]::FromFile($src)
    $bmp = New-Object System.Drawing.Bitmap 480, 270
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = 'HighQualityBicubic'
    $g.DrawImage($img, 0, 0, 480, 270)
    $g.Dispose(); $img.Dispose()
    $enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
    $ps = New-Object System.Drawing.Imaging.EncoderParameters 1
    $ps.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 88
    $bmp.Save($dst, $enc, $ps)
    $bmp.Dispose()
}
Convert-Preview (Join-Path $root 'docs\classic.jpg') (Join-Path $wp 'Clearwater.jpg')
Convert-Preview (Join-Path $root 'docs\cyprus.jpg')  (Join-Path $wp 'Clearwater-Cyprus.jpg')

# zip
$zipPath = Join-Path $root 'dist\Clearwater-Wallpaper.zip'
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path $dist -DestinationPath $zipPath -CompressionLevel Optimal

"dist:  $dist"
"zip:   $zipPath  ({0:N1} MB)" -f ((Get-Item $zipPath).Length / 1MB)
Get-ChildItem $dist -Recurse -File | ForEach-Object { "  {0,-40} {1,10:N0}" -f ($_.FullName.Replace($dist, '')), $_.Length }
