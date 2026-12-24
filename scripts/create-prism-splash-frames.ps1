param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

Add-Type -AssemblyName System.Drawing

$animationDir = Join-Path $ProjectRoot "brand\prism-h3\animation"
$frameDir = Join-Path $animationDir "source-frames"
New-Item -ItemType Directory -Path $frameDir -Force | Out-Null

$iconPath = Join-Path $ProjectRoot "brand\prism-h3\ai\concepts-3d-v1\A-crystal-prism.png"
$logoPath = Join-Path $ProjectRoot "brand\prism-h3\ai\logo-v1\prism-h3-horizontal-logo-black-v1.png"
$firstPath = Join-Path $frameDir "PRISM-H3-splash-first-1280x736.png"
$lastPath = Join-Path $frameDir "PRISM-H3-splash-last-1280x736.png"

function New-Canvas {
  $bitmap = [System.Drawing.Bitmap]::new(1280, 736, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.Clear([System.Drawing.Color]::Black)
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  return [pscustomobject]@{ Bitmap = $bitmap; Graphics = $graphics }
}

$icon = [System.Drawing.Image]::FromFile($iconPath)
$first = New-Canvas
$iconSize = 620
$first.Graphics.DrawImage($icon, [System.Drawing.Rectangle]::new(330, 58, $iconSize, $iconSize))
$first.Graphics.Dispose()
$first.Bitmap.Save($firstPath, [System.Drawing.Imaging.ImageFormat]::Png)
$first.Bitmap.Dispose()
$icon.Dispose()

$logo = [System.Drawing.Image]::FromFile($logoPath)
$last = New-Canvas
$last.Graphics.DrawImage($logo, [System.Drawing.Rectangle]::new(0, 2, 1280, 731))
$last.Graphics.Dispose()
$last.Bitmap.Save($lastPath, [System.Drawing.Imaging.ImageFormat]::Png)
$last.Bitmap.Dispose()
$logo.Dispose()

$first1080Path = Join-Path $frameDir "PRISM-H3-splash-first-1920x1088.png"
$last1080Path = Join-Path $frameDir "PRISM-H3-splash-last-1920x1088.png"

$icon1080 = [System.Drawing.Image]::FromFile($iconPath)
$first1080Bitmap = [System.Drawing.Bitmap]::new(1920, 1088, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$first1080Graphics = [System.Drawing.Graphics]::FromImage($first1080Bitmap)
$first1080Graphics.Clear([System.Drawing.Color]::Black)
$first1080Graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$first1080Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$first1080Graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$first1080Graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$first1080Graphics.DrawImage($icon1080, [System.Drawing.Rectangle]::new(500, 84, 920, 920))
$first1080Graphics.Dispose()
$first1080Bitmap.Save($first1080Path, [System.Drawing.Imaging.ImageFormat]::Png)
$first1080Bitmap.Dispose()
$icon1080.Dispose()

$logo1080 = [System.Drawing.Image]::FromFile($logoPath)
$last1080Bitmap = [System.Drawing.Bitmap]::new(1920, 1088, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$last1080Graphics = [System.Drawing.Graphics]::FromImage($last1080Bitmap)
$last1080Graphics.Clear([System.Drawing.Color]::Black)
$last1080Graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$last1080Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$last1080Graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$last1080Graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$last1080Graphics.DrawImage($logo1080, [System.Drawing.Rectangle]::new(0, -4, 1920, 1097))
$last1080Graphics.Dispose()
$last1080Bitmap.Save($last1080Path, [System.Drawing.Imaging.ImageFormat]::Png)
$last1080Bitmap.Dispose()
$logo1080.Dispose()

Write-Output $firstPath
Write-Output $lastPath
Write-Output $first1080Path
Write-Output $last1080Path
