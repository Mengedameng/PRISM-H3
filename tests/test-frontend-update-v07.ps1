[CmdletBinding()]
param(
    [string]$PatchRoot = ""
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if ([string]::IsNullOrWhiteSpace($PatchRoot)) {
    $PatchRoot = Join-Path $workspace "packaging\patches-v07"
}
$patch = [IO.Path]::GetFullPath($PatchRoot).TrimEnd("\")
$testParent = Join-Path $workspace "staging-tests"
$testRoot = Join-Path $testParent "frontend-update-v07"
if (-not $testRoot.StartsWith($testParent + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unsafe test root: $testRoot"
}
if (Test-Path -LiteralPath $testRoot -PathType Container) {
    [IO.Directory]::Delete($testRoot, $true)
}

$frontend = Join-Path $testRoot "payload\PRISM-H3-Console"
$backend = Join-Path $testRoot "payload\backend\ComfyUI-H3"
[IO.Directory]::CreateDirectory($frontend) | Out-Null
[IO.Directory]::CreateDirectory($backend) | Out-Null
[IO.File]::WriteAllText((Join-Path $frontend "legacy.txt"), "legacy", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $backend "run_h3_conservative.bat"), "@echo off`r`n", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $backend "model-keep.bin"), "model bytes remain unchanged", [Text.Encoding]::ASCII)

$profile = [pscustomobject][ordered]@{
    schema_version = 1
    bundle_key = "12gb_plus_full"
    bundle_id = "H3-12GBPLUS-FULL"
    frontend_version = "0.4.12"
}
[IO.File]::WriteAllText(
    (Join-Path $testRoot "payload\package.profile.json"),
    ($profile | ConvertTo-Json -Depth 4) + [Environment]::NewLine,
    (New-Object Text.UTF8Encoding($false))
)

$entries = @(Get-ChildItem -LiteralPath $testRoot -Recurse -File -Force | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($testRoot.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
} | Sort-Object relative_path)
$manifest = [pscustomobject][ordered]@{
    schema_version = 1
    bundle_key = "12gb_plus_full"
    files = $entries
}
[IO.File]::WriteAllText(
    (Join-Path $testRoot "package.integrity.json"),
    ($manifest | ConvertTo-Json -Depth 6) + [Environment]::NewLine,
    (New-Object Text.UTF8Encoding($false))
)

$modelPath = Join-Path $backend "model-keep.bin"
$modelHashBefore = (Get-FileHash -LiteralPath $modelPath -Algorithm SHA256).Hash
$updater = Join-Path $patch "PRISM-H3-Apply-Frontend-0.4.13.ps1"
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $updater -PatchRoot $patch -PackageRoot $testRoot -NoUi
if ($LASTEXITCODE -ne 0) { throw "Updater failed: $LASTEXITCODE" }

$exe = Join-Path $frontend "PRISM H3 控制台.exe"
$version = (Get-Item -LiteralPath $exe).VersionInfo.FileVersion
if (-not ([string]$version).StartsWith("0.4.13", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unexpected frontend version: $version"
}
$runtimeProfilePath = Join-Path $backend "prism-h3-backend-profile.json"
$runtimeProfile = Get-Content -LiteralPath $runtimeProfilePath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$runtimeProfile.runtime_profile -notin @("12gb_stable", "12gb_standard")) {
    throw "Unexpected runtime profile: $($runtimeProfile.runtime_profile)"
}
$patchedManifest = Get-Content -LiteralPath (Join-Path $testRoot "package.integrity.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$patchedManifest.patched_by -ne "PRISM-H3-FRONTEND-2026-08-08-v07") {
    throw "Patch identity was not recorded."
}
if (-not (Test-Path -LiteralPath (Join-Path $testRoot "FRONTEND_UPDATE_RECEIPT_0.4.13.json") -PathType Leaf)) {
    throw "Update receipt is missing."
}
$modelHashAfter = (Get-FileHash -LiteralPath $modelPath -Algorithm SHA256).Hash
if ($modelHashBefore -ne $modelHashAfter) { throw "Model fixture changed during update." }

[pscustomobject][ordered]@{
    status = "PASS"
    frontend_version = $version
    runtime_profile = [string]$runtimeProfile.runtime_profile
    model_unchanged = $true
    manifest_patch_id = [string]$patchedManifest.patched_by
    backup_created = Test-Path -LiteralPath (Join-Path $testRoot ".prism-h3-update-backup") -PathType Container
} | ConvertTo-Json -Depth 4
