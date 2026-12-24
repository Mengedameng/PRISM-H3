param(
    [string]$OutputPath = "output/marketing/xianyu/miniMax-h3-console-detail-page-v4.png"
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

function Draw-StepCard {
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
        [System.Drawing.Brush]$TitleBrush,
        [System.Drawing.Brush]$DescriptionBrush
    )

    Draw-RoundedRectangle -Graphics $Graphics -Brush $CardBrush -Rect $Rect -Radius 26 -Pen $CardPen
    $numberRect = [System.Drawing.RectangleF]::new($Rect.X + 28, $Rect.Y + 28, 68, 68)
    Draw-RoundedRectangle -Graphics $Graphics -Brush $AccentBrush -Rect $numberRect -Radius 34

    $numberFormat = [System.Drawing.StringFormat]::new()
    try {
        $numberFormat.Alignment = [System.Drawing.StringAlignment]::Center
        $numberFormat.LineAlignment = [System.Drawing.StringAlignment]::Center
        $Graphics.DrawString($Number, $NumberFont, [System.Drawing.Brushes]::Black, $numberRect, $numberFormat)
    }
    finally {
        $numberFormat.Dispose()
    }

    $Graphics.DrawString($Title, $TitleFont, $TitleBrush, $Rect.X + 118, $Rect.Y + 34)
    $descriptionRect = [System.Drawing.RectangleF]::new($Rect.X + 30, $Rect.Y + 124, $Rect.Width - 60, 78)
    $Graphics.DrawString($Description, $DescriptionFont, $DescriptionBrush, $descriptionRect)
}

$canvas = [System.Drawing.Bitmap]::new(1536, 1536, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($canvas)
$uiImage = [System.Drawing.Image]::FromFile($uiPath)
$iconImage = [System.Drawing.Image]::FromFile($iconPath)

$brandFont = $null
$titleFont = $null
$subtitleFont = $null
$pillFont = $null
$stepNumberFont = $null
$stepTitleFont = $null
$stepDescriptionFont = $null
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
$statusFont = $null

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
    $glowPath.AddEllipse(-260, 350, 1000, 1000)
    $glowBrush = [System.Drawing.Drawing2D.PathGradientBrush]::new($glowPath)
    $glowBrush.CenterColor = [System.Drawing.Color]::FromArgb(55, 255, 103, 59)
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
    $cardPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(90, 255, 177, 94), 2)
    $pillBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(35, 255, 103, 59))
    $pillPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(170, 255, 103, 59), 2)
    $shadowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(120, 0, 0, 0))
    $statusMaskBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(1331, 618, 94, 28),
        [System.Drawing.Color]::FromArgb(255, 21, 27, 36),
        [System.Drawing.Color]::FromArgb(255, 20, 25, 34),
        0
    )

    $graphics.DrawImage($iconImage, [System.Drawing.Rectangle]::new(72, 62, 64, 64))
    $brandFont = [System.Drawing.Font]::new("Segoe UI", 28, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("PRISM H3", $brandFont, $whiteBrush, 154, 78)

    $pillRect = [System.Drawing.RectangleF]::new(1167, 70, 295, 62)
    Draw-RoundedRectangle -Graphics $graphics -Brush $pillBrush -Rect $pillRect -Radius 31 -Pen $pillPen
    $pillFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 26, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $pillFormat = [System.Drawing.StringFormat]::new()
    try {
        $pillFormat.Alignment = [System.Drawing.StringAlignment]::Center
        $pillFormat.LineAlignment = [System.Drawing.StringAlignment]::Center
        $graphics.DrawString("中文可视化前端", $pillFont, $accentBrush, $pillRect, $pillFormat)
    }
    finally {
        $pillFormat.Dispose()
    }

    $titleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 76, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $subtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 48, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("不用研究复杂节点", $titleFont, $whiteBrush, 70, 164)
    $graphics.DrawString("像使用普通软件一样生成视频", $subtitleFont, $mutedBrush, 75, 276)

    $shadowRect = [System.Drawing.RectangleF]::new(82, 393, 1392, 672)
    Draw-RoundedRectangle -Graphics $graphics -Brush $shadowBrush -Rect $shadowRect -Radius 34
    $panelRect = [System.Drawing.RectangleF]::new(66, 377, 1392, 672)
    Draw-RoundedRectangle -Graphics $graphics -Brush $panelBrush -Rect $panelRect -Radius 34 -Pen $panelPen
    $uiDestination = [System.Drawing.RectangleF]::new(78, 389, 1368, 648)
    $uiSource = [System.Drawing.RectangleF]::new(110, 210, 1230, 574)
    Draw-RoundedImage -Graphics $graphics -Image $uiImage -Destination $uiDestination -Source $uiSource -Radius 24
    $graphics.FillRectangle($statusMaskBrush, [System.Drawing.RectangleF]::new(1331, 618, 94, 28))
    $statusRect = [System.Drawing.RectangleF]::new(1311, 608, 122, 42)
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

    $stepNumberFont = [System.Drawing.Font]::new("Segoe UI", 27, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $stepTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 36, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $stepDescriptionFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 27, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

    Draw-StepCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(66, 1105, 440, 250)) -Number "01" -Title "选择模式" -Description "文生、首帧、首尾帧、参考图" -NumberFont $stepNumberFont -TitleFont $stepTitleFont -DescriptionFont $stepDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -TitleBrush $whiteBrush -DescriptionBrush $mutedBrush
    Draw-StepCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(548, 1105, 440, 250)) -Number "02" -Title "输入创意" -Description "填写提示词，或上传参考图片" -NumberFont $stepNumberFont -TitleFont $stepTitleFont -DescriptionFont $stepDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -TitleBrush $whiteBrush -DescriptionBrush $mutedBrush
    Draw-StepCard -Graphics $graphics -Rect ([System.Drawing.RectangleF]::new(1030, 1105, 440, 250)) -Number "03" -Title "开始生成" -Description "点击按钮，等待视频生成完成" -NumberFont $stepNumberFont -TitleFont $stepTitleFont -DescriptionFont $stepDescriptionFont -CardBrush $cardBrush -CardPen $cardPen -AccentBrush $accentBrush -TitleBrush $whiteBrush -DescriptionBrush $mutedBrush

    $footerFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 30, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    try {
        $footerRect = [System.Drawing.RectangleF]::new(0, 1409, 1536, 60)
        $footerFormat = [System.Drawing.StringFormat]::new()
        try {
            $footerFormat.Alignment = [System.Drawing.StringAlignment]::Center
            $footerFormat.LineAlignment = [System.Drawing.StringAlignment]::Center
            $graphics.DrawString("一个界面，完成常用 AI 视频生成操作", $footerFont, $accentBrush, $footerRect, $footerFormat)
        }
        finally {
            $footerFormat.Dispose()
        }
    }
    finally {
        $footerFont.Dispose()
    }

    $canvas.Save($targetPath, [System.Drawing.Imaging.ImageFormat]::Png)
}
finally {
    foreach ($resource in @(
        $brandFont, $titleFont, $subtitleFont, $pillFont, $stepNumberFont,
        $stepTitleFont, $stepDescriptionFont, $whiteBrush, $mutedBrush,
        $accentBrush, $panelBrush, $panelPen, $cardBrush, $cardPen,
        $pillBrush, $pillPen, $shadowBrush, $statusMaskBrush, $statusFont
    )) {
        if ($null -ne $resource) { $resource.Dispose() }
    }
    $iconImage.Dispose()
    $uiImage.Dispose()
    $graphics.Dispose()
    $canvas.Dispose()
}

Write-Output $targetPath
