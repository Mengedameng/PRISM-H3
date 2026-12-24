param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

Add-Type -AssemblyName System.Drawing

$sourceDir = Join-Path $ProjectRoot "brand\prism-h3\ai"
$finalDir = Join-Path $sourceDir "final"
New-Item -ItemType Directory -Path $finalDir -Force | Out-Null

$iconSource = Join-Path $sourceDir "concepts-3d-v1\A-crystal-prism.png"
$logoSource = Join-Path $sourceDir "logo-v1\prism-h3-horizontal-logo-black-v1.png"
Copy-Item -LiteralPath $iconSource -Destination (Join-Path $finalDir "PRISM-H3-icon-master.png") -Force
Copy-Item -LiteralPath $logoSource -Destination (Join-Path $finalDir "PRISM-H3-logo-black-master.png") -Force

function Resize-Image {
  param(
    [System.Drawing.Image]$Source,
    [int]$Width,
    [int]$Height
  )
  $bitmap = [System.Drawing.Bitmap]::new($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.Clear([System.Drawing.Color]::Transparent)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.DrawImage($Source, 0, 0, $Width, $Height)
  $graphics.Dispose()
  return $bitmap
}

$icon = [System.Drawing.Image]::FromFile($iconSource)
$pngSizes = @(16, 24, 32, 48, 64, 128, 256, 512, 1024)
$icoSizes = @(16, 24, 32, 48, 64, 128, 256)
$icoImages = @()
foreach ($size in $pngSizes) {
  $bitmap = Resize-Image -Source $icon -Width $size -Height $size
  $pngPath = Join-Path $finalDir "PRISM-H3-icon-$size.png"
  $bitmap.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
  if ($icoSizes -contains $size) {
    $stream = [System.IO.MemoryStream]::new()
    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    $icoImages += [pscustomobject]@{ Size = $size; Bytes = $stream.ToArray() }
    $stream.Dispose()
  }
  $bitmap.Dispose()
}
$icon.Dispose()

$icoPath = Join-Path $finalDir "PRISM-H3-icon.ico"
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

$logo = [System.Drawing.Image]::FromFile($logoSource)
$preview = [System.Drawing.Bitmap]::new(2048, 900, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$previewGraphics = [System.Drawing.Graphics]::FromImage($preview)
$previewGraphics.Clear([System.Drawing.Color]::FromArgb(255, 9, 13, 21))
$previewGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$targetHeight = 720
$targetWidth = [int][Math]::Round($logo.Width * ($targetHeight / $logo.Height))
$targetX = [int](($preview.Width - $targetWidth) / 2)
$targetY = [int](($preview.Height - $targetHeight) / 2)
$previewGraphics.DrawImage($logo, $targetX, $targetY, $targetWidth, $targetHeight)
$previewGraphics.Dispose()
$preview.Save((Join-Path $finalDir "PRISM-H3-logo-dark-preview.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$preview.Dispose()
$logo.Dispose()

Write-Output "Packaged AI brand assets in $finalDir"
