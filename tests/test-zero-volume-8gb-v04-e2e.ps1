[CmdletBinding()]
param(
    [string]$DeliveryRoot = "",
    [string]$TestBaseRoot = "",
    [switch]$AutoDiscover,
    [switch]$TestResume
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if ([string]::IsNullOrWhiteSpace($DeliveryRoot)) {
    $DeliveryRoot = Join-Path $workspace "packaging\zero-volume-8gb-v04"
}
$delivery = [IO.Path]::GetFullPath($DeliveryRoot).TrimEnd("\")
$allowedTestParent = if ([string]::IsNullOrWhiteSpace($TestBaseRoot)) {
    [IO.Path]::GetFullPath((Join-Path $workspace "staging-tests")).TrimEnd("\")
} else {
    [IO.Path]::GetFullPath($TestBaseRoot).TrimEnd("\")
}
$testRoot = Join-Path $allowedTestParent "zero-volume-8gb-v04-e2e"
if (-not $testRoot.StartsWith($allowedTestParent + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unsafe test root: $testRoot"
}
if (Test-Path -LiteralPath $testRoot) {
    Remove-Item -LiteralPath $testRoot -Recurse -Force
}

$sourceParent = Join-Path $testRoot "source"
$sourceRoot = Join-Path $sourceParent "模拟中文顶层"
$payload = Join-Path $sourceRoot "payload"
$backend = Join-Path $payload "backend\ComfyUI-H3"
$legacyFrontend = Join-Path $payload "PRISM-H3-Console"
$archiveDirectory = if ($AutoDiscover) { Join-Path $testRoot "package" } else { Join-Path $testRoot "archive" }
$installRoot = Join-Path $testRoot "installed\PRISM-H3-8GB"
$shortcutRoot = Join-Path $testRoot "shortcuts"
foreach ($directory in @($backend, $legacyFrontend, $archiveDirectory, ([IO.Path]::GetDirectoryName($installRoot)), $shortcutRoot)) {
    [IO.Directory]::CreateDirectory($directory) | Out-Null
}

$profile = [pscustomobject][ordered]@{
    schema_version = 1
    product = "PRISM H3 控制台"
    bundle_key = "8gb_lite"
    bundle_id = "H3-8GB-LITE"
    package_status = "isolated_test_fixture"
    frontend_version = "0.4.10"
    recommended_runtime_profile = "8gb_lite"
    backend_launcher = "backend\ComfyUI-H3\run_h3_conservative.bat"
    frontend_executable = "PRISM-H3-Console\PRISM H3 控制台.exe"
    rtx_runtime_included = $false
    limitations = @("Automated test fixture only")
}
[IO.File]::WriteAllText(
    (Join-Path $payload "package.profile.json"),
    ($profile | ConvertTo-Json -Depth 5) + [Environment]::NewLine,
    (New-Object Text.UTF8Encoding($false))
)
[IO.File]::WriteAllText((Join-Path $backend "run_h3_conservative.bat"), "@echo off`r`necho fixture`r`n", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $backend "model-keep.bin"), "8gb model bytes remain unchanged", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $legacyFrontend "legacy.txt"), "legacy frontend", [Text.Encoding]::ASCII)
Copy-Item -LiteralPath (Join-Path $delivery "tools\7za.exe") -Destination (Join-Path $sourceRoot "fixture-padding.bin")

$entries = @(Get-ChildItem -LiteralPath $sourceRoot -Recurse -File | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($sourceRoot.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
} | Sort-Object relative_path)
$manifest = [pscustomobject][ordered]@{
    schema_version = 1
    product = "PRISM H3 控制台"
    bundle_key = "8gb_lite"
    bundle_id = "H3-8GB-LITE"
    package_status = "isolated_test_fixture"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    file_count = $entries.Count
    total_bytes = [int64](($entries | Measure-Object -Property size_bytes -Sum).Sum)
    hash_policy = "all_files_sha256"
    files = $entries
}
[IO.File]::WriteAllText(
    (Join-Path $sourceRoot "package.integrity.json"),
    ($manifest | ConvertTo-Json -Depth 7) + [Environment]::NewLine,
    (New-Object Text.UTF8Encoding($false))
)

$sevenZip = Join-Path $delivery "tools\7za.exe"
$archiveBase = Join-Path $archiveDirectory "PRISM-H3_8GB-Lite-NativeOffload-fixture.7z"
Push-Location $sourceParent
try {
    & $sevenZip a "-t7z" $archiveBase ([IO.Path]::GetFileName($sourceRoot)) "-v200k" "-mx=1" | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Fixture archive creation failed: $LASTEXITCODE" }
} finally {
    Pop-Location
}

$volumesBefore = @(Get-ChildItem -LiteralPath $archiveDirectory -File | Sort-Object Name | ForEach-Object {
    [pscustomobject]@{ Name = $_.Name; Hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }
})
if ($volumesBefore.Count -lt 2) { throw "Fixture was not split into multiple volumes." }
$modelHashBefore = (Get-FileHash -LiteralPath (Join-Path $backend "model-keep.bin") -Algorithm SHA256).Hash

$installerDelivery = $delivery
if ($AutoDiscover) {
    $installerDelivery = Join-Path $archiveDirectory "zero"
    [IO.Directory]::CreateDirectory($installerDelivery) | Out-Null
    Get-ChildItem -LiteralPath $delivery -Force | Copy-Item -Destination $installerDelivery -Recurse
}
$installer = Join-Path $installerDelivery "PRISM-H3-ZeroVolume-Install.ps1"
$firstPart = Join-Path $archiveDirectory "PRISM-H3_8GB-Lite-NativeOffload-fixture.7z.001"
$installerArguments = @(
    "-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $installer,
    "-NoUi", "-SkipHardwareCheck", "-ExpectedVolumes", "0",
    "-InstallRoot", $installRoot, "-ShortcutRoot", $shortcutRoot
)
if (-not $AutoDiscover) {
    $installerArguments += @("-ArchivePart", $firstPart)
}
& powershell.exe @installerArguments
$installExit = $LASTEXITCODE
if ($installExit -ne 0) { throw "Zero-volume installer failed: $installExit" }
$resumePassed = $false
if ($TestResume) {
    & powershell.exe @installerArguments
    $resumeExit = $LASTEXITCODE
    if ($resumeExit -ne 0) { throw "Zero-volume resume failed: $resumeExit" }
    $resumePassed = $true
}

$volumesAfter = @(Get-ChildItem -LiteralPath $archiveDirectory -File | Sort-Object Name | ForEach-Object {
    [pscustomobject]@{ Name = $_.Name; Hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }
})
if (($volumesBefore | ConvertTo-Json -Compress) -ne ($volumesAfter | ConvertTo-Json -Compress)) {
    throw "Source archive volumes changed during installation."
}

$frontendExe = Join-Path $installRoot "payload\PRISM-H3-Console\PRISM H3 控制台.exe"
if (-not (Test-Path -LiteralPath $frontendExe -PathType Leaf)) { throw "Updated frontend executable is missing." }
$frontendVersion = (Get-Item -LiteralPath $frontendExe).VersionInfo.FileVersion
if (-not ([string]$frontendVersion).StartsWith("0.4.14", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unexpected frontend version: $frontendVersion"
}
foreach ($required in @(
    (Join-Path $installRoot "FRONTEND_UPDATE_RECEIPT_0.4.14.json"),
    (Join-Path $installRoot "8GB_ACCELERATION_RECEIPT_v04.json"),
    (Join-Path $installRoot "ZERO_VOLUME_INSTALL_RECEIPT.json"),
    (Join-Path $shortcutRoot "Desktop\PRISM H3 控制台.lnk"),
    (Join-Path $shortcutRoot "StartMenu\PRISM H3 控制台.lnk")
)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Expected output is missing: $required" }
}
$patchedManifest = Get-Content -LiteralPath (Join-Path $installRoot "package.integrity.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$patchedManifest.patched_by -ne "PRISM-H3-8GB-ACCELERATION-2026-08-08-v04") {
    throw "Patch identity was not recorded in package.integrity.json."
}
$runtimeProfilePath = Join-Path $installRoot "payload\backend\ComfyUI-H3\prism-h3-backend-profile.json"
$runtimeProfile = Get-Content -LiteralPath $runtimeProfilePath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$runtimeProfile.runtime_profile -ne "8gb_lite") {
    throw "8GB Lite runtime profile was not written: $($runtimeProfile.runtime_profile)"
}
$installedModel = Join-Path $installRoot "payload\backend\ComfyUI-H3\model-keep.bin"
$modelHashAfter = (Get-FileHash -LiteralPath $installedModel -Algorithm SHA256).Hash
if ($modelHashBefore -ne $modelHashAfter) { throw "8GB model fixture changed during install/update." }
$sageNode = Join-Path $installRoot "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-KJNodes\nodes\ltxv_nodes.py"
$spectrumNode = Join-Path $installRoot "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-Spectrum-MiniMax-H3\comfyui_spectrum_h3\nodes.py"
$turboNode = Join-Path $installRoot "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-MiniMax-H3-Turbo\__init__.py"
$turboLora = Join-Path $installRoot "payload\backend\ComfyUI-H3\ComfyUI\models\loras\minimax_h3_turbo_4step_ema_ckpt850.safetensors"
foreach ($component in @($sageNode, $spectrumNode, $turboNode, $turboLora)) {
    if (-not (Test-Path -LiteralPath $component -PathType Leaf)) { throw "8GB acceleration component is missing: $component" }
}
if ((Get-FileHash -LiteralPath $turboLora -Algorithm SHA256).Hash -ne "5A6EEBA171CF183020A4AD48774BB2968F29F8168AFD6EC17A04987F3528B4EA") {
    throw "Turbo LoRA hash mismatch after installation."
}
$accelerationReceipt = Get-Content -LiteralPath (Join-Path $installRoot "8GB_ACCELERATION_RECEIPT_v04.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if ([bool]$accelerationReceipt.base_models_modified) { throw "Acceleration receipt incorrectly reports base model mutation." }

[pscustomobject][ordered]@{
    status = "PASS"
    split_volume_count = $volumesBefore.Count
    source_volumes_unchanged = $true
    archive_auto_discovery = [bool]$AutoDiscover
    resume_passed = $resumePassed
    chinese_archive_root_normalized = -not $installRoot.Contains("模拟中文顶层")
    frontend_version = $frontendVersion
    patched_by = [string]$patchedManifest.patched_by
    runtime_profile = [string]$runtimeProfile.runtime_profile
    model_unchanged = $true
    sageattention_h3 = $true
    spectrum_h3 = $true
    turbo_h3 = $true
    turbo_lora_sha256 = (Get-FileHash -LiteralPath $turboLora -Algorithm SHA256).Hash
    base_models_modified = [bool]$accelerationReceipt.base_models_modified
    install_root = $installRoot
    shortcut_count = 2
} | ConvertTo-Json -Depth 4
