[CmdletBinding()]
param(
    [string]$RepairPackageRoot = "E:\ChatGPT\minimax\packaging\runtime-python-deps-comfy-kitchen-028-v01\standalone\PRISM-H3_ComfyKitchen-0.2.28_快速修复_2026-08-14_v01",
    [string]$OldPython = "E:\ChatGPT\minimax\packaging\unified-v05-build\staging\runtime\payload\backend\ComfyUI-H3\python_embeded\python.exe",
    [string]$NewComfyRoot = "E:\ChatGPT\minimax\packaging\unified-v14-build\staging\h3-current-update\payload\backend\ComfyUI-H3\ComfyUI",
    [string]$ExpectedRepairId = "PRISM-H3-COMFY-KITCHEN-0.2.28-V01"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

foreach ($required in @($RepairPackageRoot, $OldPython, $NewComfyRoot)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required fixture is missing: $required" }
}

$manifestPath = Join-Path $RepairPackageRoot "REPAIR_MANIFEST.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$manifest.repair_id -ne $ExpectedRepairId) { throw "Unexpected repair identity." }
foreach ($entry in @($manifest.files)) {
    $path = Join-Path $RepairPackageRoot ([string]$entry.relative_path)
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing repair payload file: $($entry.relative_path)" }
    if ((Get-Item -LiteralPath $path).Length -ne [int64]$entry.size_bytes) { throw "Repair payload size mismatch: $($entry.relative_path)" }
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne [string]$entry.sha256) { throw "Repair payload hash mismatch: $($entry.relative_path)" }
}

$escapedComfyRoot = ([IO.Path]::GetFullPath($NewComfyRoot)).Replace("'", "''")
$beforeCode = @"
import sys
sys.path.insert(0, r'''$escapedComfyRoot''')
import comfy.quant_ops as quant_ops
layout = quant_ops.get_layout_class('TensorWiseINT8Layout')
print(f'CK_AVAILABLE={quant_ops._CK_AVAILABLE}')
print(f'INT8_LAYOUT={layout}')
assert quant_ops._CK_AVAILABLE is False
assert layout is None
"@
$previousErrorAction = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$beforeOutput = @(& $OldPython -c $beforeCode 2>&1 | ForEach-Object { [string]$_ })
$ErrorActionPreference = $previousErrorAction
if ($LASTEXITCODE -ne 0) { throw "Old-runtime reproduction failed unexpectedly: $($beforeOutput -join ' | ')" }

$payload = Join-Path $RepairPackageRoot "payload"
$escapedPayload = ([IO.Path]::GetFullPath($payload)).Replace("'", "''")
$afterCode = @"
import sys
import importlib.metadata as metadata
sys.path.insert(0, r'''$escapedPayload''')
sys.path.insert(1, r'''$escapedComfyRoot''')
from comfy_kitchen.tensor import AsymW4A8Int8Layout, get_layout_class
import comfy.quant_ops as quant_ops
layout = get_layout_class('TensorWiseINT8Layout')
version = metadata.version('comfy-kitchen')
print(f'VERSION={version}')
print(f'CK_AVAILABLE={quant_ops._CK_AVAILABLE}')
print(f'INT8_LAYOUT={layout}')
assert metadata.version('comfy-kitchen') == '0.2.28'
assert quant_ops._CK_AVAILABLE is True
assert layout is not None and hasattr(layout, 'Params')
assert hasattr(AsymW4A8Int8Layout, 'Params')
"@
$ErrorActionPreference = "Continue"
$afterOutput = @(& $OldPython -c $afterCode 2>&1 | ForEach-Object { [string]$_ })
$ErrorActionPreference = $previousErrorAction
if ($LASTEXITCODE -ne 0) { throw "Patched-runtime verification failed: $($afterOutput -join ' | ')" }

$repairScript = Get-Content -LiteralPath (Join-Path $RepairPackageRoot "PRISM-H3-Repair-ComfyKitchen.ps1") -Raw -Encoding UTF8
foreach ($requiredText in @(
    "Test-BackendRunning",
    ".prism-h3-repair-backup",
    "Assert-PayloadIntegrity",
    "PRISM_H3_COMFY_KITCHEN_REPAIR_OK",
    "Remove-Item -LiteralPath `$targetPackage",
    'Move-Item -LiteralPath (Join-Path $backupRoot "comfy_kitchen")'
)) {
    if (-not $repairScript.Contains($requiredText)) { throw "Repair script safety contract missing: $requiredText" }
}

[pscustomobject][ordered]@{
    status = "passed"
    manifest_files = @($manifest.files).Count
    old_runtime_reproduction = ($beforeOutput -join " | ")
    patched_runtime_verification = ($afterOutput -join " | ")
    rollback_contract = "present"
} | ConvertTo-Json -Depth 5
