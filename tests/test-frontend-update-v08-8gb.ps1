[CmdletBinding()]
param(
    [string]$PatchRoot = ""
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if ([string]::IsNullOrWhiteSpace($PatchRoot)) {
    $PatchRoot = Join-Path $workspace "packaging\patches-v08"
}
$patch = [IO.Path]::GetFullPath($PatchRoot).TrimEnd("\")
$testParent = Join-Path $workspace "staging-tests"
$testRoot = Join-Path $testParent "frontend-update-v08-8gb"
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
    bundle_key = "8gb_lite"
    bundle_id = "H3-8GB-LITE"
    frontend_version = "0.4.10"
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
    bundle_key = "8gb_lite"
    files = $entries
}
[IO.File]::WriteAllText(
    (Join-Path $testRoot "package.integrity.json"),
    ($manifest | ConvertTo-Json -Depth 6) + [Environment]::NewLine,
    (New-Object Text.UTF8Encoding($false))
)

$modelPath = Join-Path $backend "model-keep.bin"
$modelHashBefore = (Get-FileHash -LiteralPath $modelPath -Algorithm SHA256).Hash
$updater = Join-Path $patch "PRISM-H3-Apply-Frontend-0.4.14.ps1"
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $updater -PatchRoot $patch -PackageRoot $testRoot -NoUi
if ($LASTEXITCODE -ne 0) { throw "Updater failed: $LASTEXITCODE" }

$exe = Join-Path $frontend "PRISM H3 控制台.exe"
$version = (Get-Item -LiteralPath $exe).VersionInfo.FileVersion
if (-not ([string]$version).StartsWith("0.4.14", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unexpected frontend version: $version"
}
$runtimeProfilePath = Join-Path $backend "prism-h3-backend-profile.json"
$runtimeProfile = Get-Content -LiteralPath $runtimeProfilePath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$runtimeProfile.runtime_profile -ne "8gb_lite") {
    throw "Unexpected runtime profile: $($runtimeProfile.runtime_profile)"
}
$patchedManifest = Get-Content -LiteralPath (Join-Path $testRoot "package.integrity.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$patchedManifest.patched_by -ne "PRISM-H3-FRONTEND-2026-08-08-v08") {
    throw "Patch identity was not recorded."
}
if (-not (Test-Path -LiteralPath (Join-Path $testRoot "FRONTEND_UPDATE_RECEIPT_0.4.14.json") -PathType Leaf)) {
    throw "Update receipt is missing."
}
$modelHashAfter = (Get-FileHash -LiteralPath $modelPath -Algorithm SHA256).Hash
if ($modelHashBefore -ne $modelHashAfter) { throw "Model fixture changed during update." }

$rollbackRoot = Join-Path $testParent "frontend-update-v08-8gb-rollback"
if (Test-Path -LiteralPath $rollbackRoot -PathType Container) {
    [IO.Directory]::Delete($rollbackRoot, $true)
}
$rollbackFrontend = Join-Path $rollbackRoot "payload\PRISM-H3-Console"
[IO.Directory]::CreateDirectory($rollbackFrontend) | Out-Null
[IO.File]::WriteAllText((Join-Path $rollbackFrontend "legacy.txt"), "legacy rollback marker", [Text.Encoding]::ASCII)
$rollbackProfile = [pscustomobject][ordered]@{
    schema_version = 1
    bundle_key = "8gb_lite"
    bundle_id = "H3-8GB-LITE"
    frontend_version = "0.4.10"
}
[IO.File]::WriteAllText(
    (Join-Path $rollbackRoot "payload\package.profile.json"),
    ($rollbackProfile | ConvertTo-Json -Depth 4) + [Environment]::NewLine,
    (New-Object Text.UTF8Encoding($false))
)
$rollbackEntries = @(Get-ChildItem -LiteralPath $rollbackRoot -Recurse -File -Force | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($rollbackRoot.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
} | Sort-Object relative_path)
$rollbackManifest = [pscustomobject][ordered]@{
    schema_version = 1
    bundle_key = "8gb_lite"
    files = $rollbackEntries
}
$rollbackManifestPath = Join-Path $rollbackRoot "package.integrity.json"
$rollbackProfilePath = Join-Path $rollbackRoot "payload\package.profile.json"
[IO.File]::WriteAllText(
    $rollbackManifestPath,
    ($rollbackManifest | ConvertTo-Json -Depth 6) + [Environment]::NewLine,
    (New-Object Text.UTF8Encoding($false))
)
$rollbackManifestHashBefore = (Get-FileHash -LiteralPath $rollbackManifestPath -Algorithm SHA256).Hash
$rollbackProfileHashBefore = (Get-FileHash -LiteralPath $rollbackProfilePath -Algorithm SHA256).Hash
$previousErrorAction = $ErrorActionPreference
try {
    $ErrorActionPreference = "Continue"
    $rollbackOutput = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $updater `
        -PatchRoot $patch -PackageRoot $rollbackRoot -NoUi 2>&1 | ForEach-Object { [string]$_ })
    $rollbackExit = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $previousErrorAction
}
if ($rollbackExit -ne 2) {
    throw "Expected updater rollback fixture to fail with exit 2, got $rollbackExit. Output: $($rollbackOutput -join [Environment]::NewLine)"
}
if (-not (Test-Path -LiteralPath (Join-Path $rollbackFrontend "legacy.txt") -PathType Leaf)) {
    throw "Rollback did not restore the previous 8GB frontend."
}
if (Test-Path -LiteralPath (Join-Path $rollbackFrontend "PRISM H3 控制台.exe") -PathType Leaf) {
    throw "Rollback left the failed new frontend active."
}
if ((Get-FileHash -LiteralPath $rollbackManifestPath -Algorithm SHA256).Hash -ne $rollbackManifestHashBefore -or
    (Get-FileHash -LiteralPath $rollbackProfilePath -Algorithm SHA256).Hash -ne $rollbackProfileHashBefore) {
    throw "Rollback did not restore the previous package metadata."
}

[pscustomobject][ordered]@{
    status = "PASS"
    frontend_version = $version
    runtime_profile = [string]$runtimeProfile.runtime_profile
    model_unchanged = $true
    manifest_patch_id = [string]$patchedManifest.patched_by
    backup_created = Test-Path -LiteralPath (Join-Path $testRoot ".prism-h3-update-backup") -PathType Container
    rollback_restored_frontend = $true
    rollback_restored_metadata = $true
} | ConvertTo-Json -Depth 4
