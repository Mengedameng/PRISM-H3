param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$outputDir = Join-Path $ProjectRoot "brand\prism-h3\app-icon-v2\exports"
New-Item -ItemType Directory -Path $outputDir -Force | Out-Null

function New-RoundedPath {
  param([System.Drawing.RectangleF]$Rect, [float]$Radius)
  $diameter = $Radius * 2
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $path.AddArc($Rect.X, $Rect.Y, $diameter, $diameter, 180, 90)
  $path.AddArc($Rect.Right - $diameter, $Rect.Y, $diameter, $diameter, 270, 90)
  $path.AddArc($Rect.Right - $diameter, $Rect.Bottom - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($Rect.X, $Rect.Bottom - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-Canvas {
  param([int]$Width, [int]$Height)
  $bitmap = [System.Drawing.Bitmap]::new($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
  return [pscustomobject]@{ Bitmap = $bitmap; Graphics = $graphics }
}

function Draw-AppIcon {
  param(
    [System.Drawing.Graphics]$Graphics,
    [System.Drawing.RectangleF]$Bounds
  )

  $state = $Graphics.Save()
  $Graphics.TranslateTransform($Bounds.X, $Bounds.Y)
  $Graphics.ScaleTransform($Bounds.Width / 1024.0, $Bounds.Height / 1024.0)

  $violet = [System.Drawing.Color]::FromArgb(255, 91, 66, 243)
  $cyan = [System.Drawing.Color]::FromArgb(255, 66, 232, 224)
  $pink = [System.Drawing.Color]::FromArgb(255, 255, 79, 129)
  $yellow = [System.Drawing.Color]::FromArgb(255, 255, 216, 77)
  $navy = [System.Drawing.Color]::FromArgb(255, 23, 32, 93)

  $background = New-RoundedPath -Rect ([System.Drawing.RectangleF]::new(48, 48, 928, 928)) -Radius 224
  $backgroundBrush = [System.Drawing.SolidBrush]::new($violet)
  $Graphics.FillPath($backgroundBrush, $background)

  $top = [System.Drawing.PointF]::new(512, 210)
  $left = [System.Drawing.PointF]::new(252, 706)
  $right = [System.Drawing.PointF]::new(772, 706)
  $center = [System.Drawing.PointF]::new(512, 526)

  $leftBrush = [System.Drawing.SolidBrush]::new($cyan)
  $rightBrush = [System.Drawing.SolidBrush]::new($pink)
  $bottomBrush = [System.Drawing.SolidBrush]::new($yellow)
  $Graphics.FillPolygon($leftBrush, [System.Drawing.PointF[]]@($top, $left, $center))
  $Graphics.FillPolygon($rightBrush, [System.Drawing.PointF[]]@($top, $center, $right))
  $Graphics.FillPolygon($bottomBrush, [System.Drawing.PointF[]]@($left, $right, $center))

  $outline = [System.Drawing.Pen]::new($navy, 34)
  $outline.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $Graphics.DrawPolygon($outline, [System.Drawing.PointF[]]@($top, $right, $left))

  $divider = [System.Drawing.Pen]::new($navy, 26)
  $divider.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $divider.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $divider.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $Graphics.DrawLine($divider, $top, $center)
  $Graphics.DrawLine($divider, $left, $center)
  $Graphics.DrawLine($divider, $center, $right)

  $divider.Dispose()
  $outline.Dispose()
  $bottomBrush.Dispose()
  $rightBrush.Dispose()
  $leftBrush.Dispose()
  $backgroundBrush.Dispose()
  $background.Dispose()
  $Graphics.Restore($state)
}

function New-AppIconBitmap {
  param([int]$Size)
  $canvas = New-Canvas -Width $Size -Height $Size
  $canvas.Graphics.Clear([System.Drawing.Color]::Transparent)
  Draw-AppIcon -Graphics $canvas.Graphics -Bounds ([System.Drawing.RectangleF]::new(0, 0, $Size, $Size))
  $canvas.Graphics.Dispose()
  return $canvas.Bitmap
}

$master = New-AppIconBitmap -Size 1024
$master.Save((Join-Path $outputDir "PRISM-H3-app-icon-v2-1024.png"), [System.Drawing.Imaging.ImageFormat]::Png)

$sizes = @(16, 24, 32, 48, 64, 128, 256, 512)
$icoImages = @()
foreach ($size in $sizes) {
  $bitmap = New-AppIconBitmap -Size $size
  $bitmap.Save((Join-Path $outputDir "PRISM-H3-app-icon-v2-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  if ($size -le 256) {
    $stream = [System.IO.MemoryStream]::new()
    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    $icoImages += [pscustomobject]@{ Size = $size; Bytes = $stream.ToArray() }
    $stream.Dispose()
  }
  $bitmap.Dispose()
}

$icoPath = Join-Path $outputDir "PRISM-H3-app-icon-v2.ico"
$fileStream = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create)
$writer = [System.IO.BinaryWriter]::new($fileStream)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$icoImages.Count)
$offset = 6 + (16 * $icoImages.Count)
foreach ($image in $icoImages) {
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
foreach ($image in $icoImages) { $writer.Write($image.Bytes) }
$writer.Dispose()
$fileStream.Dispose()

$preview = New-Canvas -Width 1500 -Height 860
$preview.Graphics.Clear([System.Drawing.Color]::FromArgb(255, 230, 234, 242))
$darkBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 16, 20, 31))
$preview.Graphics.FillRectangle($darkBrush, 750, 0, 750, 860)

$titleFont = [System.Drawing.Font]::new("Segoe UI", 38, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$labelFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 22, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$darkText = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 27, 32, 48))
$lightText = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 245, 247, 252))
$preview.Graphics.DrawString("PRISM H3 Console", $titleFont, $darkText, 62, 48)
$preview.Graphics.DrawString("Light desktop", $labelFont, $darkText, 64, 108)
$preview.Graphics.DrawString("PRISM H3 Console", $titleFont, $lightText, 812, 48)
$preview.Graphics.DrawString("Dark desktop", $labelFont, $lightText, 814, 108)

$preview.Graphics.DrawImage($master, [System.Drawing.RectangleF]::new(84, 180, 420, 420))
$preview.Graphics.DrawImage($master, [System.Drawing.RectangleF]::new(834, 180, 420, 420))

$sampleSizes = @(96, 64, 48, 32, 24, 16)
$xLight = 64
$xDark = 814
foreach ($sampleSize in $sampleSizes) {
  $preview.Graphics.DrawImage($master, [System.Drawing.RectangleF]::new($xLight, 680, $sampleSize, $sampleSize))
  $preview.Graphics.DrawString("${sampleSize}px", $labelFont, $darkText, $xLight, 790)
  $preview.Graphics.DrawImage($master, [System.Drawing.RectangleF]::new($xDark, 680, $sampleSize, $sampleSize))
  $preview.Graphics.DrawString("${sampleSize}px", $labelFont, $lightText, $xDark, 790)
  $xLight += 112
  $xDark += 112
}

$previewPath = Join-Path $outputDir "PRISM-H3-app-icon-v2-preview.png"
$preview.Bitmap.Save($previewPath, [System.Drawing.Imaging.ImageFormat]::Png)

$lightText.Dispose()
$darkText.Dispose()
$labelFont.Dispose()
$titleFont.Dispose()
$darkBrush.Dispose()
$preview.Graphics.Dispose()
$preview.Bitmap.Dispose()
$master.Dispose()

Write-Output "Created PRISM H3 app icon v2 exports in $outputDir"
