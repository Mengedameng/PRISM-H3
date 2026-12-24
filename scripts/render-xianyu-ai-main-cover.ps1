param(
    [string]$BackgroundPath = "output/marketing/xianyu/miniMax-h3-ai-cover-background-v1.png",
    [string]$OutputPath = "output/marketing/xianyu/miniMax-h3-ai-main-cover-v3.png"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$sourcePath = Join-Path $projectRoot $BackgroundPath
$targetPath = Join-Path $projectRoot $OutputPath
$iconPath = Join-Path $projectRoot "brand/prism-h3/ai/final/PRISM-H3-icon-256.png"

if (-not (Test-Path -LiteralPath $sourcePath)) { throw "Missing background: $sourcePath" }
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

function Fill-RoundedRectangle {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.Brush]$Brush,
        [System.Drawing.RectangleF]$Rect,
        [float]$Radius,
        [System.Drawing.Pen]$Pen = $null
    )

    $path = New-RoundedPath -Rect $Rect -Radius $Radius
    try {
        $Graphics.FillPath($Brush, $path)
        if ($Pen) { $Graphics.DrawPath($Pen, $path) }
    }
    finally {
        $path.Dispose()
    }
}

$background = [System.Drawing.Image]::FromFile($sourcePath)
$icon = [System.Drawing.Image]::FromFile($iconPath)
$canvas = [System.Drawing.Bitmap]::new(1536, 1536, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($canvas)

$brandFont = $null
$titleFont = $null
$subtitleFont = $null
$buttonFont = $null
$tagFont = $null
$whiteBrush = $null
$mutedBrush = $null
$orangeBrush = $null
$darkBrush = $null
$buttonPen = $null
$shadowBrush = $null
$vramFont = $null
$vramBrush = $null
$vramFill = $null
$vramPen = $null

try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $graphics.DrawImage($background, [System.Drawing.Rectangle]::new(0, 0, 1536, 1536))

    $shadeRect = [System.Drawing.Rectangle]::new(0, 0, 850, 1536)
    $shadeBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $shadeRect,
        [System.Drawing.Color]::FromArgb(195, 3, 5, 8),
        [System.Drawing.Color]::FromArgb(0, 3, 5, 8),
        0
    )
    $graphics.FillRectangle($shadeBrush, $shadeRect)
    $shadeBrush.Dispose()

    $whiteBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 250, 247, 240))
    $mutedBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 184, 191, 203))
    $orangeBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(90, 680, 420, 128),
        [System.Drawing.Color]::FromArgb(255, 255, 92, 49),
        [System.Drawing.Color]::FromArgb(255, 255, 177, 94),
        0
    )
    $darkBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 17, 12, 10))
    $buttonPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(210, 255, 197, 130), 2)
    $shadowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(120, 0, 0, 0))
    $vramFill = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(190, 14, 17, 23))
    $vramPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(220, 255, 103, 59), 3)
    $vramBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 221, 199))

    $graphics.DrawImage($icon, [System.Drawing.Rectangle]::new(92, 90, 76, 76))
    $brandFont = [System.Drawing.Font]::new("Segoe UI", 31, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("PRISM H3", $brandFont, $whiteBrush, 190, 109)

    $tagFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 27, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("本地 AI 视频生成方案", $tagFont, $mutedBrush, 92, 206)

    $titleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 128, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("MiniMax H3", $titleFont, $whiteBrush, 82, 294)

    $subtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 108, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("本地部署", $subtitleFont, $whiteBrush, 86, 480)

    $shadowRect = [System.Drawing.RectangleF]::new(102, 696, 420, 128)
    Fill-RoundedRectangle -Graphics $graphics -Brush $shadowBrush -Rect $shadowRect -Radius 30

    $buttonRect = [System.Drawing.RectangleF]::new(90, 680, 420, 128)
    Fill-RoundedRectangle -Graphics $graphics -Brush $orangeBrush -Rect $buttonRect -Radius 30 -Pen $buttonPen

    $buttonFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 58, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $buttonFormat = [System.Drawing.StringFormat]::new()
    try {
        $buttonFormat.Alignment = [System.Drawing.StringAlignment]::Center
        $buttonFormat.LineAlignment = [System.Drawing.StringAlignment]::Center
        $graphics.DrawString("一键安装", $buttonFont, $darkBrush, $buttonRect, $buttonFormat)
    }
    finally {
        $buttonFormat.Dispose()
    }

    $vramFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 32, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $vramFormat = [System.Drawing.StringFormat]::new()
    try {
        $vramFormat.Alignment = [System.Drawing.StringAlignment]::Center
        $vramFormat.LineAlignment = [System.Drawing.StringAlignment]::Center

        $badges = @(
            @{ Text = "8G显存可用"; Width = 410 },
            @{ Text = "远程协助部署"; Width = 410 },
            @{ Text = "版本更新免费"; Width = 410 },
            @{ Text = "中文可视化前端"; Width = 410 }
        )

        for ($index = 0; $index -lt $badges.Count; $index++) {
            $badge = $badges[$index]
            $badgeRect = [System.Drawing.RectangleF]::new(90, 858 + ($index * 106), $badge.Width, 82)
            Fill-RoundedRectangle -Graphics $graphics -Brush $vramFill -Rect $badgeRect -Radius 41 -Pen $vramPen
            $graphics.DrawString($badge.Text, $vramFont, $vramBrush, $badgeRect, $vramFormat)
        }
    }
    finally {
        $vramFormat.Dispose()
    }

    $canvas.Save($targetPath, [System.Drawing.Imaging.ImageFormat]::Png)
}
finally {
    foreach ($resource in @(
        $brandFont, $titleFont, $subtitleFont, $buttonFont, $tagFont, $whiteBrush,
        $mutedBrush, $orangeBrush, $darkBrush, $buttonPen, $shadowBrush,
        $vramFont, $vramBrush, $vramFill, $vramPen
    )) {
        if ($null -ne $resource) { $resource.Dispose() }
    }
    $graphics.Dispose()
    $canvas.Dispose()
    $icon.Dispose()
    $background.Dispose()
}

Write-Output $targetPath


