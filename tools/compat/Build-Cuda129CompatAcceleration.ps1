[CmdletBinding()]
param(
    [string]$BuildRoot = "E:\PRISM-H3-Compat-Build\cuda129-57680",
    [string]$SevenZip = "E:\ChatGPT\minimax\packaging\unified-v11\tools\7za.exe"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$allowedRoot = [IO.Path]::GetFullPath("E:\PRISM-H3-Compat-Build\cuda129-57680").TrimEnd("\")
$build = [IO.Path]::GetFullPath($BuildRoot).TrimEnd("\")
if (-not $build.Equals($allowedRoot, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe build root: $build" }
if (-not (Test-Path -LiteralPath $SevenZip -PathType Leaf)) { throw "7-Zip is missing: $SevenZip" }

$stage = Join-Path $build "acceleration-stage"
$sourceManifest = Join-Path $stage "ACCELERATION_BUILD_SOURCE.json"
if (-not (Test-Path -LiteralPath $sourceManifest -PathType Leaf)) { throw "Acceleration stage is not prepared: $sourceManifest" }

$manifestPath = Join-Path $stage "COMPONENT_PAYLOAD_MANIFEST.json"
$files = @(Get-ChildItem -LiteralPath $stage -Recurse -File -Force | Where-Object { $_.FullName -ne $manifestPath } | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($stage.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = ""
    }
} | Sort-Object relative_path)

$manifest = [pscustomobject][ordered]@{
    schema_version = 1
    component_id = "unified-acceleration-h3-compat576-cu129-torch280"
    component_version = "1.0.0-compat576-v02-test"
    install_scope = "recommended_optional_compatibility_edition"
    file_hash_policy = "path_and_size_with_outer_archive_sha256"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    compatibility = [pscustomobject][ordered]@{
        minimum_nvidia_driver = "576.57"
        customer_driver_target = "576.80"
        python = "3.13"
        torch = "2.8.0+cu129"
        cuda_runtime = "12.9"
        triton_windows = "3.4.0.post21"
        sageattention = "2.2.0+cu128torch2.8.0"
        sage_cuda_minor_policy = "CUDA 12.8 wheel on CUDA 12.9 runtime; same CUDA major compatibility"
        target_gpu = "NVIDIA GeForce RTX 5090 / sm_120"
        target_machine_generation_validation = "required"
    }
    features = @("SageAttention", "Spectrum", "Turbo", "Turbo LoRA")
    file_count = $files.Count
    total_bytes = [int64](($files | Measure-Object -Property size_bytes -Sum).Sum)
    files = $files
}
[IO.File]::WriteAllText($manifestPath, (($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))

$components = Join-Path $build "components"
[IO.Directory]::CreateDirectory($components) | Out-Null
$archive = Join-Path $components "PRISM-H3_Compat57680-Acceleration-H3-CUDA12-Torch280_2026-08-10_v02_test.7z"
if (Test-Path -LiteralPath $archive) { throw "Archive already exists; refusing to overwrite: $archive" }

& $SevenZip a -t7z $archive (Join-Path $stage "*") -mx=1 -mmt=on | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Acceleration archive build failed: $LASTEXITCODE" }
& $SevenZip t $archive | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Acceleration archive integrity test failed: $LASTEXITCODE" }

$archiveFile = Get-Item -LiteralPath $archive
$result = [pscustomobject][ordered]@{
    schema_version = 1
    status = "archive_and_local_nodes_verified"
    target_machine_generation_validation = "pending"
    name = $archiveFile.Name
    bytes = [int64]$archiveFile.Length
    sha256 = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
    component_id = $manifest.component_id
    component_version = $manifest.component_version
    file_count = $manifest.file_count
    installed_bytes = $manifest.total_bytes
}
$resultPath = Join-Path $build "COMPAT_ACCELERATION_BUILD_RESULT.json"
[IO.File]::WriteAllText($resultPath, (($result | ConvertTo-Json -Depth 5) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))
$result | ConvertTo-Json -Depth 5
