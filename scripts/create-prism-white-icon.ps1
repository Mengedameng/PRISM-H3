param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$outputDir = Join-Path $ProjectRoot "brand\prism-h3\icon-candidates\white-prism-exports"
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
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  return [pscustomobject]@{ Bitmap = $bitmap; Graphics = $graphics }
}

function Draw-WhitePrismIcon {
  param(
    [System.Drawing.Graphics]$Graphics,
    [System.Drawing.RectangleF]$Bounds
  )

  $state = $Graphics.Save()
  $Graphics.TranslateTransform($Bounds.X, $Bounds.Y)
  $Graphics.ScaleTransform($Bounds.Width / 1024.0, $Bounds.Height / 1024.0)

  $white = [System.Drawing.Color]::White
  $tileBorder = [System.Drawing.Color]::FromArgb(255, 216, 221, 234)
  $cyan = [System.Drawing.Color]::FromArgb(255, 54, 221, 214)
  $pink = [System.Drawing.Color]::FromArgb(255, 255, 79, 129)
  $yellow = [System.Drawing.Color]::FromArgb(255, 255, 216, 77)
  $navy = [System.Drawing.Color]::FromArgb(255, 23, 32, 93)

  $tile = New-RoundedPath -Rect ([System.Drawing.RectangleF]::new(48, 48, 928, 928)) -Radius 224
  $tileBrush = [System.Drawing.SolidBrush]::new($white)
  $tilePen = [System.Drawing.Pen]::new($tileBorder, 16)
  $Graphics.FillPath($tileBrush, $tile)
  $Graphics.DrawPath($tilePen, $tile)

  $top = [System.Drawing.PointF]::new(512, 180)
  $left = [System.Drawing.PointF]::new(210, 760)
  $right = [System.Drawing.PointF]::new(814, 760)
  $center = [System.Drawing.PointF]::new(512, 545)

  $cyanBrush = [System.Drawing.SolidBrush]::new($cyan)
  $pinkBrush = [System.Drawing.SolidBrush]::new($pink)
  $yellowBrush = [System.Drawing.SolidBrush]::new($yellow)
  $Graphics.FillPolygon($cyanBrush, [System.Drawing.PointF[]]@($top, $left, $center))
  $Graphics.FillPolygon($pinkBrush, [System.Drawing.PointF[]]@($top, $center, $right))
  $Graphics.FillPolygon($yellowBrush, [System.Drawing.PointF[]]@($left, $right, $center))

  $outline = [System.Drawing.Pen]::new($navy, 40)
  $outline.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $Graphics.DrawPolygon($outline, [System.Drawing.PointF[]]@($top, $right, $left))
  $divider = [System.Drawing.Pen]::new($navy, 30)
  $divider.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $divider.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $divider.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $Graphics.DrawLine($divider, $top, $center)
  $Graphics.DrawLine($divider, $left, $center)
  $Graphics.DrawLine($divider, $center, $right)

  $divider.Dispose()
  $outline.Dispose()
  $yellowBrush.Dispose()
  $pinkBrush.Dispose()
  $cyanBrush.Dispose()
  $tilePen.Dispose()
  $tileBrush.Dispose()
  $tile.Dispose()
  $Graphics.Restore($state)
}

function New-IconBitmap {
  param([int]$Size)
  $canvas = New-Canvas -Width $Size -Height $Size
  $canvas.Graphics.Clear([System.Drawing.Color]::Transparent)
  Draw-WhitePrismIcon -Graphics $canvas.Graphics -Bounds ([System.Drawing.RectangleF]::new(0, 0, $Size, $Size))
  $canvas.Graphics.Dispose()
  return $canvas.Bitmap
}

$master = New-IconBitmap -Size 1024
$master.Save((Join-Path $outputDir "PRISM-H3-white-prism-1024.png"), [System.Drawing.Imaging.ImageFormat]::Png)

$sizes = @(16, 24, 32, 48, 64, 128, 256, 512)
$icoImages = @()
foreach ($size in $sizes) {
  $bitmap = New-IconBitmap -Size $size
  $bitmap.Save((Join-Path $outputDir "PRISM-H3-white-prism-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  if ($size -le 256) {
    $stream = [System.IO.MemoryStream]::new()
    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    $icoImages += [pscustomobject]@{ Size = $size; Bytes = $stream.ToArray() }
    $stream.Dispose()
  }
  $bitmap.Dispose()
}

$icoPath = Join-Path $outputDir "PRISM-H3-white-prism.ico"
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
$preview.Graphics.Clear([System.Drawing.Color]::FromArgb(255, 229, 233, 241))
$darkBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 15, 19, 30))
$preview.Graphics.FillRectangle($darkBrush, 750, 0, 750, 860)
$titleFont = [System.Drawing.Font]::new("Segoe UI", 38, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$labelFont = [System.Drawing.Font]::new("Segoe UI", 22, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$darkText = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 23, 32, 63))
$lightText = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
$preview.Graphics.DrawString("WHITE TILE + SPECTRUM PRISM", $titleFont, $darkText, 64, 48)
$preview.Graphics.DrawString("Light desktop", $labelFont, $darkText, 66, 108)
$preview.Graphics.DrawString("WHITE TILE + SPECTRUM PRISM", $titleFont, $lightText, 812, 48)
$preview.Graphics.DrawString("Dark desktop", $labelFont, $lightText, 814, 108)
$preview.Graphics.DrawImage($master, [System.Drawing.RectangleF]::new(130, 180, 420, 420))
$preview.Graphics.DrawImage($master, [System.Drawing.RectangleF]::new(880, 180, 420, 420))

$sampleSizes = @(64, 48, 32, 24, 16)
$xLight = 84
$xDark = 834
foreach ($size in $sampleSizes) {
  $preview.Graphics.DrawImage($master, [System.Drawing.RectangleF]::new($xLight, 690, $size, $size))
  $preview.Graphics.DrawString("${size}px", $labelFont, $darkText, $xLight, 790)
  $preview.Graphics.DrawImage($master, [System.Drawing.RectangleF]::new($xDark, 690, $size, $size))
  $preview.Graphics.DrawString("${size}px", $labelFont, $lightText, $xDark, 790)
  $xLight += 130
  $xDark += 130
}

$previewPath = Join-Path $outputDir "PRISM-H3-white-prism-preview.png"
$preview.Bitmap.Save($previewPath, [System.Drawing.Imaging.ImageFormat]::Png)

$lightText.Dispose()
$darkText.Dispose()
$labelFont.Dispose()
$titleFont.Dispose()
$darkBrush.Dispose()
$preview.Graphics.Dispose()
$preview.Bitmap.Dispose()
$master.Dispose()

Write-Output $previewPath
