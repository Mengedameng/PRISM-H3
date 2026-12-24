param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$outputDir = Join-Path $ProjectRoot "brand\prism-h3\icon-candidates\exports"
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

function Draw-TriPrism {
  param(
    [System.Drawing.Graphics]$Graphics,
    [System.Drawing.RectangleF]$Bounds,
    [bool]$WithTile,
    [bool]$WithWhiteKeyline
  )

  $state = $Graphics.Save()
  $Graphics.TranslateTransform($Bounds.X, $Bounds.Y)
  $Graphics.ScaleTransform($Bounds.Width / 1024.0, $Bounds.Height / 1024.0)

  $violet = [System.Drawing.Color]::FromArgb(255, 91, 66, 243)
  $cyan = [System.Drawing.Color]::FromArgb(255, 66, 232, 224)
  $pink = [System.Drawing.Color]::FromArgb(255, 255, 79, 129)
  $yellow = [System.Drawing.Color]::FromArgb(255, 255, 216, 77)
  $navy = [System.Drawing.Color]::FromArgb(255, 23, 32, 93)

  if ($WithTile) {
    $tile = New-RoundedPath -Rect ([System.Drawing.RectangleF]::new(48, 48, 928, 928)) -Radius 224
    $tileBrush = [System.Drawing.SolidBrush]::new($violet)
    $Graphics.FillPath($tileBrush, $tile)
    $tileBrush.Dispose()
    $tile.Dispose()
    $top = [System.Drawing.PointF]::new(512, 210)
    $left = [System.Drawing.PointF]::new(252, 706)
    $right = [System.Drawing.PointF]::new(772, 706)
    $center = [System.Drawing.PointF]::new(512, 526)
    $outlineWidth = 34
    $dividerWidth = 26
  } else {
    $top = [System.Drawing.PointF]::new(512, 112)
    $left = [System.Drawing.PointF]::new(132, 832)
    $right = [System.Drawing.PointF]::new(892, 832)
    $center = [System.Drawing.PointF]::new(512, 570)
    $outlineWidth = 50
    $dividerWidth = 40
    if ($WithWhiteKeyline) {
      $keyline = [System.Drawing.Pen]::new([System.Drawing.Color]::White, 92)
      $keyline.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
      $Graphics.DrawPolygon($keyline, [System.Drawing.PointF[]]@($top, $right, $left))
      $keyline.Dispose()
    }
  }

  $cyanBrush = [System.Drawing.SolidBrush]::new($cyan)
  $pinkBrush = [System.Drawing.SolidBrush]::new($pink)
  $yellowBrush = [System.Drawing.SolidBrush]::new($yellow)
  $Graphics.FillPolygon($cyanBrush, [System.Drawing.PointF[]]@($top, $left, $center))
  $Graphics.FillPolygon($pinkBrush, [System.Drawing.PointF[]]@($top, $center, $right))
  $Graphics.FillPolygon($yellowBrush, [System.Drawing.PointF[]]@($left, $right, $center))

  $outline = [System.Drawing.Pen]::new($navy, $outlineWidth)
  $outline.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $Graphics.DrawPolygon($outline, [System.Drawing.PointF[]]@($top, $right, $left))
  $divider = [System.Drawing.Pen]::new($navy, $dividerWidth)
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
  $Graphics.Restore($state)
}

function Draw-H3Monogram {
  param(
    [System.Drawing.Graphics]$Graphics,
    [System.Drawing.RectangleF]$Bounds
  )

  $state = $Graphics.Save()
  $Graphics.TranslateTransform($Bounds.X, $Bounds.Y)
  $Graphics.ScaleTransform($Bounds.Width / 1024.0, $Bounds.Height / 1024.0)

  $tile = New-RoundedPath -Rect ([System.Drawing.RectangleF]::new(48, 48, 928, 928)) -Radius 224
  $coralBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 91, 66))
  $Graphics.FillPath($coralBrush, $tile)

  $whiteBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
  $font = [System.Drawing.Font]::new("Segoe UI", 420, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $format = [System.Drawing.StringFormat]::new()
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $Graphics.DrawString("H3", $font, $whiteBrush, [System.Drawing.RectangleF]::new(54, 86, 916, 852), $format)

  $format.Dispose()
  $font.Dispose()
  $whiteBrush.Dispose()
  $coralBrush.Dispose()
  $tile.Dispose()
  $Graphics.Restore($state)
}

function New-CandidateBitmap {
  param([ValidateSet("A", "B", "C")][string]$Candidate, [int]$Size)
  $canvas = New-Canvas -Width $Size -Height $Size
  $canvas.Graphics.Clear([System.Drawing.Color]::Transparent)
  $bounds = [System.Drawing.RectangleF]::new(0, 0, $Size, $Size)
  switch ($Candidate) {
    "A" { Draw-TriPrism -Graphics $canvas.Graphics -Bounds $bounds -WithTile $true -WithWhiteKeyline $false }
    "B" { Draw-H3Monogram -Graphics $canvas.Graphics -Bounds $bounds }
    "C" { Draw-TriPrism -Graphics $canvas.Graphics -Bounds $bounds -WithTile $false -WithWhiteKeyline $true }
  }
  $canvas.Graphics.Dispose()
  return $canvas.Bitmap
}

$masters = @{}
foreach ($candidate in @("A", "B", "C")) {
  $master = New-CandidateBitmap -Candidate $candidate -Size 1024
  $master.Save((Join-Path $outputDir "$candidate-1024.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $masters[$candidate] = $master
  foreach ($size in @(16, 24, 32, 48, 64, 128, 256)) {
    $bitmap = New-CandidateBitmap -Candidate $candidate -Size $size
    $bitmap.Save((Join-Path $outputDir "$candidate-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
  }
}

$board = New-Canvas -Width 1800 -Height 1050
$board.Graphics.Clear([System.Drawing.Color]::FromArgb(255, 235, 238, 245))
$titleFont = [System.Drawing.Font]::new("Segoe UI", 54, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$labelFont = [System.Drawing.Font]::new("Segoe UI", 34, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$smallFont = [System.Drawing.Font]::new("Segoe UI", 18, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$navyBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 23, 32, 63))
$lightBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
$darkCardBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 15, 19, 30))
$lightCardBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)

$board.Graphics.DrawString("PRISM H3  /  APP ICON OPTIONS", $titleFont, $navyBrush, 72, 42)
$board.Graphics.DrawString("Large view + 64 / 32 / 16 px checks on light and dark desktops", $smallFont, $navyBrush, 76, 112)

$candidates = @(
  [pscustomobject]@{ Code = "A"; Name = "FLAT PRISM" },
  [pscustomobject]@{ Code = "B"; Name = "H3 MONOGRAM" },
  [pscustomobject]@{ Code = "C"; Name = "OPEN MARK" }
)

$cardX = 70
foreach ($candidate in $candidates) {
  $lightRect = [System.Drawing.RectangleF]::new($cardX, 180, 520, 520)
  $darkRect = [System.Drawing.RectangleF]::new($cardX, 720, 520, 250)
  $lightPath = New-RoundedPath -Rect $lightRect -Radius 34
  $darkPath = New-RoundedPath -Rect $darkRect -Radius 34
  $board.Graphics.FillPath($lightCardBrush, $lightPath)
  $board.Graphics.FillPath($darkCardBrush, $darkPath)
  $board.Graphics.DrawString($candidate.Code, $labelFont, $navyBrush, $cardX + 26, 202)
  $board.Graphics.DrawString($candidate.Name, $smallFont, $navyBrush, $cardX + 74, 216)
  $board.Graphics.DrawImage($masters[$candidate.Code], [System.Drawing.RectangleF]::new($cardX + 85, 280, 350, 350))

  $sampleX = $cardX + 62
  foreach ($size in @(64, 32, 16)) {
    $board.Graphics.DrawImage($masters[$candidate.Code], [System.Drawing.RectangleF]::new($sampleX, 790, $size, $size))
    $board.Graphics.DrawString("${size}px", $smallFont, $lightBrush, $sampleX - 2, 884)
    $sampleX += 148
  }

  $darkPath.Dispose()
  $lightPath.Dispose()
  $cardX += 570
}

$boardPath = Join-Path $outputDir "PRISM-H3-icon-options-ABC.png"
$board.Bitmap.Save($boardPath, [System.Drawing.Imaging.ImageFormat]::Png)

$lightCardBrush.Dispose()
$darkCardBrush.Dispose()
$lightBrush.Dispose()
$navyBrush.Dispose()
$smallFont.Dispose()
$labelFont.Dispose()
$titleFont.Dispose()
$board.Graphics.Dispose()
$board.Bitmap.Dispose()
foreach ($master in $masters.Values) { $master.Dispose() }

Write-Output $boardPath
