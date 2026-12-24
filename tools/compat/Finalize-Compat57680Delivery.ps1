[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$StageRoot,
    [string]$RuntimeArchive = "E:\PRISM-H3-Compat-Build\cuda129-57680\components\PRISM-H3_Compat57680-Runtime-Win-CUDA129-Torch280_2026-08-10_v01_test.7z",
    [string]$DeliveryRoot = "E:\ChatGPT\minimax\packaging\deliverables\PRISM-H3_Compat57680_2026-08-10_v01_test-candidate"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$stage = [IO.Path]::GetFullPath($StageRoot).TrimEnd("\")
$runtime = [IO.Path]::GetFullPath($RuntimeArchive)
$delivery = [IO.Path]::GetFullPath($DeliveryRoot).TrimEnd("\")
$workspace = [IO.Path]::GetFullPath("E:\ChatGPT\minimax").TrimEnd("\")
$compatBuild = [IO.Path]::GetFullPath("E:\PRISM-H3-Compat-Build\cuda129-57680").TrimEnd("\")
if (-not $stage.StartsWith($workspace, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe stage root: $stage" }
if (-not $delivery.StartsWith($workspace, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe delivery root: $delivery" }
if (-not $runtime.StartsWith($compatBuild, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe runtime archive: $runtime" }
if (-not (Test-Path -LiteralPath $runtime -PathType Leaf)) { throw "Runtime archive is missing: $runtime" }
if ((Get-FileHash -LiteralPath $runtime -Algorithm SHA256).Hash -ne "0868654AA3D8703006A660205029829C65D62EB2C4A7A0E5DB8ACE705B0792FD") {
    throw "Runtime archive hash mismatch."
}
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
    package_id = "PRISM-H3-COMPAT57680-ZERO-2026-08-10-v01-test"
    catalog_id = "PRISM-H3-COMPAT57680-2026-08-10-v01-test"
    status = "target_machine_test_candidate"
    frontend_version = "0.4.20"
    runtime_archive = [pscustomobject][ordered]@{
        name = [IO.Path]::GetFileName($runtime)
        bytes = [int64](Get-Item -LiteralPath $runtime).Length
        sha256 = "0868654AA3D8703006A660205029829C65D62EB2C4A7A0E5DB8ACE705B0792FD"
    }
    target_machine_validation = "pending_rtx5090_driver57680"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    file_count = $files.Count
    total_bytes = [int64](($files | Measure-Object size_bytes -Sum).Sum)
    files = $files
}
[IO.File]::WriteAllText($manifestPath, (($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))

[IO.Directory]::CreateDirectory($delivery) | Out-Null
$componentDir = Join-Path $delivery "component-update-only"
[IO.Directory]::CreateDirectory($componentDir) | Out-Null
$runtimeLink = Join-Path $componentDir ([IO.Path]::GetFileName($runtime))
New-Item -ItemType HardLink -Path $runtimeLink -Target $runtime | Out-Null

$sevenZip = Join-Path $stage "tools\7za.exe"
$zip = Join-Path $delivery "PRISM-H3_Compat57680_ZeroVolume_2026-08-10_v01_test.zip"
& $sevenZip a -tzip $zip (Join-Path $stage "*") -mx=6 -mmt=on | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Zero-volume ZIP build failed: $LASTEXITCODE" }
& $sevenZip t $zip | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Zero-volume ZIP test failed: $LASTEXITCODE" }

$zipHash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
$sumPath = Join-Path $delivery "SHA256SUMS.txt"
$sumText = @(
    "$zipHash  $([IO.Path]::GetFileName($zip))",
    "0868654AA3D8703006A660205029829C65D62EB2C4A7A0E5DB8ACE705B0792FD  $([IO.Path]::GetFileName($runtime))"
) -join [Environment]::NewLine
[IO.File]::WriteAllText($sumPath, $sumText + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

[pscustomobject][ordered]@{
    status = "delivery_structure_verified"
    target_machine_validation = "pending"
    zero_volume_zip = $zip
    zero_volume_bytes = [int64](Get-Item -LiteralPath $zip).Length
    zero_volume_sha256 = $zipHash
    runtime_component = $runtimeLink
    runtime_bytes = [int64](Get-Item -LiteralPath $runtimeLink).Length
    runtime_sha256 = "0868654AA3D8703006A660205029829C65D62EB2C4A7A0E5DB8ACE705B0792FD"
} | ConvertTo-Json
