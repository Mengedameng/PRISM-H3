param(
    [string]$OutputPath = "output/marketing/xianyu/miniMax-h3-feature-overview-page-v2.png"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$uiPath = Join-Path $projectRoot "brand/prism-h3/qa/PRISM-H3-desktop-window.png"
$iconPath = Join-Path $projectRoot "brand/prism-h3/ai/final/PRISM-H3-icon-256.png"
$targetPath = Join-Path $projectRoot $OutputPath

if (-not (Test-Path -LiteralPath $uiPath)) { throw "Missing UI screenshot: $uiPath" }
if (-not (Test-Path -LiteralPath $iconPath)) { throw "Missing icon: $iconPath" }
New-Item -ItemType Directory -Path (Split-Path -Parent $targetPath) -Force | Out-Null

function New-RoundedPath {
    param([System.Drawing.RectangleF]$Rect, [float]$Radius)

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

function Draw-FeatureCard {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.RectangleF]$Rect,
        [string]$Number,
        [string]$Title,
        [string]$Description,
        [System.Drawing.Font]$NumberFont,
        [System.Drawing.Font]$TitleFont,
        [System.Drawing.Font]$DescriptionFont,
        [System.Drawing.Brush]$CardBrush,
        [System.Drawing.Pen]$CardPen,
        [System.Drawing.Brush]$AccentBrush,
        [System.Drawing.Brush]$WhiteBrush,
        [System.Drawing.Brush]$MutedBrush
    )

    Draw-RoundedRectangle -Graphics $Graphics -Brush $CardBrush -Rect $Rect -Radius 26 -Pen $CardPen

    $numberRect = [System.Drawing.RectangleF]::new($Rect.X + 24, $Rect.Y + 24, 62, 62)
    Draw-RoundedRectangle -Graphics $Graphics -Brush $AccentBrush -Rect $numberRect -Radius 31
    $numberFormat = [System.Drawing.StringFormat]::new()
    try {
        $numberFormat.Alignment = [System.Drawing.StringAlignment]::Center
        $numberFormat.LineAlignment = [System.Drawing.StringAlignment]::Center
        $Graphics.DrawString($Number, $NumberFont, [System.Drawing.Brushes]::Black, $numberRect, $numberFormat)
    }
    finally {
        $numberFormat.Dispose()
    }

    $Graphics.DrawString($Title, $TitleFont, $WhiteBrush, $Rect.X + 104, $Rect.Y + 29)
    $descriptionRect = [System.Drawing.RectangleF]::new($Rect.X + 26, $Rect.Y + 108, $Rect.Width - 52, 73)
    $Graphics.DrawString($Description, $DescriptionFont, $MutedBrush, $descriptionRect)
}

$canvas = [System.Drawing.Bitmap]::new(1536, 1536, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($canvas)
$uiImage = [System.Drawing.Image]::FromFile($uiPath)
$iconImage = [System.Drawing.Image]::FromFile($iconPath)

$brandFont = $null
$titleFont = $null
$subtitleFont = $null
$pillFont = $null
$featureNumberFont = $null
$featureTitleFont = $null
$featureDescriptionFont = $null
$statusFont = $null
$whiteBrush = $null
$mutedBrush = $null
$accentBrush = $null
$panelBrush = $null
$panelPen = $null
$cardBrush = $null
$cardPen = $null
$pillBrush = $null
$pillPen = $null
$shadowBrush = $null
$statusMaskBrush = $null

try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $backgroundRect = [System.Drawing.Rectangle]::new(0, 0, 1536, 1536)
    $backgroundBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $backgroundRect,
        [System.Drawing.Color]::FromArgb(255, 7, 10, 15),
        [System.Drawing.Color]::FromArgb(255, 16, 20, 29),
        90
    )
    $graphics.FillRectangle($backgroundBrush, $backgroundRect)
    $backgroundBrush.Dispose()

    $glowPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $glowPath.AddEllipse(-280, 260, 1050, 1050)
    $glowBrush = [System.Drawing.Drawing2D.PathGradientBrush]::new($glowPath)
    $glowBrush.CenterColor = [System.Drawing.Color]::FromArgb(50, 255, 103, 59)
    $glowBrush.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 255, 103, 59))
    $graphics.FillPath($glowBrush, $glowPath)
    $glowBrush.Dispose()
    $glowPath.Dispose()

    $whiteBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 247, 243, 236))
    $mutedBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 165, 174, 189))
    $accentBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 126, 72))
    $panelBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 14, 18, 25))
    $panelPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(155, 255, 103, 59), 3)
    $cardBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(225, 17, 22, 30))
    $cardPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(100, 255, 177, 94), 2)
    $pillBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(35, 255, 103, 59))
    $pillPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(170, 255, 103, 59), 2)
    $shadowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(120, 0, 0, 0))
    $statusMaskBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(1321, 553, 95, 28),
        [System.Drawing.Color]::FromArgb(255, 21, 27, 36),
        [System.Drawing.Color]::FromArgb(255, 20, 25, 34),
        0
    )

    $graphics.DrawImage($iconImage, [System.Drawing.Rectangle]::new(72, 54, 62, 62))
    $brandFont = [System.Drawing.Font]::new("Segoe UI", 27, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("PRISM H3", $brandFont, $whiteBrush, 152, 69)

    $titleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 66, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $subtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 36, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("常用功能，都整合在一个控制台", $titleFont, $whiteBrush, 70, 142)
    $graphics.DrawString("从启动、创作到对比与下载，不用在复杂节点间来回切换", $subtitleFont, $mutedBrush, 74, 241)

    $shadowRect = [System.Drawing.RectangleF]::new(82, 325, 1392, 558)
    Draw-RoundedRectangle -Graphics $graphics -Brush $shadowBrush -Rect $shadowRect -Radius 34
    $panelRect = [System.Drawing.RectangleF]::new(66, 309, 1392, 558)
    Draw-RoundedRectangle -Graphics $graphics -Brush $panelBrush -Rect $panelRect -Radius 34 -Pen $panelPen
    $uiDestination = [System.Drawing.RectangleF]::new(78, 321, 1368, 534)
    $uiSource = [System.Drawing.RectangleF]::new(110, 210, 1230, 480)
    Draw-RoundedImage -Graphics $graphics -Image $uiImage -Destination $uiDestination -Source $uiSource -Radius 24
    $graphics.FillRectangle($statusMaskBrush, [System.Drawing.RectangleF]::new(1321, 553, 95, 28))

    $statusRect = [System.Drawing.RectangleF]::new(1302, 543, 124, 42)
    Draw-RoundedRectangle -Graphics $graphics -Brush $pillBrush -Rect $statusRect -Radius 21 -Pen $pillPen
    $statusFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 20, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $statusFormat = [System.Drawing.StringFormat]::new()
    try {
        $statusFormat.Alignment = [System.Drawing.StringAlignment]::Center
        $statusFormat.LineAlignment = [System.Drawing.StringAlignment]::Center
        $graphics.DrawString("多图参考", $statusFont, $accentBrush, $statusRect, $statusFormat)
    }
    finally {
        $statusFormat.Dispose()
    }

    $featureNumberFont = [System.Drawing.Font]::new("Segoe UI", 25, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $featureTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 31, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $featureDescriptionFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 23, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

    Draw-FeatureCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(66, 915, 440, 215)) -Number "01" -Title "四种生成模式" -Description "文生 · 首帧 · 首尾帧 · 全能参考" -NumberFont $featureNumberFont -TitleFont $featureTitleFont -DescriptionFont $featureDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-FeatureCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(548, 915, 440, 215)) -Number "02" -Title "后台一键启停" -Description "自动发现 · 启动连接 · 安全关闭" -NumberFont $featureNumberFont -TitleFont $featureTitleFont -DescriptionFont $featureDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-FeatureCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(1030, 915, 440, 215)) -Number "03" -Title "快捷性能档位" -Description "标准 · 均衡 · 极速 · 自定义参数" -NumberFont $featureNumberFont -TitleFont $featureTitleFont -DescriptionFont $featureDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush

    Draw-FeatureCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(66, 1172, 440, 215)) -Number "04" -Title "素材直接拖入" -Description "粘贴、拖拽 · 最多九张参考图" -NumberFont $featureNumberFont -TitleFont $featureTitleFont -DescriptionFont $featureDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-FeatureCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(548, 1172, 440, 215)) -Number "05" -Title "RTX 视频超分" -Description "1.5–4倍 · 实时显示输出尺寸" -NumberFont $featureNumberFont -TitleFont $featureTitleFont -DescriptionFont $featureDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-FeatureCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(1030, 1172, 440, 215)) -Number "06" -Title "任务全程管理" -Description "进度、队列、历史复用、同步对比" -NumberFont $featureNumberFont -TitleFont $featureTitleFont -DescriptionFont $featureDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush

    $canvas.Save($targetPath, [System.Drawing.Imaging.ImageFormat]::Png)
}
finally {
    foreach ($resource in @(
        $brandFont, $titleFont, $subtitleFont, $pillFont, $featureNumberFont,
        $featureTitleFont, $featureDescriptionFont, $statusFont, $whiteBrush,
        $mutedBrush, $accentBrush, $panelBrush, $panelPen, $cardBrush,
        $cardPen, $pillBrush, $pillPen, $shadowBrush, $statusMaskBrush
    )) {
        if ($null -ne $resource) { $resource.Dispose() }
    }
    $iconImage.Dispose()
    $uiImage.Dispose()
    $graphics.Dispose()
    $canvas.Dispose()
}

Write-Output $targetPath
