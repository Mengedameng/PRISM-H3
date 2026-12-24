[CmdletBinding()]
param(
    [string]$ComponentBuildRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\component-build",
    [string]$ZeroVolumeZip = "D:\PRISM-H3-BF16-CloudTest-20260831\PRISM-H3_BF16主模型云测安装器_2026-09-01_v02_交付候选.zip",
    [string]$SecondPassComponentPath = "E:\ChatGPT\minimax\packaging\交付\822-v23-个人二采全档位必装-validated\云盘手动更新文件\长期复用组件\12_H3二采BF16个人自用组件\PRISM-H3_Unified-H3SecondPass-BF16_2026-08-22_personal-v01.7z",
    [string]$LicensePath = "D:\PRISM-H3-BF16-CloudTest-20260831\source-models\MiniMax-H3-LICENSE.txt",
    [string]$DeliveryRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\delivery\PRISM-H3_BF16主模型云测包_2026-09-01_v02_交付候选"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$componentRoot = [IO.Path]::GetFullPath($ComponentBuildRoot).TrimEnd("\")
$delivery = [IO.Path]::GetFullPath($DeliveryRoot).TrimEnd("\")
foreach ($required in @($componentRoot, $ZeroVolumeZip, $SecondPassComponentPath, $LicensePath, (Join-Path $componentRoot "BF16_MAIN_MODEL_CATALOG_ENTRIES.json"))) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required delivery source is missing: $required" }
}
$secondPassItem = Get-Item -LiteralPath $SecondPassComponentPath
if ([int64]$secondPassItem.Length -ne [int64]699672263) { throw "Component 12 size mismatch: $SecondPassComponentPath" }
$secondPassHash = (Get-FileHash -LiteralPath $SecondPassComponentPath -Algorithm SHA256).Hash
if ($secondPassHash -ne "DF103492A966A7D0258E0AC9B67C117A1579EB310C8E2E156477CC5775D07E54") { throw "Component 12 SHA-256 mismatch: $SecondPassComponentPath" }
if (Test-Path -LiteralPath $delivery) { throw "Delivery root already exists; refusing to overwrite: $delivery" }

[IO.Directory]::CreateDirectory($delivery) | Out-Null
$componentLibrary = Join-Path $delivery "长期复用组件"
$flFolder = Join-Path $componentLibrary "01_FL2VA剪枝BF16主模型"
$refFolder = Join-Path $componentLibrary "08_Ref2VA剪枝BF16主模型"
$secondPassFolder = Join-Path $componentLibrary "12_H3二采BF16个人自用组件"
[IO.Directory]::CreateDirectory($flFolder) | Out-Null
[IO.Directory]::CreateDirectory($refFolder) | Out-Null
[IO.Directory]::CreateDirectory($secondPassFolder) | Out-Null

Copy-Item -LiteralPath $ZeroVolumeZip -Destination (Join-Path $delivery (Split-Path -Leaf $ZeroVolumeZip))
Copy-Item -LiteralPath $LicensePath -Destination (Join-Path $delivery "MiniMax-H3-LICENSE.txt")

$catalogEntries = @(Get-Content -LiteralPath (Join-Path $componentRoot "BF16_MAIN_MODEL_CATALOG_ENTRIES.json") -Raw -Encoding UTF8 | ConvertFrom-Json)
foreach ($entry in $catalogEntries) {
    $targetFolder = switch ([string]$entry.id) {
        "model-fl2va-native" { $flFolder }
        "ref2va-native" { $refFolder }
        default { throw "Unexpected BF16 catalog entry: $($entry.id)" }
    }
    foreach ($part in @($entry.files)) {
        $source = Join-Path (Join-Path $componentRoot "components") ([string]$part.name)
        if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Component part is missing: $source" }
        $target = Join-Path $targetFolder ([string]$part.name)
        New-Item -ItemType HardLink -Path $target -Target $source | Out-Null
    }
}
Copy-Item -LiteralPath $SecondPassComponentPath -Destination (Join-Path $secondPassFolder (Split-Path -Leaf $SecondPassComponentPath))

$readme = @"
PRISM H3 剪枝 BF16 主模型云测包

这个目录提供：
1. BF16 云测版第 0 卷安装器；
2. 内置官方剪枝 BF16 主模型的 01 FL2VA 组件；
3. 内置官方剪枝 BF16 主模型的 08 Ref2VA 组件；
4. 当前安装器必需的 12 H3 二采 BF16 组件；
5. MiniMax H3 官方许可证、全文件 SHA-256 和交付清单。

使用方法：
1. 复制一份你现在的 PRISM H3 Unified“长期复用组件”目录作为云测副本。
2. 用本目录中的 01、08、12 文件夹放入云测副本；02 至 07、09 至 11 使用当前 Unified 组件。
3. 解压本目录中的 BF16 云测版第 0 卷 ZIP。
4. 运行解压目录里的“一键安装或更新 PRISM H3 Unified.cmd”。建议优先安装到云电脑的新空目录。
5. 如果更新现有 Unified，安装器会把被替换的 INT8 主模型备份到目标目录的 .prism-h3-update-backup。

首次云测基线：
- RTX 5090 32GB；系统内存至少 64GB，推荐 96GB 或以上；分页文件至少 64GB，推荐 96GB。
- 单个 BF16 主模型约 37.46 GiB，无法连同推理工作区完整常驻 32GB 显存；保留后端已有的 DynamicVRAM/智能卸载。
- 先测 720P、5 秒、20 步。
- 首轮关闭 SageAttention、Spectrum、Turbo、缓存和二采，分别记录 FL2VA 与 Ref2VA 的耗时、峰值显存/内存、台词错误、主体漂移和画面一致性。
- 基线通过后再逐项开启 SageAttention、缓存或 Spectrum，并保持同一提示词、种子和分辨率做对照；Turbo 作为速度方案单独比较。

模型来源：Comfy-Org/MiniMax-H3 官方仓库中的 pruned BF16 checkpoints。
许可提醒：MiniMax H3 Community License Agreement 定义的 Applicable Territory 不包括美国、欧盟、英国和韩国；请确认云电脑所在地区及实际使用方式符合许可证。

MiniMax H3 is licensed under the MiniMax H3 Community License Agreement, Copyright © 2026 MiniMax. All Rights Reserved.

使用当前 Unified 组件库的 02 至 07、09 至 11，与本目录的 01、08、12 组成安装器所需的完整组件目录。
"@
[IO.File]::WriteAllText((Join-Path $delivery "请先看-BF16云测安装说明.txt"), $readme, (New-Object Text.UTF8Encoding($false)))

$files = @(Get-ChildItem -LiteralPath $delivery -Recurse -File -Force | Sort-Object FullName | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($delivery.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
})
$manifest = [pscustomobject][ordered]@{
    schema_version = 1
    package_id = "PRISM-H3-BF16-MAIN-MODEL-CLOUDTEST-2026-09-01-v02"
    status = "cloud_test_candidate"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    complete_standalone_installer = $false
    requires_current_unified_components = @("02", "03", "04", "05", "06", "07", "09", "10", "11")
    included_components = @("01_fl2va_pruned_bf16", "08_ref2va_pruned_bf16", "12_h3_secondpass_bf16", "zero_volume")
    file_count = $files.Count
    total_bytes = [int64](($files | Measure-Object size_bytes -Sum).Sum)
    files = $files
}
$manifestPath = Join-Path $delivery "DELIVERY_MANIFEST.json"
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 10) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

$sumLines = @($files | ForEach-Object { "$($_.sha256)  $($_.relative_path)" })
[IO.File]::WriteAllLines((Join-Path $delivery "SHA256SUMS.txt"), $sumLines, (New-Object Text.UTF8Encoding($false)))
Write-Output $delivery
