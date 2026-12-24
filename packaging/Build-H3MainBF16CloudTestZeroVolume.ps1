[CmdletBinding()]
param(
    [string]$BaseZeroRoot = "E:\ChatGPT\minimax\packaging\unified-v14-zero-stage\PRISM-H3_Unified-v14第0卷_2026-08-23_v24_Herrgotts全档位修复候选",
    [string]$CatalogEntriesPath = "D:\PRISM-H3-BF16-CloudTest-20260831\component-build\BF16_MAIN_MODEL_CATALOG_ENTRIES.json",
    [string]$BuildRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\zero-volume-v02",
    [string]$OutputZip = "D:\PRISM-H3-BF16-CloudTest-20260831\PRISM-H3_BF16主模型云测安装器_2026-09-01_v02_交付候选.zip",
    [string]$PackageId = "PRISM-H3-UNIFIED-BF16-CLOUDTEST-2026-09-01-v02",
    [string]$CatalogId = "PRISM-H3-UNIFIED-BF16-CLOUDTEST-2026-09-01-v02"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$base = [IO.Path]::GetFullPath($BaseZeroRoot).TrimEnd("\")
$build = [IO.Path]::GetFullPath($BuildRoot).TrimEnd("\")
foreach ($required in @($base, $CatalogEntriesPath)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required source is missing: $required" }
}
if (Test-Path -LiteralPath $build) { throw "Build root already exists; refusing to overwrite: $build" }
Copy-Item -LiteralPath $base -Destination $build -Recurse

$rulesPath = Join-Path $build "installer\preflight-rules.v1.json"
$rules = Get-Content -LiteralPath $rulesPath -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($bundleName in @("8gb_lite", "12gb_plus_full")) {
    $bundleRule = $rules.bundles.$bundleName
    $bundleRule.display_name = "RTX 5090 32GB 剪枝 BF16 云测版"
    $bundleRule.minimum_vram_gib = 30
    $bundleRule.minimum_ram_gib = 62
    if ($null -ne $bundleRule.PSObject.Properties["experimental_minimum_ram_gib"]) {
        $bundleRule.PSObject.Properties.Remove("experimental_minimum_ram_gib")
    }
    $bundleRule.minimum_pagefile_gib = 64
    $bundleRule.recommended_pagefile_gib = 96
    $bundleRule.minimum_free_gib = 150
    $bundleRule.minimum_inplace_free_gib = 95
}
$rules.messages.vram_fail = "显存不足：检测值 {actual} GiB，本 BF16 云测版最低要求 {required} GiB。"
$rules.messages.ram_fail = "系统内存不足：检测值 {actual} GiB，本 BF16 云测版最低要求 {required} GiB。"
$rules.messages.pagefile_fail = "虚拟内存仅 {actual} GiB，本 BF16 云测版最低要求 {required} GiB。请启用 Windows 自动管理分页文件，或在空间充足的 SSD 上设置足够容量，重启后重新检查。"
[IO.File]::WriteAllText($rulesPath, ($rules | ConvertTo-Json -Depth 10) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

$catalogPath = Join-Path $build "COMPONENT_CATALOG.json"
$catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding UTF8 | ConvertFrom-Json
$bf16Entries = @(Get-Content -LiteralPath $CatalogEntriesPath -Raw -Encoding UTF8 | ConvertFrom-Json)
foreach ($entry in $bf16Entries) {
    $index = -1
    for ($i = 0; $i -lt $catalog.components.Count; $i++) {
        if ([string]$catalog.components[$i].id -eq [string]$entry.id) { $index = $i; break }
    }
    if ($index -lt 0) { throw "Base catalog component is missing: $($entry.id)" }
    $catalog.components[$index] = $entry
}
$catalog.catalog_id = $CatalogId
[IO.File]::WriteAllText($catalogPath, ($catalog | ConvertTo-Json -Depth 12) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

$readme = @"
PRISM H3 剪枝 BF16 主模型云测版

用途：在 RTX 5090 32GB 云电脑上对比 FL2VA、Ref2VA 剪枝 BF16 主模型的台词稳定性、主体漂移和画面一致性。
主模型：
- minimax_h3_fl2va_pruned_bf16.safetensors
- minimax_h3_ref2va_pruned_bf16.safetensors

安装：
1. 将本安装器完整解压，并让“长期复用组件”文件夹保持在安装器同级目录或上两级目录内。
2. “长期复用组件”中使用本版的 01、08 BF16 组件，其余组件沿用当前 Unified 组件。
3. 运行“一键安装或更新 PRISM H3 Unified.cmd”。可安装到新的空目录，也可更新现有 Unified 安装；更新时原主模型会进入 .prism-h3-update-backup 备份目录。
4. 首次验收建议使用 720P、5秒、20步，并关闭 SageAttention、Spectrum、Turbo、缓存和二采，先建立纯 BF16 基线。

硬件建议：RTX 5090 32GB 显存，系统内存 64GB 起步，推荐 96GB 或以上，并预留充足虚拟内存与模型卸载空间。单个 BF16 主模型约 37.46 GiB，无法连同推理工作区完整常驻 32GB 显存；后端已有的 DynamicVRAM/智能卸载应保持启用。

基线通过后再逐项开启 SageAttention、缓存或 Spectrum，并保持同一提示词、种子和分辨率做对照；Turbo 只作为速度方案单独比较。

许可：模型受 MiniMax H3 Community License Agreement 约束。该社区许可证定义的 Applicable Territory 不包括美国、欧盟、英国和韩国；云电脑所在地区与实际使用方式必须符合许可证。完整许可证和 NOTICE 已随两个模型组件提供。

本包仅完成结构、尺寸、SHA-256、安装路由和反向解包验证；真实 5090 生成速度与质量以云电脑实测为准。
"@
[IO.File]::WriteAllText((Join-Path $build "BF16云测说明.txt"), $readme, (New-Object Text.UTF8Encoding($false)))

$folderGuide = @"
PRISM H3 剪枝 BF16 主模型云测版组件目录

01_FL2VA剪枝BF16主模型
02_TextEncoder文本编码器
03_VideoVAE视频编码
04_AudioVAE音频编码
05_Windows运行环境
06_H3加速组件
07_RTX视频超分
08_Ref2VA剪枝BF16主模型
09_H3当前功能更新
10_Herrgotts长视频组件
11_ComfyKitchen量化依赖
12_H3二采BF16个人自用组件

01 与 08 使用本云测版分卷；02 至 07、09 至 12 沿用当前 Unified 原始组件文件。每个编号文件夹内保留组件原始文件名，分卷必须完整且位于同一文件夹。
"@
[IO.File]::WriteAllText((Join-Path $build "组件编号文件夹说明.txt"), $folderGuide, (New-Object Text.UTF8Encoding($false)))

$manifestScript = Join-Path $build "New-UnifiedZeroManifest.ps1"
& $manifestScript -Root $build -PackageId $PackageId -CatalogId $CatalogId -FrontendVersion ([string]$catalog.frontend_version) | Out-Null
$manifestPath = Join-Path $build "ZERO_VOLUME_MANIFEST.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$manifest.status = "cloud_test_candidate"
$manifest.supports = @($manifest.supports | Where-Object { [string]$_ -notmatch '^8gb_lite' }) + @("rtx_5090_32gb_bf16_cloud_test", "fl2va_pruned_bf16_main_model", "ref2va_pruned_bf16_main_model", "reversible_main_model_supersession")
if ($null -ne $manifest.PSObject.Properties["physical_8gb_16gb_ram_stability"]) {
    $manifest.PSObject.Properties.Remove("physical_8gb_16gb_ram_stability")
}
$manifest | Add-Member -NotePropertyName target_hardware -NotePropertyValue "RTX 5090 32GB cloud test" -Force
$manifest | Add-Member -NotePropertyName physical_rtx_5090_validation -NotePropertyValue "pending_target_cloud_machine_test" -Force
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 10) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

$zipPath = [IO.Path]::GetFullPath($OutputZip)
if (Test-Path -LiteralPath $zipPath) { throw "Output ZIP already exists; refusing to overwrite: $zipPath" }
[IO.Directory]::CreateDirectory((Split-Path -Parent $zipPath)) | Out-Null
$sevenZip = Join-Path $build "tools\7za.exe"
& $sevenZip a -tzip $zipPath (Join-Path $build "*") -mx=5 -mmt=on | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Zero-volume ZIP build failed: $LASTEXITCODE" }
Write-Output $zipPath
