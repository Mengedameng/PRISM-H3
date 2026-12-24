param(
    [string]$OutputPath = "output/marketing/xianyu/miniMax-h3-backend-workflow-page-v2.png"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$iconPath = Join-Path $projectRoot "brand/prism-h3/ai/final/PRISM-H3-icon-256.png"
$videoSheetPath = Join-Path $projectRoot "output/qa/H3_F1_CHASE_TURBO4STEP_contactsheet.jpg"
$targetPath = Join-Path $projectRoot $OutputPath

if (-not (Test-Path -LiteralPath $iconPath)) { throw "Missing icon: $iconPath" }
if (-not (Test-Path -LiteralPath $videoSheetPath)) { throw "Missing video contact sheet: $videoSheetPath" }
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

function Draw-Node {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.RectangleF]$Rect,
        [string]$Title,
        [string]$Subtitle,
        [System.Drawing.Color]$AccentColor,
        [System.Drawing.Font]$TitleFont,
        [System.Drawing.Font]$SubtitleFont,
        [System.Drawing.Brush]$NodeBrush,
        [System.Drawing.Brush]$WhiteBrush,
        [System.Drawing.Brush]$MutedBrush
    )

    $nodePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(180, $AccentColor), 2)
    $accentBrush = [System.Drawing.SolidBrush]::new($AccentColor)
    try {
        Draw-RoundedRectangle -Graphics $Graphics -Brush $NodeBrush -Rect $Rect -Radius 16 -Pen $nodePen
        $Graphics.FillRectangle($accentBrush, [System.Drawing.RectangleF]::new($Rect.X, $Rect.Y + 15, 5, $Rect.Height - 30))
        $Graphics.DrawString($Title, $TitleFont, $WhiteBrush, $Rect.X + 18, $Rect.Y + 15)
        $Graphics.DrawString($Subtitle, $SubtitleFont, $MutedBrush, $Rect.X + 18, $Rect.Y + 51)
        $Graphics.FillEllipse($accentBrush, $Rect.Right - 10, $Rect.Y + ($Rect.Height / 2) - 5, 10, 10)
        $Graphics.FillEllipse($accentBrush, $Rect.X, $Rect.Y + ($Rect.Height / 2) - 5, 10, 10)
    }
    finally {
        $accentBrush.Dispose()
        $nodePen.Dispose()
    }
}

function Draw-Connection {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.RectangleF]$From,
        [System.Drawing.RectangleF]$To,
        [System.Drawing.Pen]$Pen
    )

    $x1 = $From.Right
    $y1 = $From.Y + ($From.Height / 2)
    $x2 = $To.X
    $y2 = $To.Y + ($To.Height / 2)
    $distance = [Math]::Max(42, [Math]::Abs($x2 - $x1) * 0.45)
    $Graphics.DrawBezier($Pen, $x1, $y1, $x1 + $distance, $y1, $x2 - $distance, $y2, $x2, $y2)
}

function Draw-FrameLabel {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.RectangleF]$FrameRect,
        [string]$Text,
        [System.Drawing.Font]$Font,
        [System.Drawing.Brush]$LabelBrush,
        [System.Drawing.Brush]$WhiteBrush
    )

    $labelRect = [System.Drawing.RectangleF]::new($FrameRect.X + 14, $FrameRect.Y + 14, 128, 42)
    Draw-RoundedRectangle -Graphics $Graphics -Brush $LabelBrush -Rect $labelRect -Radius 21
    $format = [System.Drawing.StringFormat]::new()
    try {
        $format.Alignment = [System.Drawing.StringAlignment]::Center
        $format.LineAlignment = [System.Drawing.StringAlignment]::Center
        $Graphics.DrawString($Text, $Font, $WhiteBrush, $labelRect, $format)
    }
    finally {
        $format.Dispose()
    }
}

$canvas = [System.Drawing.Bitmap]::new(1536, 1536, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($canvas)
$iconImage = [System.Drawing.Image]::FromFile($iconPath)
$videoSheet = [System.Drawing.Image]::FromFile($videoSheetPath)

$brandFont = $null
$titleFont = $null
$subtitleFont = $null
$panelTitleFont = $null
$panelSubtitleFont = $null
$nodeTitleFont = $null
$nodeSubtitleFont = $null
$frameLabelFont = $null
$outputBadgeFont = $null
$whiteBrush = $null
$mutedBrush = $null
$accentBrush = $null
$panelBrush = $null
$panelPen = $null
$nodeBrush = $null
$labelBrush = $null
$lineBlue = $null
$lineOrange = $null
$linePurple = $null
$lineGreen = $null

try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $backgroundRect = [System.Drawing.Rectangle]::new(0, 0, 1536, 1536)
    $backgroundBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $backgroundRect,
        [System.Drawing.Color]::FromArgb(255, 7, 10, 15),
        [System.Drawing.Color]::FromArgb(255, 15, 19, 28),
        90
    )
    $graphics.FillRectangle($backgroundBrush, $backgroundRect)
    $backgroundBrush.Dispose()

    $whiteBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 247, 243, 236))
    $mutedBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 158, 169, 185))
    $accentBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 111, 61))
    $panelBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(245, 12, 16, 23))
    $panelPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(130, 255, 103, 59), 2)
    $nodeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(245, 23, 29, 39))
    $labelBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(205, 8, 11, 17))
    $lineBlue = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(170, 80, 180, 255), 3)
    $lineOrange = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(190, 255, 113, 61), 3)
    $linePurple = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(170, 186, 111, 255), 3)
    $lineGreen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(170, 83, 215, 154), 3)

    $graphics.DrawImage($iconImage, [System.Drawing.Rectangle]::new(70, 53, 62, 62))
    $brandFont = [System.Drawing.Font]::new("Segoe UI", 27, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("PRISM H3", $brandFont, $whiteBrush, 150, 68)

    $titleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 65, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $subtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 34, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("复杂的后台流程，已经为你连接好", $titleFont, $whiteBrush, 69, 138)
    $graphics.DrawString("模型加载、采样、解码、超分与视频合成，一套流程自动完成", $subtitleFont, $mutedBrush, 73, 235)

    $graphPanel = [System.Drawing.RectangleF]::new(66, 322, 900, 1122)
    $resultPanel = [System.Drawing.RectangleF]::new(998, 322, 472, 1122)
    Draw-RoundedRectangle -Graphics $graphics -Brush $panelBrush -Rect $graphPanel -Radius 30 -Pen $panelPen
    Draw-RoundedRectangle -Graphics $graphics -Brush $panelBrush -Rect $resultPanel -Radius 30 -Pen $panelPen

    $gridPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(28, 122, 138, 158), 1)
    try {
        for ($x = 96; $x -lt 950; $x += 42) { $graphics.DrawLine($gridPen, $x, 420, $x, 1417) }
        for ($y = 420; $y -lt 1418; $y += 42) { $graphics.DrawLine($gridPen, 87, $y, 945, $y) }
    }
    finally {
        $gridPen.Dispose()
    }

    $panelTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 32, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $panelSubtitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 23, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $graphics.DrawString("真实 H3 后台工作流", $panelTitleFont, $whiteBrush, 96, 354)
    $graphics.DrawString("按照当前产品工作流结构绘制", $panelSubtitleFont, $mutedBrush, 96, 397)
    $graphics.DrawString("视频生成结果", $panelTitleFont, $whiteBrush, 1030, 354)
    $graphics.DrawString("同一段视频的连续画面", $panelSubtitleFont, $mutedBrush, 1030, 397)

    $nodeTitleFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 20, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $nodeSubtitleFont = [System.Drawing.Font]::new("Segoe UI", 14, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

    $nodes = @{
        prompt = [System.Drawing.RectangleF]::new(94, 455, 180, 86)
        first = [System.Drawing.RectangleF]::new(94, 571, 180, 86)
        last = [System.Drawing.RectangleF]::new(94, 687, 180, 86)
        reference = [System.Drawing.RectangleF]::new(94, 803, 180, 86)
        seed = [System.Drawing.RectangleF]::new(94, 919, 180, 86)
        text = [System.Drawing.RectangleF]::new(305, 431, 185, 86)
        params = [System.Drawing.RectangleF]::new(305, 553, 185, 86)
        model = [System.Drawing.RectangleF]::new(305, 675, 185, 86)
        vae = [System.Drawing.RectangleF]::new(305, 797, 185, 86)
        audio = [System.Drawing.RectangleF]::new(305, 919, 185, 86)
        scheduler = [System.Drawing.RectangleF]::new(305, 1041, 185, 86)
        turbo = [System.Drawing.RectangleF]::new(520, 437, 185, 86)
        sage = [System.Drawing.RectangleF]::new(520, 549, 185, 86)
        spectrum = [System.Drawing.RectangleF]::new(520, 661, 185, 86)
        guider = [System.Drawing.RectangleF]::new(520, 773, 185, 86)
        sampler = [System.Drawing.RectangleF]::new(520, 885, 185, 86)
        decode = [System.Drawing.RectangleF]::new(520, 997, 185, 86)
        crop = [System.Drawing.RectangleF]::new(742, 885, 185, 86)
        upscale = [System.Drawing.RectangleF]::new(742, 997, 185, 86)
        compose = [System.Drawing.RectangleF]::new(742, 1109, 185, 86)
        save = [System.Drawing.RectangleF]::new(742, 1221, 185, 86)
    }

    Draw-Connection -Graphics $graphics -From $nodes.prompt -To $nodes.params -Pen $lineBlue
    Draw-Connection -Graphics $graphics -From $nodes.first -To $nodes.params -Pen $lineGreen
    Draw-Connection -Graphics $graphics -From $nodes.last -To $nodes.params -Pen $lineGreen
    Draw-Connection -Graphics $graphics -From $nodes.reference -To $nodes.params -Pen $lineGreen
    Draw-Connection -Graphics $graphics -From $nodes.text -To $nodes.params -Pen $lineBlue
    Draw-Connection -Graphics $graphics -From $nodes.model -To $nodes.turbo -Pen $lineOrange
    Draw-Connection -Graphics $graphics -From $nodes.turbo -To $nodes.sage -Pen $lineOrange
    Draw-Connection -Graphics $graphics -From $nodes.sage -To $nodes.spectrum -Pen $linePurple
    Draw-Connection -Graphics $graphics -From $nodes.spectrum -To $nodes.guider -Pen $linePurple
    Draw-Connection -Graphics $graphics -From $nodes.params -To $nodes.guider -Pen $lineBlue
    Draw-Connection -Graphics $graphics -From $nodes.guider -To $nodes.sampler -Pen $linePurple
    Draw-Connection -Graphics $graphics -From $nodes.scheduler -To $nodes.sampler -Pen $lineBlue
    Draw-Connection -Graphics $graphics -From $nodes.seed -To $nodes.sampler -Pen $lineBlue
    Draw-Connection -Graphics $graphics -From $nodes.sampler -To $nodes.decode -Pen $lineOrange
    Draw-Connection -Graphics $graphics -From $nodes.vae -To $nodes.decode -Pen $lineGreen
    Draw-Connection -Graphics $graphics -From $nodes.decode -To $nodes.crop -Pen $lineOrange
    Draw-Connection -Graphics $graphics -From $nodes.crop -To $nodes.upscale -Pen $lineOrange
    Draw-Connection -Graphics $graphics -From $nodes.upscale -To $nodes.compose -Pen $lineOrange
    Draw-Connection -Graphics $graphics -From $nodes.audio -To $nodes.compose -Pen $lineGreen
    Draw-Connection -Graphics $graphics -From $nodes.compose -To $nodes.save -Pen $lineOrange

    Draw-Node -Graphics $graphics -Rect $nodes.prompt -Title "视频提示词" -Subtitle "Prompt input" -AccentColor ([System.Drawing.Color]::FromArgb(255, 80, 180, 255)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.first -Title "首帧输入" -Subtitle "LoadImage" -AccentColor ([System.Drawing.Color]::FromArgb(255, 83, 215, 154)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.last -Title "尾帧输入" -Subtitle "LoadImage" -AccentColor ([System.Drawing.Color]::FromArgb(255, 83, 215, 154)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.reference -Title "参考图 1–9" -Subtitle "Multi reference" -AccentColor ([System.Drawing.Color]::FromArgb(255, 83, 215, 154)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.seed -Title "随机种子" -Subtitle "RandomNoise" -AccentColor ([System.Drawing.Color]::FromArgb(255, 80, 180, 255)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.text -Title "H3文本编码器" -Subtitle "CLIPLoader" -AccentColor ([System.Drawing.Color]::FromArgb(255, 80, 180, 255)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.params -Title "H3生成参数" -Subtitle "ImageToVideo" -AccentColor ([System.Drawing.Color]::FromArgb(255, 80, 180, 255)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.model -Title "MiniMax H3模型" -Subtitle "UNETLoader" -AccentColor ([System.Drawing.Color]::FromArgb(255, 255, 113, 61)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.vae -Title "视频 VAE" -Subtitle "VAELoader" -AccentColor ([System.Drawing.Color]::FromArgb(255, 83, 215, 154)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.audio -Title "音频 VAE" -Subtitle "VAELoader" -AccentColor ([System.Drawing.Color]::FromArgb(255, 83, 215, 154)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.scheduler -Title "采样步数" -Subtitle "BasicScheduler" -AccentColor ([System.Drawing.Color]::FromArgb(255, 80, 180, 255)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.turbo -Title "Turbo LoRA" -Subtitle "4-step acceleration" -AccentColor ([System.Drawing.Color]::FromArgb(255, 255, 113, 61)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.sage -Title "SageAttention" -Subtitle "Memory efficient" -AccentColor ([System.Drawing.Color]::FromArgb(255, 255, 113, 61)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.spectrum -Title "Spectrum 策略" -Subtitle "Sampling strategy" -AccentColor ([System.Drawing.Color]::FromArgb(255, 186, 111, 255)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.guider -Title "基础引导器" -Subtitle "BasicGuider" -AccentColor ([System.Drawing.Color]::FromArgb(255, 186, 111, 255)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.sampler -Title "高级采样器" -Subtitle "SamplerCustom" -AccentColor ([System.Drawing.Color]::FromArgb(255, 186, 111, 255)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.decode -Title "VAE 解码" -Subtitle "Frames decode" -AccentColor ([System.Drawing.Color]::FromArgb(255, 255, 113, 61)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.crop -Title "交付尺寸裁切" -Subtitle "ImageCrop" -AccentColor ([System.Drawing.Color]::FromArgb(255, 255, 113, 61)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.upscale -Title "RTX 视频超分" -Subtitle "1.5–4x upscale" -AccentColor ([System.Drawing.Color]::FromArgb(255, 255, 113, 61)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.compose -Title "24fps视频合成" -Subtitle "CreateVideo" -AccentColor ([System.Drawing.Color]::FromArgb(255, 255, 113, 61)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush
    Draw-Node -Graphics $graphics -Rect $nodes.save -Title "保存视频" -Subtitle "MP4 output" -AccentColor ([System.Drawing.Color]::FromArgb(255, 83, 215, 154)) -TitleFont $nodeTitleFont -SubtitleFont $nodeSubtitleFont -NodeBrush $nodeBrush -WhiteBrush $whiteBrush -MutedBrush $mutedBrush

    $arrowPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(230, 255, 103, 59), 5)
    try {
        $arrowPen.EndCap = [System.Drawing.Drawing2D.LineCap]::ArrowAnchor
        $graphics.DrawLine($arrowPen, 930, 1264, 1025, 1264)
    }
    finally {
        $arrowPen.Dispose()
    }

    $cellWidth = $videoSheet.Width / 4
    $cellHeight = $videoSheet.Height / 2
    $frame1 = [System.Drawing.RectangleF]::new(1029, 452, 410, 230)
    $frame2 = [System.Drawing.RectangleF]::new(1029, 733, 410, 230)
    $frame3 = [System.Drawing.RectangleF]::new(1029, 1014, 410, 230)
    Draw-RoundedImage -Graphics $graphics -Image $videoSheet -Destination $frame1 -Source ([System.Drawing.RectangleF]::new(0, 0, $cellWidth, $cellHeight)) -Radius 20
    Draw-RoundedImage -Graphics $graphics -Image $videoSheet -Destination $frame2 -Source ([System.Drawing.RectangleF]::new($cellWidth * 2, 0, $cellWidth, $cellHeight)) -Radius 20
    Draw-RoundedImage -Graphics $graphics -Image $videoSheet -Destination $frame3 -Source ([System.Drawing.RectangleF]::new($cellWidth * 3, $cellHeight, $cellWidth, $cellHeight)) -Radius 20

    $frameBorder = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(160, 255, 103, 59), 2)
    try {
        foreach ($frame in @($frame1, $frame2, $frame3)) {
            $framePath = New-RoundedPath -Rect $frame -Radius 20
            try { $graphics.DrawPath($frameBorder, $framePath) } finally { $framePath.Dispose() }
        }
    }
    finally {
        $frameBorder.Dispose()
    }

    $frameLabelFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 20, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    Draw-FrameLabel -Graphics $graphics -FrameRect $frame1 -Text "起始画面" -Font $frameLabelFont -LabelBrush $labelBrush -WhiteBrush $whiteBrush
    Draw-FrameLabel -Graphics $graphics -FrameRect $frame2 -Text "运动过程" -Font $frameLabelFont -LabelBrush $labelBrush -WhiteBrush $whiteBrush
    Draw-FrameLabel -Graphics $graphics -FrameRect $frame3 -Text "接近镜头" -Font $frameLabelFont -LabelBrush $labelBrush -WhiteBrush $whiteBrush

    $outputBadgeRect = [System.Drawing.RectangleF]::new(1062, 1310, 344, 82)
    $outputBadgeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(45, 255, 103, 59))
    try {
        Draw-RoundedRectangle -Graphics $graphics -Brush $outputBadgeBrush -Rect $outputBadgeRect -Radius 41 -Pen $panelPen
        $outputBadgeFont = [System.Drawing.Font]::new("Microsoft YaHei UI", 28, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
        $outputFormat = [System.Drawing.StringFormat]::new()
        try {
            $outputFormat.Alignment = [System.Drawing.StringAlignment]::Center
            $outputFormat.LineAlignment = [System.Drawing.StringAlignment]::Center
            $graphics.DrawString("24 FPS 视频成片输出", $outputBadgeFont, $accentBrush, $outputBadgeRect, $outputFormat)
        }
        finally {
            $outputFormat.Dispose()
        }
    }
    finally {
        $outputBadgeBrush.Dispose()
    }

    $canvas.Save($targetPath, [System.Drawing.Imaging.ImageFormat]::Png)
}
finally {
    foreach ($resource in @(
        $brandFont, $titleFont, $subtitleFont, $panelTitleFont, $panelSubtitleFont,
        $nodeTitleFont, $nodeSubtitleFont, $frameLabelFont, $outputBadgeFont,
        $whiteBrush, $mutedBrush, $accentBrush, $panelBrush, $panelPen,
        $nodeBrush, $labelBrush, $lineBlue, $lineOrange, $linePurple, $lineGreen
    )) {
        if ($null -ne $resource) { $resource.Dispose() }
    }
    $videoSheet.Dispose()
    $iconImage.Dispose()
    $graphics.Dispose()
    $canvas.Dispose()
}

Write-Output $targetPath
