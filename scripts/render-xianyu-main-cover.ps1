param(
    [string]$OutputPath = "output/marketing/xianyu/miniMax-h3-local-deployment-cover-v1.png"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$uiPath = Join-Path $projectRoot "brand/prism-h3/qa/PRISM-H3-desktop-window.png"
$installerPath = Join-Path $projectRoot "output/PRISM-H3-Installer-UI-Preview.png"
$iconPath = Join-Path $projectRoot "brand/prism-h3/ai/final/PRISM-H3-icon-256.png"
$targetPath = Join-Path $projectRoot $OutputPath
$targetDir = Split-Path -Parent $targetPath

if (-not (Test-Path -LiteralPath $uiPath)) { throw "Missing UI screenshot: $uiPath" }
if (-not (Test-Path -LiteralPath $installerPath)) { throw "Missing installer screenshot: $installerPath" }
if (-not (Test-Path -LiteralPath $iconPath)) { throw "Missing PRISM icon: $iconPath" }

New-Item -ItemType Directory -Path $targetDir -Force | Out-Null

function New-RoundedPath {
    param(
        [System.Drawing.RectangleF]$Rect,
        [float]$Radius
    )

    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $diameter = $Radius * 2
    $arc = [System.Drawing.RectangleF]::new($Rect.X, $Rect.Y, $diameter, $diameter)
    $path.AddArc($arc, 180, 90)
    $arc.X = $Rect.Right - $diameter
    $path.AddArc($arc, 270, 90)
    $arc.Y = $Rect.Bottom - $diameter
    $path.AddArc($arc, 0, 90)
    $arc.X = $Rect.X
    $path.AddArc($arc, 90, 90)
    $path.CloseFigure()
    return $path
}

function Draw-RoundedRectangle {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.Brush]$Brush,
        [System.Drawing.RectangleF]$Rect,
        [float]$Radius,
        [System.Drawing.Pen]$Pen = $null
    )

    $path = New-RoundedPath -Rect $Rect -Radius $Radius
    try {
        if ($Brush) { $Graphics.FillPath($Brush, $path) }
        if ($Pen) { $Graphics.DrawPath($Pen, $path) }
    }
    finally {
        $path.Dispose()
    }
}

function Draw-RoundedImage {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.Image]$Image,
        [System.Drawing.RectangleF]$Destination,
        [System.Drawing.RectangleF]$Source,
        [float]$Radius
    )

    $state = $Graphics.Save()
    $path = New-RoundedPath -Rect $Destination -Radius $Radius
    $destinationRect = [System.Drawing.Rectangle]::Round($Destination)
    $sourceRect = [System.Drawing.Rectangle]::Round($Source)
    try {
        $Graphics.SetClip($path)
        $Graphics.DrawImage(
            $Image,
            $destinationRect,
            $sourceRect.X,
            $sourceRect.Y,
            $sourceRect.Width,
            $sourceRect.Height,
            [System.Drawing.GraphicsUnit]::Pixel
        )
    }
    finally {
        $Graphics.Restore($state)
        $path.Dispose()
    }
}

$canvas = [System.Drawing.Bitmap]::new(1200, 1200, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($canvas)
$uiImage = [System.Drawing.Image]::FromFile($uiPath)
$installerImage = [System.Drawing.Image]::FromFile($installerPath)
$iconImage = [System.Drawing.Image]::FromFile($iconPath)

$smallBrandFont = $null
$smallBrandBrush = $null
$topBadgeBrush = $null
$topBadgePen = $null
$badgeFont = $null
$accentBrush = $null
$titleFont = $null
$titleBrush = $null
$subtitleFont = $null
$installBrush = $null
$installFont = $null
$installTextBrush = $null
$installTextFormat = $null
$supportFont = $null
$supportBrush = $null
$uiShadow = $null
$uiFrameBrush = $null
$uiFramePen = $null
$installerShadow = $null
$installerFrameBrush = $null
$installerFramePen = $null

try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

    $backgroundRect = [System.Drawing.Rectangle]::new(0, 0, 1200, 1200)
    $backgroundBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $backgroundRect,
        [System.Drawing.Color]::FromArgb(255, 7, 10, 15),
        [System.Drawing.Color]::FromArgb(255, 15, 18, 27),
        90
    )
    $graphics.FillRectangle($backgroundBrush, $backgroundRect)
    $backgroundBrush.Dispose()

    $glowPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $glowPath.AddEllipse(-210, 360, 840, 840)
    $glowBrush = [System.Drawing.Drawing2D.PathGradientBrush]::new($glowPath)
    $glowBrush.CenterColor = [System.Drawing.Color]::FromArgb(80, 255, 103, 59)
    $glowBrush.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 255, 103, 59))
    $graphics.FillPath($glowBrush, $glowPath)
    $glowBrush.Dispose()
    $glowPath.Dispose()

    $graphics.DrawImage($iconImage, [System.Drawing.Rectangle]::new(66, 58, 70, 70))
    $smallBrandFont = [System.Drawing.Font]::new("Segoe UI", 26, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $smallBrandBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(245, 247, 243, 236))
    $graphics.DrawString("PRISM H3", $smallBrandFont, $smallBrandBrush, 152, 75)

    $topBadgeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(28, 255, 177, 94))
    $topBadgePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(110, 255, 177, 94), 1.5)
    $topBadgeRect = [System.Drawing.RectangleF]::new(925, 66, 208, 54)
    Draw-RoundedRectangle -Graphics $graphics -Brush $topBadgeBrush -Rect $topBadgeRect -Radius 27 -Pen $topBadgePen
    $badgeFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 22, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $accentBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 177, 94))
    $graphics.DrawString("本地 AI 视频工作台", $badgeFont, $accentBrush, 950, 79)

    $titleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 100, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $titleBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 247, 243, 236))
    $graphics.DrawString("MiniMax H3", $titleFont, $titleBrush, 64, 145)

    $subtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 82, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("本地部署", $subtitleFont, $titleBrush, 65, 267)

    $installRect = [System.Drawing.RectangleF]::new(66, 394, 330, 104)
    $installBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(66, 394, 330, 104),
        [System.Drawing.Color]::FromArgb(255, 255, 103, 59),
        [System.Drawing.Color]::FromArgb(255, 255, 177, 94),
        0
    )
    Draw-RoundedRectangle -Graphics $graphics -Brush $installBrush -Rect $installRect -Radius 22
    $installFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 50, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $installTextBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 20, 14, 12))
    $installTextFormat = [System.Drawing.StringFormat]::new()
    $installTextFormat.Alignment = [System.Drawing.StringAlignment]::Center
    $installTextFormat.LineAlignment = [System.Drawing.StringAlignment]::Center
    $graphics.DrawString("一键安装", $installFont, $installTextBrush, $installRect, $installTextFormat)

    $supportFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 28, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $supportBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 184, 190, 201))
    $graphics.DrawString("无需复杂节点  ·  中文可视化前端", $supportFont, $supportBrush, 66, 528)

    $uiShadow = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(100, 0, 0, 0))
    $uiShadowRect = [System.Drawing.RectangleF]::new(67, 628, 1068, 510)
    Draw-RoundedRectangle -Graphics $graphics -Brush $uiShadow -Rect $uiShadowRect -Radius 30

    $uiFrameBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 17, 22, 30))
    $uiFramePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(115, 255, 103, 59), 2)
    $uiFrameRect = [System.Drawing.RectangleF]::new(55, 614, 1068, 510)
    Draw-RoundedRectangle -Graphics $graphics -Brush $uiFrameBrush -Rect $uiFrameRect -Radius 30 -Pen $uiFramePen

    $uiDestination = [System.Drawing.RectangleF]::new(66, 625, 1046, 488)
    $uiSource = [System.Drawing.RectangleF]::new(110, 210, 1230, 574)
    Draw-RoundedImage -Graphics $graphics -Image $uiImage -Destination $uiDestination -Source $uiSource -Radius 22

    $installerShadow = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(125, 0, 0, 0))
    $installerShadowRect = [System.Drawing.RectangleF]::new(748, 415, 396, 308)
    Draw-RoundedRectangle -Graphics $graphics -Brush $installerShadow -Rect $installerShadowRect -Radius 22

    $installerFrameBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 20, 25, 34))
    $installerFramePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(200, 255, 103, 59), 2)
    $installerFrameRect = [System.Drawing.RectangleF]::new(736, 403, 396, 308)
    Draw-RoundedRectangle -Graphics $graphics -Brush $installerFrameBrush -Rect $installerFrameRect -Radius 22 -Pen $installerFramePen

    $installerDestination = [System.Drawing.RectangleF]::new(746, 413, 376, 288)
    $installerSource = [System.Drawing.RectangleF]::new(0, 0, $installerImage.Width, $installerImage.Height)
    Draw-RoundedImage -Graphics $graphics -Image $installerImage -Destination $installerDestination -Source $installerSource -Radius 15

    $canvas.Save($targetPath, [System.Drawing.Imaging.ImageFormat]::Png)
}
finally {
    foreach ($resource in @(
        $smallBrandFont, $smallBrandBrush, $topBadgeBrush, $topBadgePen, $badgeFont, $accentBrush,
        $titleFont, $titleBrush, $subtitleFont, $installBrush, $installFont, $installTextBrush,
        $installTextFormat, $supportFont, $supportBrush, $uiShadow, $uiFrameBrush, $uiFramePen,
        $installerShadow, $installerFrameBrush, $installerFramePen
    )) {
        if ($null -ne $resource) { $resource.Dispose() }
    }
    $iconImage.Dispose()
    $installerImage.Dispose()
    $uiImage.Dispose()
    $graphics.Dispose()
    $canvas.Dispose()
}

Write-Output $targetPath
