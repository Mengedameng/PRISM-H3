param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

Add-Type -AssemblyName System.Drawing

$buildDir = Join-Path $ProjectRoot "build"
$publicDir = Join-Path $ProjectRoot "public"
New-Item -ItemType Directory -Path $buildDir -Force | Out-Null
New-Item -ItemType Directory -Path $publicDir -Force | Out-Null

function New-RoundedPath {
  param(
    [System.Drawing.RectangleF]$Rect,
    [float]$Radius
  )

  $diameter = $Radius * 2
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $path.AddArc($Rect.X, $Rect.Y, $diameter, $diameter, 180, 90)
  $path.AddArc($Rect.Right - $diameter, $Rect.Y, $diameter, $diameter, 270, 90)
  $path.AddArc($Rect.Right - $diameter, $Rect.Bottom - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($Rect.X, $Rect.Bottom - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-BrandBitmap {
  param([int]$Size)

  $bitmap = [System.Drawing.Bitmap]::new($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $scale = $Size / 512.0

  $backgroundRect = [System.Drawing.RectangleF]::new(12 * $scale, 12 * $scale, 488 * $scale, 488 * $scale)
  $backgroundPath = New-RoundedPath -Rect $backgroundRect -Radius (108 * $scale)
  $backgroundBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    $backgroundRect,
    [System.Drawing.Color]::FromArgb(255, 19, 24, 34),
    [System.Drawing.Color]::FromArgb(255, 7, 10, 15),
    52.0
  )
  $graphics.FillPath($backgroundBrush, $backgroundPath)

  $borderPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 45, 54, 69), [Math]::Max(1.0, 4 * $scale))
  $graphics.DrawPath($borderPen, $backgroundPath)

  $backRect = [System.Drawing.RectangleF]::new(142 * $scale, 104 * $scale, 272 * $scale, 272 * $scale)
  $backPath = New-RoundedPath -Rect $backRect -Radius (62 * $scale)
  $backPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 255, 177, 94), [Math]::Max(2.0, 25 * $scale))
  $backPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.DrawPath($backPen, $backPath)

  $frontRect = [System.Drawing.RectangleF]::new(98 * $scale, 136 * $scale, 278 * $scale, 278 * $scale)
  $frontPath = New-RoundedPath -Rect $frontRect -Radius (64 * $scale)
  $frontPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 255, 103, 59), [Math]::Max(2.0, 29 * $scale))
  $frontPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.DrawPath($frontPen, $frontPath)

  $glowRect = [System.Drawing.RectangleF]::new(214 * $scale, 218 * $scale, 92 * $scale, 92 * $scale)
  $glowPath = New-RoundedPath -Rect $glowRect -Radius (29 * $scale)
  $glowBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    $glowRect,
    [System.Drawing.Color]::FromArgb(255, 255, 244, 224),
    [System.Drawing.Color]::FromArgb(255, 255, 167, 91),
    45.0
  )
  $graphics.FillPath($glowBrush, $glowPath)

  $glowBrush.Dispose()
  $glowPath.Dispose()
  $frontPen.Dispose()
  $frontPath.Dispose()
  $backPen.Dispose()
  $backPath.Dispose()
  $borderPen.Dispose()
  $backgroundBrush.Dispose()
  $backgroundPath.Dispose()
  $graphics.Dispose()
  return $bitmap
}

$master = New-BrandBitmap -Size 1024
$master.Save((Join-Path $buildDir "icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$master.Dispose()

$webIcon = New-BrandBitmap -Size 512
$webIcon.Save((Join-Path $publicDir "brand-icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$webIcon.Dispose()

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$images = @()
foreach ($size in $sizes) {
  $bitmap = New-BrandBitmap -Size $size
  $stream = [System.IO.MemoryStream]::new()
  $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
  $images += [pscustomobject]@{ Size = $size; Bytes = $stream.ToArray() }
  $stream.Dispose()
  $bitmap.Dispose()
}

$icoPath = Join-Path $buildDir "icon.ico"
$fileStream = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create)
$writer = [System.IO.BinaryWriter]::new($fileStream)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$images.Count)
$offset = 6 + (16 * $images.Count)
foreach ($image in $images) {
  $dimension = if ($image.Size -eq 256) { 0 } else { $image.Size }
  $writer.Write([Byte]$dimension)
  $writer.Write([Byte]$dimension)
  $writer.Write([Byte]0)
  $writer.Write([Byte]0)
  $writer.Write([UInt16]1)
  $writer.Write([UInt16]32)
  $writer.Write([UInt32]$image.Bytes.Length)
  $writer.Write([UInt32]$offset)
  $offset += $image.Bytes.Length
}
foreach ($image in $images) {
  $writer.Write($image.Bytes)
}
$writer.Dispose()
$fileStream.Dispose()

Write-Output "Created build/icon.png, build/icon.ico, and public/brand-icon.png"
