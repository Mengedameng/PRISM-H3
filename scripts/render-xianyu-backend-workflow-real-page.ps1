param(
    [string]$OutputPath = "output/marketing/xianyu/miniMax-h3-backend-workflow-real-page-v2.png"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$iconPath = Join-Path $projectRoot "brand/prism-h3/ai/final/PRISM-H3-icon-256.png"
$workflowPath = Join-Path $projectRoot "output/marketing/xianyu/comfyui-h3-real-workflow-v1.png"
$videoSheetPath = Join-Path $projectRoot "output/qa/H3_F1_CHASE_TURBO4STEP_contactsheet.jpg"
$targetPath = Join-Path $projectRoot $OutputPath

foreach ($requiredPath in @($iconPath, $workflowPath, $videoSheetPath)) {
    if (-not (Test-Path -LiteralPath $requiredPath)) { throw "Missing asset: $requiredPath" }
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

function Draw-StepChip {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.RectangleF]$Rect,
        [string]$Number,
        [string]$Title,
        [string]$Subtitle,
        [System.Drawing.Font]$NumberFont,
        [System.Drawing.Font]$TitleFont,
        [System.Drawing.Font]$SubtitleFont,
        [System.Drawing.Brush]$CardBrush,
        [System.Drawing.Brush]$AccentBrush,
        [System.Drawing.Brush]$WhiteBrush,
        [System.Drawing.Brush]$MutedBrush,
        [System.Drawing.Pen]$BorderPen
    )

    Draw-RoundedRectangle -Graphics $Graphics -Brush $CardBrush -Rect $Rect -Radius 18 -Pen $BorderPen
    $circle = [System.Drawing.RectangleF]::new($Rect.X + 16, $Rect.Y + 19, 52, 52)
    $Graphics.FillEllipse($AccentBrush, $circle)
    Draw-CenteredText -Graphics $Graphics -Text $Number -Font $NumberFont -Brush $WhiteBrush -Rect $circle
    $Graphics.DrawString($Title, $TitleFont, $WhiteBrush, $Rect.X + 82, $Rect.Y + 15)
    $Graphics.DrawString($Subtitle, $SubtitleFont, $MutedBrush, $Rect.X + 82, $Rect.Y + 51)
}

$canvas = [System.Drawing.Bitmap]::new(1536, 1536, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($canvas)
$iconImage = [System.Drawing.Image]::FromFile($iconPath)
$workflowImage = [System.Drawing.Image]::FromFile($workflowPath)
$videoSheet = [System.Drawing.Image]::FromFile($videoSheetPath)
$disposables = [System.Collections.Generic.List[System.IDisposable]]::new()

try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $background = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(0, 0, 1536, 1536),
        [System.Drawing.Color]::FromArgb(255, 5, 8, 13),
        [System.Drawing.Color]::FromArgb(255, 16, 20, 29),
        90
    )
    $disposables.Add($background)
    $graphics.FillRectangle($background, 0, 0, 1536, 1536)

    $whiteBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 248, 246, 241))
    $mutedBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 166, 176, 191))
    $accentBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 106, 57))
    $panelBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(246, 11, 15, 22))
    $cardBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(245, 22, 28, 38))
    $labelBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(220, 7, 10, 15))
    $previewNodeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(252, 25, 29, 34))
    $previewHeaderBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 45, 94, 62))
    $successBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 88, 221, 142))
    foreach ($brush in @($whiteBrush, $mutedBrush, $accentBrush, $panelBrush, $cardBrush, $labelBrush, $previewNodeBrush, $previewHeaderBrush, $successBrush)) { $disposables.Add($brush) }

    $panelPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(150, 255, 106, 57), 2)
    $softPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(85, 123, 139, 160), 2)
    $framePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(175, 255, 106, 57), 2)
    $successPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(235, 88, 221, 142), 3)
    foreach ($pen in @($panelPen, $softPen, $framePen, $successPen)) { $disposables.Add($pen) }

    $brandFont = [System.Drawing.Font]::new("Segoe UI", 27, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $titleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 63, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $subtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 31, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $panelTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 30, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $panelSubtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 21, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $chipNumberFont = [System.Drawing.Font]::new("Segoe UI", 21, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $chipTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 22, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $chipSubtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 16, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $frameLabelFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 19, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $badgeFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 26, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $previewTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 17, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $previewMetaFont = [System.Drawing.Font]::new("Segoe UI", 14, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $previewDurationFont = [System.Drawing.Font]::new("Segoe UI", 15, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    foreach ($font in @($brandFont, $titleFont, $subtitleFont, $panelTitleFont, $panelSubtitleFont, $chipNumberFont, $chipTitleFont, $chipSubtitleFont, $frameLabelFont, $badgeFont, $previewTitleFont, $previewMetaFont, $previewDurationFont)) { $disposables.Add($font) }

    $graphics.DrawImage($iconImage, [System.Drawing.Rectangle]::new(70, 51, 62, 62))
    $graphics.DrawString("PRISM H3", $brandFont, $whiteBrush, 150, 67)
    $graphics.DrawString("复杂后台，已经替你连接好", $titleFont, $whiteBrush, 68, 140)
    $graphics.DrawString("真实 ComfyUI 工作流  ·  前端只需简单操作", $subtitleFont, $mutedBrush, 72, 235)

    $workflowPanel = [System.Drawing.RectangleF]::new(66, 323, 921, 1137)
    $resultPanel = [System.Drawing.RectangleF]::new(1013, 323, 457, 1137)
    Draw-RoundedRectangle -Graphics $graphics -Brush $panelBrush -Rect $workflowPanel -Radius 30 -Pen $panelPen
    Draw-RoundedRectangle -Graphics $graphics -Brush $panelBrush -Rect $resultPanel -Radius 30 -Pen $panelPen

    $graphics.DrawString("真实 H3 节点后台", $panelTitleFont, $whiteBrush, 96, 356)
    $graphics.DrawString("实际运行界面截图 · 18 个节点", $panelSubtitleFont, $mutedBrush, 96, 399)
    $graphics.DrawString("真实生成视频", $panelTitleFont, $whiteBrush, 1043, 356)
    $graphics.DrawString("实际 MP4 成片连续画面", $panelSubtitleFont, $mutedBrush, 1043, 399)

    $workflowRect = [System.Drawing.RectangleF]::new(88, 445, 877, 493)
    $workflowSource = [System.Drawing.RectangleF]::new(0, 0, $workflowImage.Width, $workflowImage.Height)
    Draw-RoundedImage -Graphics $graphics -Image $workflowImage -Destination $workflowRect -Source $workflowSource -Radius 20
    $workflowPathBorder = New-RoundedPath -Rect $workflowRect -Radius 20
    try { $graphics.DrawPath($framePen, $workflowPathBorder) } finally { $workflowPathBorder.Dispose() }

    $realBadge = [System.Drawing.RectangleF]::new(113, 466, 190, 44)
    Draw-RoundedRectangle -Graphics $graphics -Brush $labelBrush -Rect $realBadge -Radius 22 -Pen $panelPen
    Draw-CenteredText -Graphics $graphics -Text "真实界面截图" -Font $frameLabelFont -Brush $whiteBrush -Rect $realBadge

    # 在真实工作流截图的输出区域叠加实际成片预览，让输出结果在节点后台中直接可见。
    $previewRect = [System.Drawing.RectangleF]::new(545, 624, 365, 226)
    Draw-RoundedRectangle -Graphics $graphics -Brush $previewNodeBrush -Rect $previewRect -Radius 14 -Pen $successPen
    $previewHeader = [System.Drawing.RectangleF]::new(547, 626, 361, 43)
    Draw-RoundedRectangle -Graphics $graphics -Brush $previewHeaderBrush -Rect $previewHeader -Radius 12
    $graphics.DrawString("视频预览  ·  已生成", $previewTitleFont, $whiteBrush, 565, 638)
    $graphics.FillEllipse($successBrush, 873, 642, 10, 10)

    $previewImageRect = [System.Drawing.RectangleF]::new(558, 679, 339, 125)
    $previewSource = [System.Drawing.RectangleF]::new(($videoSheet.Width / 4) * 2, 0, ($videoSheet.Width / 4), ($videoSheet.Height / 2))
    Draw-RoundedImage -Graphics $graphics -Image $videoSheet -Destination $previewImageRect -Source $previewSource -Radius 8

    $playCircle = [System.Drawing.RectangleF]::new(699, 710, 57, 57)
    $playCircleBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(205, 8, 12, 17))
    $disposables.Add($playCircleBrush)
    $graphics.FillEllipse($playCircleBrush, $playCircle)
    $playPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
    try {
        $playPath.AddPolygon(@(
            [System.Drawing.PointF]::new(722, 724),
            [System.Drawing.PointF]::new(722, 754),
            [System.Drawing.PointF]::new(745, 739)
        ))
        $graphics.FillPath($whiteBrush, $playPath)
    }
    finally {
        $playPath.Dispose()
    }

    $graphics.DrawString("H3_F1_CHASE_TURBO4STEP.mp4", $previewMetaFont, $whiteBrush, 558, 812)
    $graphics.DrawString("3.75s  ·  1920×1088  ·  24 FPS", $previewDurationFont, $successBrush, 558, 831)

    $chipWidth = 409
    $chipHeight = 100
    $chip1 = [System.Drawing.RectangleF]::new(90, 978, $chipWidth, $chipHeight)
    $chip2 = [System.Drawing.RectangleF]::new(525, 978, $chipWidth, $chipHeight)
    $chip3 = [System.Drawing.RectangleF]::new(90, 1104, $chipWidth, $chipHeight)
    $chip4 = [System.Drawing.RectangleF]::new(525, 1104, $chipWidth, $chipHeight)
    Draw-StepChip -Graphics $graphics -Rect $chip1 -Number "1" -Title "模型加载" -Subtitle "H3 模型与编码器" -NumberFont $chipNumberFont -TitleFont $chipTitleFont -SubtitleFont $chipSubtitleFont -CardBrush $cardBrush -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -BorderPen $softPen
    Draw-StepChip -Graphics $graphics -Rect $chip2 -Number "2" -Title "采样生成" -Subtitle "Turbo 加速采样" -NumberFont $chipNumberFont -TitleFont $chipTitleFont -SubtitleFont $chipSubtitleFont -CardBrush $cardBrush -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -BorderPen $softPen
    Draw-StepChip -Graphics $graphics -Rect $chip3 -Number "3" -Title "画面解码" -Subtitle "视频帧自动处理" -NumberFont $chipNumberFont -TitleFont $chipTitleFont -SubtitleFont $chipSubtitleFont -CardBrush $cardBrush -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -BorderPen $softPen
    Draw-StepChip -Graphics $graphics -Rect $chip4 -Number "4" -Title "合成输出" -Subtitle "生成 MP4 视频" -NumberFont $chipNumberFont -TitleFont $chipTitleFont -SubtitleFont $chipSubtitleFont -CardBrush $cardBrush -AccentBrush $accentBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush -BorderPen $softPen

    $simpleRect = [System.Drawing.RectangleF]::new(90, 1254, 844, 133)
    $simpleBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(36, 255, 106, 57))
    $disposables.Add($simpleBrush)
    Draw-RoundedRectangle -Graphics $graphics -Brush $simpleBrush -Rect $simpleRect -Radius 24 -Pen $panelPen
    $graphics.DrawString("节点再多，也不用自己配置", $panelTitleFont, $accentBrush, 123, 1278)
    $graphics.DrawString("复杂流程已经连接好，前端操作更直观", $panelSubtitleFont, $whiteBrush, 124, 1328)

    $cellWidth = $videoSheet.Width / 4
    $cellHeight = $videoSheet.Height / 2
    $frame1 = [System.Drawing.RectangleF]::new(1038, 454, 407, 229)
    $frame2 = [System.Drawing.RectangleF]::new(1038, 733, 407, 229)
    $frame3 = [System.Drawing.RectangleF]::new(1038, 1012, 407, 229)
    $frameSources = @(
        [System.Drawing.RectangleF]::new(0, 0, $cellWidth, $cellHeight),
        [System.Drawing.RectangleF]::new($cellWidth * 2, 0, $cellWidth, $cellHeight),
        [System.Drawing.RectangleF]::new($cellWidth * 3, $cellHeight, $cellWidth, $cellHeight)
    )
    $frameRects = @($frame1, $frame2, $frame3)
    $frameLabels = @("起始画面", "运动过程", "接近镜头")
    for ($i = 0; $i -lt $frameRects.Count; $i++) {
        Draw-RoundedImage -Graphics $graphics -Image $videoSheet -Destination $frameRects[$i] -Source $frameSources[$i] -Radius 20
        $frameBorderPath = New-RoundedPath -Rect $frameRects[$i] -Radius 20
        try { $graphics.DrawPath($framePen, $frameBorderPath) } finally { $frameBorderPath.Dispose() }
        $labelRect = [System.Drawing.RectangleF]::new($frameRects[$i].X + 15, $frameRects[$i].Y + 15, 126, 42)
        Draw-RoundedRectangle -Graphics $graphics -Brush $labelBrush -Rect $labelRect -Radius 21
        Draw-CenteredText -Graphics $graphics -Text $frameLabels[$i] -Font $frameLabelFont -Brush $whiteBrush -Rect $labelRect
    }

    $outputBadge = [System.Drawing.RectangleF]::new(1051, 1301, 381, 91)
    $outputBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(42, 255, 106, 57))
    $disposables.Add($outputBrush)
    Draw-RoundedRectangle -Graphics $graphics -Brush $outputBrush -Rect $outputBadge -Radius 45 -Pen $panelPen
    Draw-CenteredText -Graphics $graphics -Text "真实 MP4 成片已生成" -Font $badgeFont -Brush $accentBrush -Rect $outputBadge

    $canvas.Save($targetPath, [System.Drawing.Imaging.ImageFormat]::Png)
}
finally {
    foreach ($resource in $disposables) { if ($null -ne $resource) { $resource.Dispose() } }
    $videoSheet.Dispose()
    $workflowImage.Dispose()
    $iconImage.Dispose()
    $graphics.Dispose()
    $canvas.Dispose()
}

Write-Output $targetPath

