[CmdletBinding()]
param([Parameter(Mandatory = $true)] [string]$InstallerPath)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$fixture = Join-Path $workspace "test-artifacts\win19045-rtx4060ti-complete-install-resume-v01-engine-pass"
if (Test-Path -LiteralPath $fixture) { throw "Focused fixture already exists: $fixture" }
[IO.Directory]::CreateDirectory($fixture) | Out-Null

function Write-TestFile {
    param([string]$Path, [string]$Text)
    [IO.Directory]::CreateDirectory((Split-Path -Parent $Path)) | Out-Null
    [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding($false)))
}

$payload = Join-Path $fixture "payload"
$backend = Join-Path $payload "backend\ComfyUI-H3"
$runtime = Join-Path $backend "python_embeded"
$sitePackages = Join-Path $runtime "Lib\site-packages"
$packageRoot = Split-Path -Parent $InstallerPath
$tool = Join-Path $packageRoot "tools\7za.exe"
$python = Join-Path $runtime "python.exe"
$c10 = Join-Path $sitePackages "torch\lib\c10.dll"
$frontendExe = Join-Path $payload "PRISM-H3-Console\PRISM H3 Fixture.exe"
foreach ($destination in @($python, $c10, $frontendExe)) {
    [IO.Directory]::CreateDirectory((Split-Path -Parent $destination)) | Out-Null
    Copy-Item -LiteralPath $tool -Destination $destination
}

$functorch = Join-Path $sitePackages "functorch\dim\__init__.py"
Write-TestFile -Path $functorch -Text "torch-2.8-current-runtime"
$currentFrontendAsset = Join-Path $sitePackages "comfyui_frontend_package\static\assets\AboutPanel-current.js"
Write-TestFile -Path $currentFrontendAsset -Text "current-frontend-asset"
$main = Join-Path $backend "ComfyUI\main.py"
$launcher = Join-Path $backend "run_h3_conservative.bat"
Write-TestFile -Path $main -Text "print('fixture')"
Write-TestFile -Path $launcher -Text "@echo off"

$receiptRoot = Join-Path $fixture ".prism-h3-components"
[IO.Directory]::CreateDirectory($receiptRoot) | Out-Null
$receipt = [pscustomobject][ordered]@{
    schema_version = 1
    repair_id = "PRISM-H3-WIN19045-RTX4060TI-TORCH280-COREDEPS-ONESHOT-V01"
    status = "applied_runtime_verified"
    torch = "2.8.0+cu129"
    cuda_runtime = "12.9"
    python_sha256 = (Get-FileHash -LiteralPath $python -Algorithm SHA256).Hash
    c10_sha256 = (Get-FileHash -LiteralPath $c10 -Algorithm SHA256).Hash
}
[IO.File]::WriteAllText((Join-Path $receiptRoot "win19045-rtx4060ti-torch280-oneshot.receipt.json"), ($receipt | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding($false)))

$oldFunctorch = "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\functorch\dim\__init__.py"
$oldFrontend = "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\comfyui_frontend_package\static\assets\AboutPanel-1IK2G3kD.js"
$componentManifest = [pscustomobject][ordered]@{
    component_id = "fixture-runtime"
    files = @(
        [pscustomobject][ordered]@{ relative_path = $oldFunctorch; size_bytes = 1; sha256 = ("0" * 64) },
        [pscustomobject][ordered]@{ relative_path = $oldFrontend; size_bytes = 1; sha256 = ("1" * 64) },
        [pscustomobject][ordered]@{ relative_path = "payload\backend\ComfyUI-H3\ComfyUI\main.py"; size_bytes = (Get-Item -LiteralPath $main).Length; sha256 = (Get-FileHash -LiteralPath $main -Algorithm SHA256).Hash }
    )
}
[IO.File]::WriteAllText((Join-Path $receiptRoot "fixture-runtime.manifest.json"), ($componentManifest | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding($false)))

$tokens = $null
$parseErrors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($InstallerPath, [ref]$tokens, [ref]$parseErrors)
if (@($parseErrors).Count -ne 0) { throw "Candidate installer parse failed." }
$functions = @($ast.FindAll({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] }, $true) | Sort-Object { $_.Extent.StartOffset })
foreach ($function in $functions) { . ([scriptblock]::Create($function.Extent.Text)) }
$script:Catalog = [pscustomobject]@{ catalog_id = "PRISM-H3-WIN19045-FIXTURE" }
$script:FrontendVersion = "fixture"
$selected = @([pscustomobject]@{ id = "fixture-runtime" })
$facts = [pscustomobject]@{ ram_gib = 16.0; vram_gib = 8.0 }
Write-PackageMetadata -Target $fixture -Bundle "8gb_lite" -RuntimeProfile "8gb_lite" -SelectedComponents $selected -Facts $facts

$integrityPath = Join-Path $fixture "package.integrity.json"
$integrity = Get-Content -LiteralPath $integrityPath -Raw | ConvertFrom-Json
$functorchEntries = @($integrity.files | Where-Object { [string]$_.relative_path -eq $oldFunctorch })
if ($functorchEntries.Count -ne 1) { throw "Current functorch entry was not rebuilt exactly once." }
if ([int64]$functorchEntries[0].size_bytes -ne (Get-Item -LiteralPath $functorch).Length) { throw "Current functorch size was not rebuilt." }
if ([string]$functorchEntries[0].sha256 -ne (Get-FileHash -LiteralPath $functorch -Algorithm SHA256).Hash) { throw "Current functorch hash was not rebuilt." }
if (@($integrity.files | Where-Object { [string]$_.relative_path -eq $oldFrontend }).Count -ne 0) { throw "Missing legacy AboutPanel asset survived reconciliation." }
$currentFrontendRelative = $currentFrontendAsset.Substring($fixture.Length + 1)
if (@($integrity.files | Where-Object { [string]$_.relative_path -eq $currentFrontendRelative }).Count -ne 1) { throw "Current frontend asset was not included." }

$engine = Join-Path $packageRoot "installer\PRISM-H3-InstallEngine.ps1"
$report = Join-Path (Split-Path -Parent $fixture) "win19045-rtx4060ti-complete-install-resume-v01-final-engine-report.json"
if (Test-Path -LiteralPath $report) { throw "Focused report already exists: $report" }
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $engine -PackageRoot $fixture -InstallRoot $payload -Mode Apply -IntegrityMode Full -DeploymentMode InPlace -ShortcutMode None -ReportPath $report | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Final in-place engine failed: $LASTEXITCODE" }
$engineReport = Get-Content -LiteralPath $report -Raw | ConvertFrom-Json
if ([string]$engineReport.status -ne "installed" -or [int]$engineReport.exit_code -ne 0) { throw "Final engine did not return installed / 0." }

[pscustomobject][ordered]@{
    installer_parse = "PASS"
    win19045_v01_receipt = "PASS"
    full_python_embedded_rebuilt = "PASS"
    stale_functorch_replaced = "PASS"
    legacy_about_panel_removed = "PASS"
    current_frontend_asset_included = "PASS"
    final_engine_status = [string]$engineReport.status
    final_engine_exit_code = [int]$engineReport.exit_code
    integrity_files = [int]$integrity.file_count
} | ConvertTo-Json -Depth 4
