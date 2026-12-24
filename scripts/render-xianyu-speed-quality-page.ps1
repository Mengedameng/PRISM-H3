param(
    [string]$OutputPath = "output/marketing/xianyu/miniMax-h3-speed-quality-page-v1.png"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$iconPath = Join-Path $projectRoot "brand/prism-h3/ai/final/PRISM-H3-icon-256.png"
$balancedSheetPath = Join-Path $projectRoot "output/qa/H3_F1_CHASE_10STEP_contactsheet.jpg"
$turboSheetPath = Join-Path $projectRoot "output/qa/H3_F1_CHASE_TURBO4STEP_contactsheet.jpg"
$targetPath = Join-Path $projectRoot $OutputPath

foreach ($assetPath in @($iconPath, $balancedSheetPath, $turboSheetPath)) {
    if (-not (Test-Path -LiteralPath $assetPath)) { throw "Missing asset: $assetPath" }
}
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
    try {
        $Graphics.SetClip($path)
        $Graphics.DrawImage(
            $Image,
            [System.Drawing.Rectangle]::Round($Destination),
            [System.Drawing.Rectangle]::Round($Source),
            [System.Drawing.GraphicsUnit]::Pixel
        )
    }
    finally {
        $Graphics.Restore($state)
        $path.Dispose()
    }
}

function Draw-CenteredText {
    param(
        [System.Drawing.Graphics]$Graphics,
        [string]$Text,
        [System.Drawing.Font]$Font,
        [System.Drawing.Brush]$Brush,
        [System.Drawing.RectangleF]$Rect
    )

    $format = [System.Drawing.StringFormat]::new()
    try {
        $format.Alignment = [System.Drawing.StringAlignment]::Center
        $format.LineAlignment = [System.Drawing.StringAlignment]::Center
        $Graphics.DrawString($Text, $Font, $Brush, $Rect, $format)
    }
    finally {
        $format.Dispose()
    }
}

function Draw-PresetCard {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.RectangleF]$Rect,
        [string]$Index,
        [string]$Title,
        [string]$Steps,
        [string]$Description,
        [System.Drawing.Brush]$CardBrush,
        [System.Drawing.Pen]$CardPen,
        [System.Drawing.Brush]$AccentBrush,
        [System.Drawing.Brush]$WhiteBrush,
        [System.Drawing.Brush]$MutedBrush,
        [System.Drawing.Font]$IndexFont,
        [System.Drawing.Font]$TitleFont,
        [System.Drawing.Font]$StepsFont,
        [System.Drawing.Font]$DescriptionFont
    )

    Draw-RoundedRectangle -Graphics $Graphics -Brush $CardBrush -Rect $Rect -Radius 26 -Pen $CardPen
    $indexRect = [System.Drawing.RectangleF]::new($Rect.X + 25, $Rect.Y + 24, 58, 58)
    $Graphics.FillEllipse($AccentBrush, $indexRect)
    Draw-CenteredText -Graphics $Graphics -Text $Index -Font $IndexFont -Brush ([System.Drawing.Brushes]::Black) -Rect $indexRect
    $Graphics.DrawString($Title, $TitleFont, $WhiteBrush, $Rect.X + 102, $Rect.Y + 23)
    $Graphics.DrawString($Steps, $StepsFont, $AccentBrush, $Rect.X + 28, $Rect.Y + 97)
    $Graphics.DrawString($Description, $DescriptionFont, $MutedBrush, $Rect.X + 28, $Rect.Y + 146)
}

function Draw-ActualPanel {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.Image]$Sheet,
        [System.Drawing.RectangleF]$PanelRect,
        [string]$Title,
        [string]$Badge,
        [int]$HeroCell,
        [int[]]$ThumbCells,
        [System.Drawing.Brush]$PanelBrush,
        [System.Drawing.Pen]$PanelPen,
        [System.Drawing.Brush]$BadgeBrush,
        [System.Drawing.Brush]$WhiteBrush,
        [System.Drawing.Brush]$MutedBrush,
        [System.Drawing.Font]$PanelTitleFont,
        [System.Drawing.Font]$PanelSubtitleFont,
        [System.Drawing.Font]$BadgeFont
    )

    Draw-RoundedRectangle -Graphics $Graphics -Brush $PanelBrush -Rect $PanelRect -Radius 30 -Pen $PanelPen
    $Graphics.DrawString($Title, $PanelTitleFont, $WhiteBrush, $PanelRect.X + 30, $PanelRect.Y + 25)
    $Graphics.DrawString("真实生成画面", $PanelSubtitleFont, $MutedBrush, $PanelRect.X + 31, $PanelRect.Y + 70)
    $badgeRect = [System.Drawing.RectangleF]::new($PanelRect.Right - 180, $PanelRect.Y + 26, 148, 48)
    Draw-RoundedRectangle -Graphics $Graphics -Brush $BadgeBrush -Rect $badgeRect -Radius 24
    Draw-CenteredText -Graphics $Graphics -Text $Badge -Font $BadgeFont -Brush $WhiteBrush -Rect $badgeRect

    $cellWidth = $Sheet.Width / 4
    $cellHeight = $Sheet.Height / 2
    $heroColumn = $HeroCell % 4
    $heroRow = [Math]::Floor($HeroCell / 4)
    $heroSource = [System.Drawing.RectangleF]::new($heroColumn * $cellWidth, $heroRow * $cellHeight, $cellWidth, $cellHeight)
    $heroRect = [System.Drawing.RectangleF]::new($PanelRect.X + 27, $PanelRect.Y + 111, $PanelRect.Width - 54, 342)
    Draw-RoundedImage -Graphics $Graphics -Image $Sheet -Destination $heroRect -Source $heroSource -Radius 18

    $thumbGap = 15
    $thumbWidth = ($PanelRect.Width - 54 - ($thumbGap * 2)) / 3
    for ($i = 0; $i -lt 3; $i++) {
        $cell = $ThumbCells[$i]
        $column = $cell % 4
        $row = [Math]::Floor($cell / 4)
        $source = [System.Drawing.RectangleF]::new($column * $cellWidth, $row * $cellHeight, $cellWidth, $cellHeight)
        $destination = [System.Drawing.RectangleF]::new($PanelRect.X + 27 + (($thumbWidth + $thumbGap) * $i), $PanelRect.Y + 470, $thumbWidth, 105)
        Draw-RoundedImage -Graphics $Graphics -Image $Sheet -Destination $destination -Source $source -Radius 12
    }
}

$canvas = [System.Drawing.Bitmap]::new(1536, 1536, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($canvas)
$iconImage = [System.Drawing.Image]::FromFile($iconPath)
$balancedSheet = [System.Drawing.Image]::FromFile($balancedSheetPath)
$turboSheet = [System.Drawing.Image]::FromFile($turboSheetPath)
$disposables = [System.Collections.Generic.List[System.IDisposable]]::new()

try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $background = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(0, 0, 1536, 1536),
        [System.Drawing.Color]::FromArgb(255, 6, 9, 14),
        [System.Drawing.Color]::FromArgb(255, 17, 21, 30),
        90
    )
    $disposables.Add($background)
    $graphics.FillRectangle($background, 0, 0, 1536, 1536)

    $whiteBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 248, 246, 241))
    $mutedBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 166, 176, 191))
    $accentBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 108, 59))
    $panelBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(247, 12, 16, 23))
    $cardBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(246, 22, 28, 38))
    $badgeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(225, 19, 24, 32))
    $footerBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(40, 255, 108, 59))
    foreach ($brush in @($whiteBrush, $mutedBrush, $accentBrush, $panelBrush, $cardBrush, $badgeBrush, $footerBrush)) { $disposables.Add($brush) }

    $orangePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(175, 255, 108, 59), 2)
    $softPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(100, 115, 130, 151), 2)
    foreach ($pen in @($orangePen, $softPen)) { $disposables.Add($pen) }

    $brandFont = [System.Drawing.Font]::new("Segoe UI", 27, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $titleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 65, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $subtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 32, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $presetIndexFont = [System.Drawing.Font]::new("Segoe UI", 22, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $presetTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 29, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $presetStepsFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 34, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $presetDescriptionFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 20, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $sectionFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 27, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $panelTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 27, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $panelSubtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 18, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $badgeFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 18, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $footerTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 27, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $footerTextFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 21, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    foreach ($font in @($brandFont, $titleFont, $subtitleFont, $presetIndexFont, $presetTitleFont, $presetStepsFont, $presetDescriptionFont, $sectionFont, $panelTitleFont, $panelSubtitleFont, $badgeFont, $footerTitleFont, $footerTextFont)) { $disposables.Add($font) }

    $graphics.DrawImage($iconImage, [System.Drawing.Rectangle]::new(70, 52, 62, 62))
    $graphics.DrawString("PRISM H3", $brandFont, $whiteBrush, 150, 68)
    $graphics.DrawString("速度与画质，都能自己选", $titleFont, $whiteBrush, 68, 140)
    $graphics.DrawString("三档性能预设，点一下就切换", $subtitleFont, $mutedBrush, 72, 235)

    Draw-PresetCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(66, 321, 440, 215)) -Index "01" -Title "标准档" -Steps "20 步" -Description "细节优先，适合精细成片" -CardBrush $cardBrush -CardPen $softPen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -IndexFont $presetIndexFont -TitleFont $presetTitleFont -StepsFont $presetStepsFont -DescriptionFont $presetDescriptionFont
    Draw-PresetCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(548, 321, 440, 215)) -Index "02" -Title "均衡档" -Steps "10 步" -Description "兼顾速度与画面质量" -CardBrush $cardBrush -CardPen $softPen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -IndexFont $presetIndexFont -TitleFont $presetTitleFont -StepsFont $presetStepsFont -DescriptionFont $presetDescriptionFont
    Draw-PresetCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(1030, 321, 440, 215)) -Index "03" -Title "极速档" -Steps "4 步 Turbo" -Description "等待更少，更快看到结果" -CardBrush $cardBrush -CardPen $orangePen -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -IndexFont $presetIndexFont -TitleFont $presetTitleFont -StepsFont $presetStepsFont -DescriptionFont $presetDescriptionFont

    $graphics.DrawString("两种常用档位 · 实际视频画面", $sectionFont, $whiteBrush, 68, 575)
    Draw-ActualPanel -Graphics $graphics -Sheet $balancedSheet -PanelRect ([System.Drawing.RectangleF]::new(66, 624, 680, 605)) -Title "均衡档实测" -Badge "10 步" -HeroCell 6 -ThumbCells @(0, 3, 7) -PanelBrush $panelBrush -PanelPen $softPen -BadgeBrush $badgeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -PanelTitleFont $panelTitleFont -PanelSubtitleFont $panelSubtitleFont -BadgeFont $badgeFont
    Draw-ActualPanel -Graphics $graphics -Sheet $turboSheet -PanelRect ([System.Drawing.RectangleF]::new(790, 624, 680, 605)) -Title "极速档实测" -Badge "4 步 Turbo" -HeroCell 6 -ThumbCells @(0, 3, 7) -PanelBrush $panelBrush -PanelPen $orangePen -BadgeBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -PanelTitleFont $panelTitleFont -PanelSubtitleFont $panelSubtitleFont -BadgeFont $badgeFont

    $footerRect = [System.Drawing.RectangleF]::new(66, 1271, 1404, 163)
    Draw-RoundedRectangle -Graphics $graphics -Brush $footerBrush -Rect $footerRect -Radius 30 -Pen $orangePen
    $graphics.DrawString("RTX 视频超分  1.5–4 倍", $footerTitleFont, $accentBrush, 105, 1302)
    $graphics.DrawString("输出尺寸实时显示", $footerTextFont, $whiteBrush, 106, 1351)
    $graphics.DrawString("无需改节点，点选档位即可", $footerTitleFont, $whiteBrush, 831, 1302)
    $graphics.DrawString("标准 · 均衡 · 极速 · 自定义参数", $footerTextFont, $mutedBrush, 832, 1351)

    $canvas.Save($targetPath, [System.Drawing.Imaging.ImageFormat]::Png)
}
finally {
    foreach ($resource in $disposables) { if ($null -ne $resource) { $resource.Dispose() } }
    $turboSheet.Dispose()
    $balancedSheet.Dispose()
    $iconImage.Dispose()
    $graphics.Dispose()
    $canvas.Dispose()
}

Write-Output $targetPath

