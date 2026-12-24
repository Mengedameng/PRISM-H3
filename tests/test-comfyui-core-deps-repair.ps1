[CmdletBinding()]
param(
    [string]$RepairPackageRoot = "E:\ChatGPT\minimax\packaging\comfyui-core-deps-repair-v01\standalone\PRISM-H3_ComfyUI核心依赖修复_2026-08-17_v01",
    [string]$OldPython = "E:\ChatGPT\minimax\packaging\unified-v05-build\staging\runtime\payload\backend\ComfyUI-H3\python_embeded\python.exe",
    [string]$UpdatedRequirements = "E:\ChatGPT\minimax\packaging\unified-v14-build\staging\h3-current-update\payload\backend\ComfyUI-H3\ComfyUI\requirements.txt"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

foreach ($required in @($RepairPackageRoot, $OldPython, $UpdatedRequirements)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required fixture is missing: $required" }
}

$manifestPath = Join-Path $RepairPackageRoot "REPAIR_MANIFEST.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$manifest.repair_id -ne "PRISM-H3-COMFYUI-CORE-DEPS-V01") { throw "Unexpected repair identity." }
foreach ($entry in @($manifest.files)) {
    $path = Join-Path $RepairPackageRoot ([string]$entry.relative_path)
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing repair payload file: $($entry.relative_path)" }
    if ((Get-Item -LiteralPath $path).Length -ne [int64]$entry.size_bytes) { throw "Repair payload size mismatch: $($entry.relative_path)" }
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne [string]$entry.sha256) { throw "Repair payload hash mismatch: $($entry.relative_path)" }
}

$requirements = Get-Content -LiteralPath $UpdatedRequirements -Encoding UTF8
foreach ($pin in @("comfyui-frontend-package==1.48.7", "comfyui-workflow-templates==0.11.37")) {
    if ($requirements -notcontains $pin) { throw "Updated requirements pin is missing: $pin" }
}

$payload = Join-Path $RepairPackageRoot "payload"
$escapedPayload = ([IO.Path]::GetFullPath($payload)).Replace("'", "''")
$verification = @"
import sys
import importlib.metadata as metadata
sys.path.insert(0, r'''$escapedPayload''')
expected = {
    'comfyui-frontend-package': '1.48.7',
    'comfyui-workflow-templates': '0.11.37',
    'comfyui-workflow-templates-core': '0.3.302',
    'comfyui-workflow-templates-json': '0.1.37',
    'comfyui-workflow-templates-media-assets-01': '0.1.24',
    'comfyui-workflow-templates-media-api': '0.3.84',
    'comfyui-workflow-templates-media-video': '0.3.101',
    'comfyui-workflow-templates-media-image': '0.3.160',
    'comfyui-workflow-templates-media-other': '0.3.229',
}
for name, version in expected.items():
    actual = metadata.version(name)
    print(f'{name}={actual}')
    assert actual == version, (name, actual, version)
import comfyui_frontend_package
import comfyui_workflow_templates
import comfyui_workflow_templates_core
import comfyui_workflow_templates_json
import comfyui_workflow_templates_media_assets_01
print('PRISM_H3_COMFYUI_CORE_DEPS_REPAIR_OK')
"@
$output = @(& $OldPython -c $verification 2>&1 | ForEach-Object { [string]$_ })
if ($LASTEXITCODE -ne 0 -or ($output -join "`n") -notmatch "PRISM_H3_COMFYUI_CORE_DEPS_REPAIR_OK") {
    throw "Repair payload verification failed: $($output -join ' | ')"
}

$repairScript = Get-Content -LiteralPath (Join-Path $RepairPackageRoot "PRISM-H3-Repair-ComfyUICoreDeps.ps1") -Raw -Encoding UTF8
foreach ($requiredText in @(
    "Test-BackendRunning",
    ".prism-h3-repair-backup",
    "Assert-PayloadIntegrity",
    "PRISM_H3_COMFYUI_CORE_DEPS_REPAIR_OK",
    "runtime-python-deps-comfyui-core-20260817.receipt.json",
    "Remove-Item -LiteralPath `$target -Recurse -Force"
)) {
    if (-not $repairScript.Contains($requiredText)) { throw "Repair script safety contract missing: $requiredText" }
}

[pscustomobject][ordered]@{
    status = "passed"
    manifest_files = @($manifest.files).Count
    dependency_verification = ($output -join " | ")
    rollback_contract = "present"
} | ConvertTo-Json -Depth 5
