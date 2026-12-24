[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$StageRoot,
    [string]$RuntimeArchive = "E:\PRISM-H3-Compat-Build\cuda129-57680\components\PRISM-H3_Compat57680-Runtime-Win-CUDA129-Torch280_2026-08-10_v01_test.7z",
    [string]$AccelerationArchive = "E:\PRISM-H3-Compat-Build\cuda129-57680\components\PRISM-H3_Compat57680-Acceleration-H3-CUDA12-Torch280_2026-08-10_v02_test.7z",
    [string]$DeliveryRoot = "E:\ChatGPT\minimax\packaging\deliverables\PRISM-H3_Compat57680_Full_2026-08-10_v02_test-candidate"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$expectedRuntimeHash = "0868654AA3D8703006A660205029829C65D62EB2C4A7A0E5DB8ACE705B0792FD"
$expectedAccelerationHash = "2103E4A3EF0766791D3CC8BCFD378CA1F9620652049C7887247ADA321404CCED"
$stage = [IO.Path]::GetFullPath($StageRoot).TrimEnd("\")
$runtime = [IO.Path]::GetFullPath($RuntimeArchive)
$acceleration = [IO.Path]::GetFullPath($AccelerationArchive)
$delivery = [IO.Path]::GetFullPath($DeliveryRoot).TrimEnd("\")
$workspace = [IO.Path]::GetFullPath("E:\ChatGPT\minimax").TrimEnd("\")
$compatBuild = [IO.Path]::GetFullPath("E:\PRISM-H3-Compat-Build\cuda129-57680").TrimEnd("\")

if (-not $stage.StartsWith($workspace, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe stage root: $stage" }
if (-not $delivery.StartsWith($workspace, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe delivery root: $delivery" }
foreach ($archive in @($runtime, $acceleration)) {
    if (-not $archive.StartsWith($compatBuild, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe component archive: $archive" }
    if (-not (Test-Path -LiteralPath $archive -PathType Leaf)) { throw "Component archive is missing: $archive" }
}
if ((Get-FileHash -LiteralPath $runtime -Algorithm SHA256).Hash -ne $expectedRuntimeHash) { throw "Runtime archive hash mismatch." }
if ((Get-FileHash -LiteralPath $acceleration -Algorithm SHA256).Hash -ne $expectedAccelerationHash) { throw "Acceleration archive hash mismatch." }
if (Test-Path -LiteralPath $delivery) { throw "Delivery root already exists; refusing to overwrite: $delivery" }

$manifestPath = Join-Path $stage "ZERO_VOLUME_MANIFEST.json"
$files = @(Get-ChildItem -LiteralPath $stage -Recurse -File -Force | Where-Object {
    $_.FullName -ne $manifestPath
} | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($stage.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
} | Sort-Object relative_path)

$manifest = [pscustomobject][ordered]@{
    schema_version = 1
    package_id = "PRISM-H3-COMPAT57680-FULL-ZERO-2026-08-10-v02-test"
    catalog_id = "PRISM-H3-COMPAT57680-FULL-2026-08-10-v02-test"
    status = "target_machine_test_candidate"
    frontend_version = "0.4.20"
    runtime_archive = [pscustomobject][ordered]@{
        name = [IO.Path]::GetFileName($runtime)
        bytes = [int64](Get-Item -LiteralPath $runtime).Length
        sha256 = $expectedRuntimeHash
        reuse = "unchanged_from_customer_usable_v01"
    }
    acceleration_archive = [pscustomobject][ordered]@{
        name = [IO.Path]::GetFileName($acceleration)
        bytes = [int64](Get-Item -LiteralPath $acceleration).Length
        sha256 = $expectedAccelerationHash
        features = @("SageAttention", "Spectrum", "Turbo", "Turbo LoRA")
    }
    target_machine_validation = "pending_one_short_video_rtx5090_driver57680_no_auto_retry"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    file_count = $files.Count
    total_bytes = [int64](($files | Measure-Object size_bytes -Sum).Sum)
    files = $files
}
[IO.File]::WriteAllText($manifestPath, (($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))

[IO.Directory]::CreateDirectory($delivery) | Out-Null
$componentDir = Join-Path $delivery "component-update-only"
[IO.Directory]::CreateDirectory($componentDir) | Out-Null
foreach ($archive in @($runtime, $acceleration)) {
    New-Item -ItemType HardLink -Path (Join-Path $componentDir ([IO.Path]::GetFileName($archive))) -Target $archive | Out-Null
}

$instructionTemplate = Join-Path $workspace "tools\compat\templates\compat57680-full-upload-update.txt"
$instruction = [IO.File]::ReadAllText($instructionTemplate, [Text.Encoding]::UTF8)
[IO.File]::WriteAllText((Join-Path $delivery "UPLOAD_UPDATE_README.txt"), $instruction, (New-Object Text.UTF8Encoding($true)))

$sevenZip = Join-Path $stage "tools\7za.exe"
$zip = Join-Path $delivery "PRISM-H3_Compat57680_Full_ZeroVolume_2026-08-10_v02_test.zip"
& $sevenZip a -tzip $zip (Join-Path $stage "*") -mx=6 -mmt=on | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Zero-volume ZIP build failed: $LASTEXITCODE" }
& $sevenZip t $zip | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Zero-volume ZIP test failed: $LASTEXITCODE" }

$zipHash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
$sumPath = Join-Path $delivery "SHA256SUMS.txt"
$sumText = @(
    "$zipHash  $([IO.Path]::GetFileName($zip))",
    "$expectedAccelerationHash  $([IO.Path]::GetFileName($acceleration))",
    "$expectedRuntimeHash  $([IO.Path]::GetFileName($runtime))"
) -join [Environment]::NewLine
[IO.File]::WriteAllText($sumPath, $sumText + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

[pscustomobject][ordered]@{
    status = "full_compat_delivery_structure_verified"
    target_machine_validation = "pending_one_short_video"
    zero_volume_zip = $zip
    zero_volume_bytes = [int64](Get-Item -LiteralPath $zip).Length
    zero_volume_sha256 = $zipHash
    acceleration_component = Join-Path $componentDir ([IO.Path]::GetFileName($acceleration))
    acceleration_bytes = [int64](Get-Item -LiteralPath $acceleration).Length
    acceleration_sha256 = $expectedAccelerationHash
    runtime_component = Join-Path $componentDir ([IO.Path]::GetFileName($runtime))
    runtime_reused_unchanged = $true
    runtime_sha256 = $expectedRuntimeHash
} | ConvertTo-Json
