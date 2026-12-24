param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

Add-Type -AssemblyName System.Drawing

function ConvertFrom-Utf8Base64 {
  param([string]$Value)
  return [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($Value))
}

$zhConsole = ConvertFrom-Utf8Base64 "5pys5Zyw6KeG6aKR5o6n5Yi25Y+w"
$zhPreviewSubtitle = ConvertFrom-Utf8Base64 "5Zu+5qCH5LiOIExvZ28g56ys5LiA54mIIMK3IOS4gOadn+WFiei/m+WFpe+8jOS4ieadn+WFiei+k+WHug=="
$zhAppIcon = ConvertFrom-Utf8Base64 "5bqU55So5Zu+5qCH"
$zhIconMeaning = ConvertFrom-Utf8Base64 "5LiJ5p2f5YWJ5a+55bqUIEgz77yM5Lmf5Luj6KGo55S76Z2i44CB6L+Q5Yqo5LiO5aKe5by65LiJ5p2h6IO95Yqb6ZO+44CC"
$zhLogoDark = ConvertFrom-Utf8Base64 "5qiq54mIIExvZ28gLyDmt7HoibLnlYzpnaI="
$zhLogoLight = ConvertFrom-Utf8Base64 "5qiq54mIIExvZ28gLyDmtYXoibLog4zmma8="
$zhCoral = ConvertFrom-Utf8Base64 "5oqY5bCE5qmZ"
$zhViolet = ConvertFrom-Utf8Base64 "5qOx6ZWc57Sr"
$zhCyan = ConvertFrom-Utf8Base64 "5YWJ6LCx6Z2S"
$zhBlack = ConvertFrom-Utf8Base64 "5o6n5Yi25Y+w6buR"

$outputDir = Join-Path $ProjectRoot "brand\prism-h3\exports"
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

function New-Pen {
  param([System.Drawing.Color]$Color, [float]$Width)
  $pen = [System.Drawing.Pen]::new($Color, $Width)
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  return $pen
}

function Draw-PrismMark {
  param(
    [System.Drawing.Graphics]$Graphics,
    [System.Drawing.RectangleF]$Bounds,
    [bool]$WithBackground = $true
  )

  $state = $Graphics.Save()
  $Graphics.TranslateTransform($Bounds.X, $Bounds.Y)
  $Graphics.ScaleTransform($Bounds.Width / 1024.0, $Bounds.Height / 1024.0)

  if ($WithBackground) {
    $backgroundRect = [System.Drawing.RectangleF]::new(16, 16, 992, 992)
    $backgroundPath = New-RoundedPath -Rect $backgroundRect -Radius 220
    $backgroundBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
      $backgroundRect,
      [System.Drawing.Color]::FromArgb(255, 25, 33, 49),
      [System.Drawing.Color]::FromArgb(255, 7, 10, 16),
      48.0
    )
    $Graphics.FillPath($backgroundBrush, $backgroundPath)
    $borderPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 45, 55, 71), 10)
    $Graphics.DrawPath($borderPen, $backgroundPath)
    $borderPen.Dispose()
    $backgroundBrush.Dispose()
    $backgroundPath.Dispose()
  }

  $cream = [System.Drawing.Color]::FromArgb(255, 255, 244, 231)
  $coral = [System.Drawing.Color]::FromArgb(255, 255, 95, 69)
  $violet = [System.Drawing.Color]::FromArgb(255, 157, 123, 255)
  $cyan = [System.Drawing.Color]::FromArgb(255, 70, 215, 212)

  $beams = @(
    @{ A = [System.Drawing.PointF]::new(102, 512); B = [System.Drawing.PointF]::new(374, 512); Color = $cream },
    @{ A = [System.Drawing.PointF]::new(650, 438); B = [System.Drawing.PointF]::new(930, 286); Color = $coral },
    @{ A = [System.Drawing.PointF]::new(690, 512); B = [System.Drawing.PointF]::new(936, 512); Color = $violet },
    @{ A = [System.Drawing.PointF]::new(650, 586); B = [System.Drawing.PointF]::new(930, 738); Color = $cyan }
  )
  foreach ($beam in $beams) {
    $glow = New-Pen -Color ([System.Drawing.Color]::FromArgb(34, $beam.Color.R, $beam.Color.G, $beam.Color.B)) -Width 74
    $line = New-Pen -Color $beam.Color -Width 42
    $Graphics.DrawLine($glow, $beam.A, $beam.B)
    $Graphics.DrawLine($line, $beam.A, $beam.B)
    $glow.Dispose()
    $line.Dispose()
  }

  $triangle = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $triangle.AddPolygon([System.Drawing.PointF[]]@(
    [System.Drawing.PointF]::new(365, 222),
    [System.Drawing.PointF]::new(365, 802),
    [System.Drawing.PointF]::new(730, 512)
  ))
  $triangleBounds = [System.Drawing.RectangleF]::new(365, 222, 365, 580)
  $triangleBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    $triangleBounds,
    [System.Drawing.Color]::FromArgb(255, 43, 56, 80),
    [System.Drawing.Color]::FromArgb(255, 13, 19, 29),
    52.0
  )
  $triangleOutline = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 246, 239, 229), 24)
  $triangleOutline.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $Graphics.FillPath($triangleBrush, $triangle)
  $Graphics.DrawPath($triangleOutline, $triangle)

  $inside = New-Pen -Color ([System.Drawing.Color]::FromArgb(226, 255, 243, 223)) -Width 17
  $Graphics.DrawLine($inside, [System.Drawing.PointF]::new(380, 512), [System.Drawing.PointF]::new(676, 512))
  $coreBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 248, 238))
  $Graphics.FillEllipse($coreBrush, 657, 493, 38, 38)

  $coreBrush.Dispose()
  $inside.Dispose()
  $triangleOutline.Dispose()
  $triangleBrush.Dispose()
  $triangle.Dispose()
  $Graphics.Restore($state)
}

function New-Canvas {
  param([int]$Width, [int]$Height)
  $bitmap = [System.Drawing.Bitmap]::new($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  return [pscustomobject]@{ Bitmap = $bitmap; Graphics = $graphics }
}

function Draw-SpacedText {
  param(
    [System.Drawing.Graphics]$Graphics,
    [string]$Text,
    [System.Drawing.Font]$Font,
    [System.Drawing.Brush]$Brush,
    [float]$X,
    [float]$Y,
    [float]$Spacing
  )
  $format = [System.Drawing.StringFormat]::GenericTypographic
  foreach ($character in $Text.ToCharArray()) {
    $value = [string]$character
    $Graphics.DrawString($value, $Font, $Brush, $X, $Y, $format)
    $size = $Graphics.MeasureString($value, $Font, 500, $format)
    $X += $size.Width + $Spacing
  }
  return $X
}

function New-IconBitmap {
  param([int]$Size, [bool]$WithBackground = $true)
  $canvas = New-Canvas -Width $Size -Height $Size
  $canvas.Graphics.Clear([System.Drawing.Color]::Transparent)
  Draw-PrismMark -Graphics $canvas.Graphics -Bounds ([System.Drawing.RectangleF]::new(0, 0, $Size, $Size)) -WithBackground $WithBackground
  $canvas.Graphics.Dispose()
  return $canvas.Bitmap
}

function New-HorizontalLogo {
  param([bool]$ForDarkBackground)
  $canvas = New-Canvas -Width 1600 -Height 440
  $canvas.Graphics.Clear([System.Drawing.Color]::Transparent)
  Draw-PrismMark -Graphics $canvas.Graphics -Bounds ([System.Drawing.RectangleF]::new(24, 24, 392, 392)) -WithBackground $true

  $mainColor = if ($ForDarkBackground) { [System.Drawing.Color]::FromArgb(255, 247, 244, 238) } else { [System.Drawing.Color]::FromArgb(255, 17, 23, 34) }
  $subColor = if ($ForDarkBackground) { [System.Drawing.Color]::FromArgb(255, 152, 160, 173) } else { [System.Drawing.Color]::FromArgb(255, 96, 106, 120) }
  $mainBrush = [System.Drawing.SolidBrush]::new($mainColor)
  $h3Brush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 103, 75))
  $subBrush = [System.Drawing.SolidBrush]::new($subColor)
  $mainFont = [System.Drawing.Font]::new("Segoe UI", 148, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $subFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 38, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

  $endX = Draw-SpacedText -Graphics $canvas.Graphics -Text "PRISM" -Font $mainFont -Brush $mainBrush -X 470 -Y 76 -Spacing 12
  [void](Draw-SpacedText -Graphics $canvas.Graphics -Text "H3" -Font $mainFont -Brush $h3Brush -X ($endX + 32) -Y 76 -Spacing 2)
  [void](Draw-SpacedText -Graphics $canvas.Graphics -Text $zhConsole -Font $subFont -Brush $subBrush -X 480 -Y 286 -Spacing 9)

  $subFont.Dispose()
  $mainFont.Dispose()
  $subBrush.Dispose()
  $h3Brush.Dispose()
  $mainBrush.Dispose()
  $canvas.Graphics.Dispose()
  return $canvas.Bitmap
}

$icon1024 = New-IconBitmap -Size 1024 -WithBackground $true
$icon1024.Save((Join-Path $outputDir "prism-h3-icon-1024.png"), [System.Drawing.Imaging.ImageFormat]::Png)

$mark1024 = New-IconBitmap -Size 1024 -WithBackground $false
$mark1024.Save((Join-Path $outputDir "prism-h3-mark-transparent-1024.png"), [System.Drawing.Imaging.ImageFormat]::Png)

$logoDark = New-HorizontalLogo -ForDarkBackground $true
$logoDark.Save((Join-Path $outputDir "prism-h3-logo-on-dark.png"), [System.Drawing.Imaging.ImageFormat]::Png)

$logoLight = New-HorizontalLogo -ForDarkBackground $false
$logoLight.Save((Join-Path $outputDir "prism-h3-logo-on-light.png"), [System.Drawing.Imaging.ImageFormat]::Png)

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$icoImages = @()
foreach ($size in $sizes) {
  $bitmap = New-IconBitmap -Size $size -WithBackground $true
  $bitmap.Save((Join-Path $outputDir "prism-h3-icon-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $stream = [System.IO.MemoryStream]::new()
  $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
  $icoImages += [pscustomobject]@{ Size = $size; Bytes = $stream.ToArray() }
  $stream.Dispose()
  $bitmap.Dispose()
}

$icoPath = Join-Path $outputDir "prism-h3-icon.ico"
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

$preview = New-Canvas -Width 1800 -Height 1120
$previewRect = [System.Drawing.RectangleF]::new(0, 0, 1800, 1120)
$previewBg = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
  $previewRect,
  [System.Drawing.Color]::FromArgb(255, 20, 27, 40),
  [System.Drawing.Color]::FromArgb(255, 6, 9, 15),
  42.0
)
$preview.Graphics.FillRectangle($previewBg, $previewRect)

$titleFont = [System.Drawing.Font]::new("Segoe UI", 62, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$labelFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 25, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$smallFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 19, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$whiteBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 247, 244, 238))
$mutedBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 152, 160, 173))
$preview.Graphics.DrawString("PRISM H3", $titleFont, $whiteBrush, 78, 54)
$preview.Graphics.DrawString($zhPreviewSubtitle, $labelFont, $mutedBrush, 82, 134)

$preview.Graphics.DrawImage($icon1024, [System.Drawing.RectangleF]::new(82, 230, 540, 540))
$preview.Graphics.DrawString($zhAppIcon, $labelFont, $whiteBrush, 82, 798)
$preview.Graphics.DrawString($zhIconMeaning, $smallFont, $mutedBrush, 82, 842)

$preview.Graphics.DrawImage($logoDark, [System.Drawing.RectangleF]::new(700, 215, 1010, 278))
$preview.Graphics.DrawString($zhLogoDark, $labelFont, $whiteBrush, 716, 518)

$lightCardRect = [System.Drawing.RectangleF]::new(700, 590, 1010, 278)
$lightCardPath = New-RoundedPath -Rect $lightCardRect -Radius 32
$lightBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 243, 244, 246))
$preview.Graphics.FillPath($lightBrush, $lightCardPath)
$preview.Graphics.DrawImage($logoLight, [System.Drawing.RectangleF]::new(718, 602, 974, 268))
$preview.Graphics.DrawString($zhLogoLight, $labelFont, $whiteBrush, 716, 894)

$swatches = @(
  [pscustomobject]@{ Name = $zhCoral; Hex = "#FF5F45"; Color = [System.Drawing.Color]::FromArgb(255, 255, 95, 69) }
  [pscustomobject]@{ Name = $zhViolet; Hex = "#9D7BFF"; Color = [System.Drawing.Color]::FromArgb(255, 157, 123, 255) }
  [pscustomobject]@{ Name = $zhCyan; Hex = "#46D7D4"; Color = [System.Drawing.Color]::FromArgb(255, 70, 215, 212) }
  [pscustomobject]@{ Name = $zhBlack; Hex = "#090D15"; Color = [System.Drawing.Color]::FromArgb(255, 9, 13, 21) }
)
$x = 82
foreach ($swatch in $swatches) {
  $brush = [System.Drawing.SolidBrush]::new($swatch.Color)
  $preview.Graphics.FillRectangle($brush, $x, 950, 58, 58)
  $preview.Graphics.DrawString($swatch.Name, $smallFont, $whiteBrush, $x + 72, 946)
  $preview.Graphics.DrawString($swatch.Hex, $smallFont, $mutedBrush, $x + 72, 980)
  $x += 310
  $brush.Dispose()
}

$previewPath = Join-Path $outputDir "prism-h3-brand-preview.png"
$preview.Bitmap.Save($previewPath, [System.Drawing.Imaging.ImageFormat]::Png)

$lightBrush.Dispose()
$lightCardPath.Dispose()
$mutedBrush.Dispose()
$whiteBrush.Dispose()
$smallFont.Dispose()
$labelFont.Dispose()
$titleFont.Dispose()
$previewBg.Dispose()
$preview.Graphics.Dispose()
$preview.Bitmap.Dispose()
$logoLight.Dispose()
$logoDark.Dispose()
$mark1024.Dispose()
$icon1024.Dispose()

Write-Output "Created PRISM H3 brand exports in $outputDir"
