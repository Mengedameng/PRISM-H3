[CmdletBinding()]
param(
    [string]$ModelSourceRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\source-models",
    [string]$BuildRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\component-build",
    [string]$SevenZip = "E:\ChatGPT\minimax\packaging\unified-v14-zero-stage\PRISM-H3_Unified-v14第0卷_2026-08-23_v24_Herrgotts全档位修复候选\tools\7za.exe",
    [switch]$CatalogOnly
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$specs = @(
    [pscustomobject][ordered]@{
        id = "model-fl2va-native"
        payload_id = "model-fl2va-pruned-bf16-cloudtest-20260831"
        display_name = "FL2VA 剪枝 BF16 主模型"
        file_name = "minimax_h3_fl2va_pruned_bf16.safetensors"
        size_bytes = [int64]40225724176
        sha256 = "A32572FB90B5508B201EC7C2EDDCC184B13DDFD3C6F6D2CF06A0B46535D541B4"
        archive_base = "PRISM-H3_Unified-Model-FL2VA-PrunedBF16_2026-08-31_cloudtest-v01.7z"
        aliases_prefix = "01_"
        supersedes = @(
            "payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\minimax_h3_fl2va_pruned_int8_convrot.safetensors"
        )
    },
    [pscustomobject][ordered]@{
        id = "ref2va-native"
        payload_id = "model-ref2va-pruned-bf16-cloudtest-20260831"
        display_name = "Ref2VA 剪枝 BF16 主模型"
        file_name = "minimax_h3_ref2va_pruned_bf16.safetensors"
        size_bytes = [int64]40225724176
        sha256 = "37C0DA793E20CA735272EC2BE655F08A2E10F97A3EC8FDFB40F5B39A736ED6FE"
        archive_base = "PRISM-H3_Unified-Model-Ref2VA-PrunedBF16_2026-08-31_cloudtest-v01.7z"
        aliases_prefix = "08_"
        supersedes = @(
            "payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\minimax_h3_ref2va_pruned_int8_convrot.safetensors"
        )
    }
)

$sourceRoot = [IO.Path]::GetFullPath($ModelSourceRoot).TrimEnd("\")
$build = [IO.Path]::GetFullPath($BuildRoot).TrimEnd("\")
foreach ($required in @($sourceRoot, $SevenZip, (Join-Path $sourceRoot "MiniMax-H3-LICENSE.txt"))) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required source is missing: $required" }
}
$catalogEntries = New-Object System.Collections.Generic.List[object]

if ($CatalogOnly) {
    if (-not (Test-Path -LiteralPath $build)) { throw "Existing build root is missing: $build" }
    $components = Join-Path $build "components"
    foreach ($spec in $specs) {
        $stage = Join-Path $build (Join-Path $spec.payload_id "staging")
        $manifestPath = Join-Path $stage "COMPONENT_PAYLOAD_MANIFEST.json"
        if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "Component manifest is missing: $manifestPath" }
        $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ([string]$manifest.component_id -ne [string]$spec.payload_id) { throw "Component manifest identity mismatch: $($spec.id)" }
        $modelRecord = @($manifest.files | Where-Object { $_.relative_path -like ("*\" + $spec.file_name) })
        if ($modelRecord.Count -ne 1 -or [int64]$modelRecord[0].size_bytes -ne [int64]$spec.size_bytes -or [string]$modelRecord[0].sha256 -ne [string]$spec.sha256) {
            throw "Component model record mismatch: $($spec.id)"
        }
        $parts = @(Get-ChildItem -LiteralPath $components -File | Where-Object { $_.Name -like ($spec.archive_base + ".*") -and $_.Extension -ne ".tmp" } | Sort-Object Name)
        if ($parts.Count -lt 2) { throw "Expected a split archive for component: $($spec.id)" }
        $catalogEntries.Add([pscustomobject][ordered]@{
            id = [string]$spec.id
            payload_id = [string]$spec.payload_id
            display_name = [string]$spec.display_name
            required = $true
            default_8gb = $false
            default_12gb = $true
            installed_bytes = [int64]$manifest.total_bytes
            archive_first = [string]$parts[0].Name
            files = @($parts | ForEach-Object {
                [pscustomobject][ordered]@{
                    name = $_.Name
                    aliases = @([string]$spec.aliases_prefix + $_.Name)
                    bytes = [int64]$_.Length
                    sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
                }
            })
        })
    }
    $catalogPath = Join-Path $build "BF16_MAIN_MODEL_CATALOG_ENTRIES.json"
    $catalogArray = $catalogEntries.ToArray()
    [IO.File]::WriteAllText($catalogPath, ($catalogArray | ConvertTo-Json -Depth 10) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
    Write-Output $catalogPath
    return
}

if (Test-Path -LiteralPath $build) { throw "Build root already exists; refusing to overwrite: $build" }
[IO.Directory]::CreateDirectory($build) | Out-Null

foreach ($spec in $specs) {
    $sourceModel = Join-Path $sourceRoot $spec.file_name
    if (-not (Test-Path -LiteralPath $sourceModel -PathType Leaf)) { throw "Model is missing: $sourceModel" }
    $sourceItem = Get-Item -LiteralPath $sourceModel
    if ([int64]$sourceItem.Length -ne [int64]$spec.size_bytes) { throw "Model size mismatch: $($spec.file_name)" }
    $sourceHash = (Get-FileHash -LiteralPath $sourceModel -Algorithm SHA256).Hash
    if ($sourceHash -ne [string]$spec.sha256) { throw "Model SHA-256 mismatch: $($spec.file_name)" }

    $componentRoot = Join-Path $build $spec.payload_id
    $stage = Join-Path $componentRoot "staging"
    $components = Join-Path $build "components"
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    [IO.Directory]::CreateDirectory($components) | Out-Null

    $modelTarget = Join-Path $stage ("payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\" + $spec.file_name)
    [IO.Directory]::CreateDirectory((Split-Path -Parent $modelTarget)) | Out-Null
    New-Item -ItemType HardLink -Path $modelTarget -Target $sourceModel | Out-Null

    $licenseTarget = Join-Path $stage "licenses\MiniMax-H3-LICENSE.txt"
    [IO.Directory]::CreateDirectory((Split-Path -Parent $licenseTarget)) | Out-Null
    Copy-Item -LiteralPath (Join-Path $sourceRoot "MiniMax-H3-LICENSE.txt") -Destination $licenseTarget

    $notice = @"
MiniMax H3 is licensed under the MiniMax H3 Community License Agreement, Copyright © 2026 MiniMax. All Rights Reserved.

This component contains the official Comfy-Org pruned BF16 checkpoint named $($spec.file_name).
Official model source: https://huggingface.co/Comfy-Org/MiniMax-H3
Official license: https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE
"@
    [IO.File]::WriteAllText((Join-Path $stage "NOTICE.txt"), $notice, (New-Object Text.UTF8Encoding($false)))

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
        component_id = [string]$spec.payload_id
        component_version = "1.0.0-cloudtest"
        install_scope = "prism_h3_bf16_cloud_test"
        source_summary = "Official Comfy-Org MiniMax H3 pruned BF16 main checkpoint"
        license = "MiniMax H3 Community License Agreement"
        file_hash_policy = "sha256_all"
        supersedes = @($spec.supersedes)
        generated_at = [DateTimeOffset]::Now.ToString("o")
        file_count = $entries.Count
        total_bytes = [int64](($entries | Measure-Object size_bytes -Sum).Sum)
        files = $entries
    }
    [IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 10) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

    $archive = Join-Path $components $spec.archive_base
    & $SevenZip a -t7z $archive (Join-Path $stage "*") -mx=0 -mmt=on -v8g | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Component archive failed: $($spec.id) (exit $LASTEXITCODE)" }
    $parts = @(Get-ChildItem -LiteralPath $components -File | Where-Object { $_.Name -like ($spec.archive_base + ".*") } | Sort-Object Name)
    if ($parts.Count -lt 2) { throw "Expected a split archive for component: $($spec.id)" }

    $catalogEntries.Add([pscustomobject][ordered]@{
        id = [string]$spec.id
        payload_id = [string]$spec.payload_id
        display_name = [string]$spec.display_name
        required = $true
        default_8gb = $false
        default_12gb = $true
        installed_bytes = [int64]$manifest.total_bytes
        archive_first = [string]$parts[0].Name
        files = @($parts | ForEach-Object {
            [pscustomobject][ordered]@{
                name = $_.Name
                aliases = @([string]$spec.aliases_prefix + $_.Name)
                bytes = [int64]$_.Length
                sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
            }
        })
    })
}

$catalogPath = Join-Path $build "BF16_MAIN_MODEL_CATALOG_ENTRIES.json"
$catalogArray = $catalogEntries.ToArray()
[IO.File]::WriteAllText($catalogPath, ($catalogArray | ConvertTo-Json -Depth 10) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
Write-Output $catalogPath
