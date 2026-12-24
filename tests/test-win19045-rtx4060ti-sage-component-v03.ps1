[CmdletBinding()]
param()

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$delivery = Join-Path $workspace "packaging\deliverables\PRISM-H3_Win19045-6456_RTX4060Ti_SageAttention_2026-08-29_v03_candidate"
$extractCheck = Join-Path $delivery "extract-check"
$manifestPath = Join-Path $extractCheck "PACKAGE_MANIFEST.json"
$sevenZip = Join-Path $extractCheck "tools\7za.exe"
$componentId = "PRISM-H3-WIN19045-RTX4060TI-SAGE220-TRITON340-VCREDIST-V03"

if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "Package manifest missing." }
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$manifest.component_id -ne $componentId) { throw "Component id mismatch." }
if ([string]$manifest.vcredist.official_url -ne "https://aka.ms/vc14/vc_redist.x64.exe") { throw "Official vcredist URL mismatch." }
if ([bool]$manifest.vcredist.bundled) { throw "The Microsoft redistributable must not be bundled." }
$payload = Join-Path $extractCheck ([string]$manifest.payload_archive.name)
if ((Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash.ToUpperInvariant() -ne [string]$manifest.payload_archive.sha256) { throw "Payload hash mismatch." }

$testRoot = Join-Path $workspace "test-artifacts\win19045-rtx4060ti-sage-component-v03"
$allowed = [IO.Path]::GetFullPath((Join-Path $workspace "test-artifacts")).TrimEnd("\") + "\"
$fullTest = [IO.Path]::GetFullPath($testRoot)
if (-not $fullTest.StartsWith($allowed, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe test root." }
if (Test-Path -LiteralPath $fullTest) { Remove-Item -LiteralPath $fullTest -Recurse -Force }
[IO.Directory]::CreateDirectory($fullTest) | Out-Null
& $sevenZip x $payload ("-o" + $fullTest) -y | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Payload extraction failed." }

$payloadManifestPath = Join-Path $fullTest "PAYLOAD_MANIFEST.json"
if (-not (Test-Path -LiteralPath $payloadManifestPath -PathType Leaf)) { throw "Payload manifest missing." }
$payloadManifest = Get-Content -LiteralPath $payloadManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$payloadManifest.component_id -ne $componentId) { throw "Payload component id mismatch." }
foreach ($entry in @($payloadManifest.files)) {
    $path = Join-Path $fullTest ([string]$entry.relative_path)
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Payload file missing: $($entry.relative_path)" }
    if ([int64](Get-Item -LiteralPath $path).Length -ne [int64]$entry.size_bytes) { throw "Payload size mismatch: $($entry.relative_path)" }
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToUpperInvariant() -ne [string]$entry.sha256) { throw "Payload hash mismatch: $($entry.relative_path)" }
}
foreach ($required in @(
    "sageattention\core.py",
    "sageattention\_fused.cp313-win_amd64.pyd",
    "sageattention\_qattn_sm89.cp313-win_amd64.pyd",
    "sageattention-2.2.0+cu128torch2.8.0.dist-info\METADATA",
    "triton\_C\libtriton.pyd",
    "triton_windows-3.4.0.post21.dist-info\METADATA"
)) {
    if (-not (Test-Path -LiteralPath (Join-Path $fullTest $required) -PathType Leaf)) { throw "Required component file missing: $required" }
}

$applyPath = Join-Path $extractCheck "Apply-PRISMH3-SageComponent.ps1"
$rollbackPath = Join-Path $extractCheck "Rollback-PRISMH3-SageComponent.ps1"
foreach ($script in @($applyPath, $rollbackPath)) {
    $tokens = $null
    $errors = $null
    [void][Management.Automation.Language.Parser]::ParseFile($script, [ref]$tokens, [ref]$errors)
    if (@($errors).Count -gt 0) { throw "PowerShell parse failed for $script`: $($errors[0].Message)" }
}
$apply = Get-Content -LiteralPath $applyPath -Raw -Encoding UTF8
foreach ($needle in @(
    "14.42.34438.0",
    "Get-AuthenticodeSignature",
    "https://aka.ms/vc14/vc_redist.x64.exe",
    "Backup-AndDeployAppLocalVCRuntime",
    "automatic_rollback=pass",
    "PRISM_H3_WIN19045_RTX4060TI_SAGE_VCREDIST_OK",
    "model_generation_submitted=false"
)) {
    if ($apply -notlike ("*" + $needle + "*")) { throw "Apply contract missing: $needle" }
}
$rollback = Get-Content -LiteralPath $rollbackPath -Raw -Encoding UTF8
foreach ($needle in @("app_local_vc_deployed", "site-packages", "rolled_back")) {
    if ($rollback -notlike ("*" + $needle + "*")) { throw "Rollback contract missing: $needle" }
}

$zip = Get-ChildItem -LiteralPath $delivery -File -Filter "*.zip" | Select-Object -First 1
if ($null -eq $zip) { throw "Delivery ZIP missing." }
$zipHash = (Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash.ToUpperInvariant()
$sumLine = Get-Content -LiteralPath (Join-Path $delivery "SHA256SUMS.txt") -Raw -Encoding UTF8
if ($sumLine -notmatch $zipHash) { throw "Delivery ZIP hash ledger mismatch." }
& $sevenZip t $zip.FullName | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Delivery ZIP integrity test failed." }

[pscustomobject][ordered]@{
    status = "PASS"
    payload_files = @($payloadManifest.files).Count
    payload_sha256 = [string]$manifest.payload_archive.sha256
    official_vcredist_gate = "official_url_and_signature_check_present"
    app_local_vc_backup_restore = "present"
    sm89_binary = "present"
    scripts_parse = "passed"
    delivery_zip_hash = "passed"
    delivery_zip_test = "passed"
    target_machine_install = "not_run"
    model_generation_submitted = $false
} | ConvertTo-Json
