[CmdletBinding()]
param(
    [string]$BackendSource = "E:\AI\ComfyUI-H3",
    [string]$BuildRoot = "E:\ChatGPT\minimax\packaging\personal-secondpass-v01",
    [string]$SevenZip = "E:\ChatGPT\minimax\packaging\unified-v14-zero-stage\PRISM-H3_Unified-v14第0卷_2026-08-22_v21_前端0.4.47与队列修复候选\tools\7za.exe"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$backend = [IO.Path]::GetFullPath($BackendSource).TrimEnd("\")
$build = [IO.Path]::GetFullPath($BuildRoot).TrimEnd("\")
$stage = Join-Path $build "staging\h3-secondpass-personal"
$components = Join-Path $build "components"
$archive = Join-Path $components "PRISM-H3_Unified-H3SecondPass-BF16_2026-08-22_personal-v01.7z"
$nodeSource = Join-Path $backend "ComfyUI\custom_nodes\Comfyui_Minimax_h3_latent_Upscaler"
$modelSource = Join-Path $backend "ComfyUI\models\latent_upscale_models\minimax_h3_latent_upscaler_3d_bf16.safetensors"

foreach ($required in @($backend, $nodeSource, $modelSource, $SevenZip)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required source is missing: $required" }
}
if (Test-Path -LiteralPath $build) { throw "Build root already exists; refusing to overwrite: $build" }
[IO.Directory]::CreateDirectory($stage) | Out-Null
[IO.Directory]::CreateDirectory($components) | Out-Null

$nodeTargetRoot = Join-Path $stage "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Comfyui_Minimax_h3_latent_Upscaler"
foreach ($file in @(Get-ChildItem -LiteralPath $nodeSource -Recurse -File -Force)) {
    $relative = $file.FullName.Substring($nodeSource.Length + 1)
    if ($relative -match '(^|[\\/])(\.git|__pycache__)([\\/]|$)' -or $relative -match '\.(pyc|pyo)$') { continue }
    $destination = Join-Path $nodeTargetRoot $relative
    [IO.Directory]::CreateDirectory((Split-Path -Parent $destination)) | Out-Null
    New-Item -ItemType HardLink -Path $destination -Target $file.FullName | Out-Null
}

$modelTarget = Join-Path $stage "payload\backend\ComfyUI-H3\ComfyUI\models\latent_upscale_models\minimax_h3_latent_upscaler_3d_bf16.safetensors"
[IO.Directory]::CreateDirectory((Split-Path -Parent $modelTarget)) | Out-Null
New-Item -ItemType HardLink -Path $modelTarget -Target $modelSource | Out-Null

$notice = @"
PERSONAL USE BACKUP ONLY

This archive was prepared for the owner's private cloud backup and private-machine installation.
Do not publish, sell, mirror, or redistribute this archive.
The model repository declares Apache-2.0. The companion node repository did not expose a clear LICENSE file when this backup was prepared.
"@
[IO.File]::WriteAllText((Join-Path $stage "PERSONAL_USE_ONLY.txt"), $notice, (New-Object Text.UTF8Encoding($false)))

$manifestPath = Join-Path $stage "COMPONENT_PAYLOAD_MANIFEST.json"
$entries = @(Get-ChildItem -LiteralPath $stage -Recurse -File -Force | Where-Object { $_.FullName -ne $manifestPath } | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($stage.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
} | Sort-Object relative_path)
$manifest = [pscustomobject][ordered]@{
    schema_version = 1
    component_id = "unified-h3-secondpass-bf16-personal-20260822"
    component_version = "1.0.0-personal"
    install_scope = "private_owner_backup_12gb_only"
    source_summary = "Pinned local validated Minimax H3 latent upscaler node plus BF16 3D model"
    redistribution = "private_backup_only_do_not_redistribute"
    file_hash_policy = "sha256_all"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    file_count = $entries.Count
    total_bytes = [int64](($entries | Measure-Object size_bytes -Sum).Sum)
    files = $entries
}
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

& $SevenZip a -t7z $archive (Join-Path $stage "*") -mx=0 -mmt=on | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Component archive failed: $LASTEXITCODE" }
$archiveItem = Get-Item -LiteralPath $archive
$catalogEntry = [pscustomobject][ordered]@{
    id = "h3-secondpass-bf16-personal-20260822"
    payload_id = "unified-h3-secondpass-bf16-personal-20260822"
    display_name = "H3 二采 BF16 个人自用组件"
    required = $false
    default_8gb = $false
    default_12gb = $true
    installed_bytes = [int64]$manifest.total_bytes
    archive_first = $archiveItem.Name
    files = @([pscustomobject][ordered]@{
        name = $archiveItem.Name
        aliases = @("12_" + $archiveItem.Name)
        bytes = [int64]$archiveItem.Length
        sha256 = (Get-FileHash -LiteralPath $archiveItem.FullName -Algorithm SHA256).Hash
    })
}
[IO.File]::WriteAllText((Join-Path $build "SECOND_PASS_PERSONAL_CATALOG_ENTRY.json"), ($catalogEntry | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
$catalogEntry | ConvertTo-Json -Depth 8
