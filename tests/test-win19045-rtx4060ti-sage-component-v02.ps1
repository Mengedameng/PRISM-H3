[CmdletBinding()]
param()

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$delivery = Join-Path $workspace "packaging\deliverables\PRISM-H3_Win19045-6456_RTX4060Ti_SageAttention_2026-08-29_v02_candidate"
$extractCheck = Join-Path $delivery "extract-check"
$manifestPath = Join-Path $extractCheck "PACKAGE_MANIFEST.json"
$sevenZip = Join-Path $extractCheck "tools\7za.exe"
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "Package manifest missing." }
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$manifest.component_id -ne "PRISM-H3-WIN19045-RTX4060TI-SAGE220-KEEP-TRITON371-V02") { throw "Component id mismatch." }
$payload = Join-Path $extractCheck ([string]$manifest.payload_archive.name)
if ((Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash.ToUpperInvariant() -ne [string]$manifest.payload_archive.sha256) { throw "Payload hash mismatch." }

$testRoot = Join-Path $workspace "test-artifacts\win19045-rtx4060ti-sage-component-v02"
$allowed = [IO.Path]::GetFullPath((Join-Path $workspace "test-artifacts")).TrimEnd("\") + "\"
$fullTest = [IO.Path]::GetFullPath($testRoot)
if (-not $fullTest.StartsWith($allowed, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe test root." }
if (Test-Path -LiteralPath $fullTest) { Remove-Item -LiteralPath $fullTest -Recurse -Force }
[IO.Directory]::CreateDirectory($fullTest) | Out-Null
& $sevenZip x "`"$payload`"" "-o`"$fullTest`"" -y | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Payload extraction failed." }

$payloadManifestPath = Join-Path $fullTest "PAYLOAD_MANIFEST.json"
if (-not (Test-Path -LiteralPath $payloadManifestPath -PathType Leaf)) { throw "Payload manifest missing." }
$payloadManifest = Get-Content -LiteralPath $payloadManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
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
    "sageattention-2.2.0+cu128torch2.8.0.dist-info\METADATA"
)) {
    if (-not (Test-Path -LiteralPath (Join-Path $fullTest $required) -PathType Leaf)) { throw "Required component file missing: $required" }
}
if (Test-Path -LiteralPath (Join-Path $fullTest "triton")) { throw "Sage-only payload contains a Triton directory." }
if (Get-ChildItem -LiteralPath $fullTest -Directory -Filter "triton_windows-*.dist-info" -ErrorAction SilentlyContinue) { throw "Sage-only payload contains Triton metadata." }
$core = Get-Content -LiteralPath (Join-Path $fullTest "sageattention\core.py") -Raw -Encoding UTF8
foreach ($needle in @("def get_cuda_arch_versions", 'elif arch == "sm89"')) {
    if ($core -notlike ("*" + $needle + "*")) { throw "Sage core contract missing: $needle" }
}
foreach ($script in @("Apply-PRISMH3-SageComponent.ps1", "Rollback-PRISMH3-SageComponent.ps1")) {
    $tokens = $null
    $errors = $null
    [void][Management.Automation.Language.Parser]::ParseFile((Join-Path $extractCheck $script), [ref]$tokens, [ref]$errors)
    if (@($errors).Count -gt 0) { throw "PowerShell parse failed for $script`: $($errors[0].Message)" }
}

$zip = Get-ChildItem -LiteralPath $delivery -File -Filter "*.zip" | Select-Object -First 1
if ($null -eq $zip) { throw "Delivery ZIP missing." }
$sumLine = Get-Content -LiteralPath (Join-Path $delivery "SHA256SUMS.txt") -Raw -Encoding UTF8
if ($sumLine -notmatch (Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash.ToUpperInvariant()) { throw "Delivery ZIP hash ledger mismatch." }

[pscustomobject][ordered]@{
    status = "PASS"
    payload_files = @($payloadManifest.files).Count
    payload_sha256 = [string]$manifest.payload_archive.sha256
    sm89_binary = "present"
    architecture_api = "present"
    scripts_parse = "passed"
    delivery_zip_hash = "passed"
    target_machine_install = "not_run"
    model_generation_submitted = $false
} | ConvertTo-Json
