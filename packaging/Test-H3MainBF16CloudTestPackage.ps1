[CmdletBinding()]
param(
    [string]$ModelSourceRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\source-models",
    [string]$ComponentBuildRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\component-build",
    [string]$ZeroVolumeRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\zero-volume-v02",
    [string]$SevenZip = "D:\PRISM-H3-BF16-CloudTest-20260831\zero-volume-v02\tools\7za.exe",
    [string]$ExpectedPackageId = "PRISM-H3-UNIFIED-BF16-CLOUDTEST-2026-09-01-v02"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

function Assert-Equal {
    param(
        [Parameter(Mandatory = $true)]$Actual,
        [Parameter(Mandatory = $true)]$Expected,
        [Parameter(Mandatory = $true)][string]$Label
    )
    if ([string]$Actual -ne [string]$Expected) {
        throw "$Label mismatch. Expected '$Expected', got '$Actual'."
    }
}

function Assert-FileHash {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][int64]$SizeBytes,
        [Parameter(Mandatory = $true)][string]$Sha256
    )
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Required file is missing: $Path" }
    Assert-Equal -Actual (Get-Item -LiteralPath $Path).Length -Expected $SizeBytes -Label "File size: $Path"
    Assert-Equal -Actual (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -Expected $Sha256 -Label "SHA-256: $Path"
}

$specs = @(
    [pscustomobject][ordered]@{
        id = "model-fl2va-native"
        payload_id = "model-fl2va-pruned-bf16-cloudtest-20260831"
        file_name = "minimax_h3_fl2va_pruned_bf16.safetensors"
        size_bytes = [int64]40225724176
        sha256 = "A32572FB90B5508B201EC7C2EDDCC184B13DDFD3C6F6D2CF06A0B46535D541B4"
        supersedes = "payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    },
    [pscustomobject][ordered]@{
        id = "ref2va-native"
        payload_id = "model-ref2va-pruned-bf16-cloudtest-20260831"
        file_name = "minimax_h3_ref2va_pruned_bf16.safetensors"
        size_bytes = [int64]40225724176
        sha256 = "37C0DA793E20CA735272EC2BE655F08A2E10F97A3EC8FDFB40F5B39A736ED6FE"
        supersedes = "payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\minimax_h3_ref2va_pruned_int8_convrot.safetensors"
    }
)

foreach ($required in @($ModelSourceRoot, $ComponentBuildRoot, $ZeroVolumeRoot, $SevenZip)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required package path is missing: $required" }
}

$catalogEntriesPath = Join-Path $ComponentBuildRoot "BF16_MAIN_MODEL_CATALOG_ENTRIES.json"
$catalogEntries = @(Get-Content -LiteralPath $catalogEntriesPath -Raw -Encoding UTF8 | ConvertFrom-Json)
$zeroCatalogPath = Join-Path $ZeroVolumeRoot "COMPONENT_CATALOG.json"
$zeroCatalog = Get-Content -LiteralPath $zeroCatalogPath -Raw -Encoding UTF8 | ConvertFrom-Json

foreach ($spec in $specs) {
    $sourceModel = Join-Path $ModelSourceRoot $spec.file_name
    Assert-FileHash -Path $sourceModel -SizeBytes $spec.size_bytes -Sha256 $spec.sha256

    $entry = @($catalogEntries | Where-Object { $_.id -eq $spec.id })
    Assert-Equal -Actual $entry.Count -Expected 1 -Label "Generated catalog entry count: $($spec.id)"
    Assert-Equal -Actual $entry[0].payload_id -Expected $spec.payload_id -Label "Generated payload id: $($spec.id)"

    $zeroEntry = @($zeroCatalog.components | Where-Object { $_.id -eq $spec.id })
    Assert-Equal -Actual $zeroEntry.Count -Expected 1 -Label "Zero-volume catalog entry count: $($spec.id)"
    Assert-Equal -Actual $zeroEntry[0].payload_id -Expected $spec.payload_id -Label "Zero-volume payload id: $($spec.id)"

    $stage = Join-Path $ComponentBuildRoot (Join-Path $spec.payload_id "staging")
    $manifestPath = Join-Path $stage "COMPONENT_PAYLOAD_MANIFEST.json"
    $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert-Equal -Actual $manifest.component_id -Expected $spec.payload_id -Label "Component manifest id: $($spec.id)"
    Assert-Equal -Actual @($manifest.supersedes).Count -Expected 1 -Label "Supersedes count: $($spec.id)"
    Assert-Equal -Actual @($manifest.supersedes)[0] -Expected $spec.supersedes -Label "Supersedes path: $($spec.id)"

    $modelRelative = "payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\$($spec.file_name)"
    $modelRecord = @($manifest.files | Where-Object { $_.relative_path -eq $modelRelative })
    Assert-Equal -Actual $modelRecord.Count -Expected 1 -Label "Model record count: $($spec.id)"
    Assert-Equal -Actual $modelRecord[0].size_bytes -Expected $spec.size_bytes -Label "Manifest model size: $($spec.id)"
    Assert-Equal -Actual $modelRecord[0].sha256 -Expected $spec.sha256 -Label "Manifest model hash: $($spec.id)"

    foreach ($part in @($zeroEntry[0].files)) {
        $partPath = Join-Path (Join-Path $ComponentBuildRoot "components") $part.name
        Assert-FileHash -Path $partPath -SizeBytes ([int64]$part.bytes) -Sha256 ([string]$part.sha256)
    }

    $archiveFirst = Join-Path (Join-Path $ComponentBuildRoot "components") ([string]$zeroEntry[0].archive_first)
    & $SevenZip t $archiveFirst | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Split archive test failed: $($spec.id) (exit $LASTEXITCODE)" }
}

$zeroManifestPath = Join-Path $ZeroVolumeRoot "ZERO_VOLUME_MANIFEST.json"
$zeroManifest = Get-Content -LiteralPath $zeroManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
Assert-Equal -Actual $zeroManifest.package_id -Expected $ExpectedPackageId -Label "Zero-volume package id"
Assert-Equal -Actual $zeroManifest.catalog_id -Expected $ExpectedPackageId -Label "Zero-volume catalog id"
Assert-Equal -Actual $zeroManifest.target_hardware -Expected "RTX 5090 32GB cloud test" -Label "Zero-volume target hardware"
if (@($zeroManifest.supports | Where-Object { [string]$_ -match '^8gb_lite' }).Count -ne 0) {
    throw "Zero-volume manifest still claims an 8GB runtime profile as supported."
}
if (@($zeroManifest.supports | Where-Object { [string]$_ -eq 'rtx_5090_32gb_bf16_cloud_test' }).Count -ne 1) {
    throw "Zero-volume manifest is missing the RTX 5090 BF16 cloud-test capability."
}

foreach ($record in @($zeroManifest.files)) {
    $path = Join-Path $ZeroVolumeRoot ([string]$record.relative_path)
    Assert-FileHash -Path $path -SizeBytes ([int64]$record.size_bytes) -Sha256 ([string]$record.sha256)
}

$catalogText = Get-Content -LiteralPath $zeroCatalogPath -Raw -Encoding UTF8
if ($catalogText -match 'pruned_int8_convrot|FL2VA-Native_2026-08-08|Ref2VA-Native_2026-08-08') {
    throw "Zero-volume catalog still references an INT8 main-model component."
}

[pscustomobject][ordered]@{
    result = "passed"
    source_models = $specs.Count
    component_catalog_entries = $catalogEntries.Count
    zero_manifest_files = @($zeroManifest.files).Count
    archives_tested = $specs.Count
}
