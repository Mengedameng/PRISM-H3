[CmdletBinding()]
param()

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$allowedParent = Join-Path $workspace "staging-tests"
$testRoot = Join-Path $allowedParent "compat57680-v02-e2e"
if (-not $testRoot.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe test root." }
if (Test-Path -LiteralPath $testRoot) { [IO.Directory]::Delete($testRoot, $true) }
[IO.Directory]::CreateDirectory($testRoot) | Out-Null

$sourceRoot = Join-Path $workspace "packaging\compat57680-v02-zero-stage"
$sourceZero = (Get-ChildItem -LiteralPath $sourceRoot -Directory | Select-Object -First 1).FullName
if ([string]::IsNullOrWhiteSpace($sourceZero)) { throw "Compatibility v02 zero-volume stage is missing." }
$zero = Join-Path $testRoot "zero"
Copy-Item -LiteralPath $sourceZero -Destination $zero -Recurse
$sevenZip = Join-Path $zero "tools\7za.exe"

function Write-Utf8Json {
    param([string]$Path, [object]$Value, [int]$Depth = 10)
    [IO.File]::WriteAllText($Path, ($Value | ConvertTo-Json -Depth $Depth) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
}

$componentStage = Join-Path $testRoot "component-stage"
$componentRoot = Join-Path $testRoot "components"
[IO.Directory]::CreateDirectory($componentStage) | Out-Null
[IO.Directory]::CreateDirectory($componentRoot) | Out-Null
$payloadFiles = [ordered]@{
    "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\triton\compat_v02.py" = "triton-3.4"
    "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\triton_windows-3.4.0.post21.dist-info\METADATA" = "Version: 3.4.0.post21"
    "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\sageattention\compat_v02.py" = "sage-2.2"
    "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\sageattention-2.2.0+cu128torch2.8.0.dist-info\METADATA" = "Version: 2.2.0"
    "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-KJNodes\nodes\ltxv_nodes.py" = "MiniMaxH3MemoryEfficientSageAttentionPatch"
    "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-Spectrum-MiniMax-H3\nodes.py" = "SpectrumApplyMiniMaxH3"
    "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-MiniMax-H3-Turbo\__init__.py" = "MiniMaxH3TurboSampler"
    "payload\backend\ComfyUI-H3\ComfyUI\models\loras\minimax_h3_turbo_4step_ema_ckpt850.safetensors" = "turbo-lora"
}
foreach ($relative in $payloadFiles.Keys) {
    $path = Join-Path $componentStage $relative
    [IO.Directory]::CreateDirectory((Split-Path -Parent $path)) | Out-Null
    [IO.File]::WriteAllText($path, [string]$payloadFiles[$relative], [Text.Encoding]::ASCII)
}
$entries = @(Get-ChildItem -LiteralPath $componentStage -Recurse -File | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($componentStage.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
} | Sort-Object relative_path)
Write-Utf8Json -Path (Join-Path $componentStage "COMPONENT_PAYLOAD_MANIFEST.json") -Value ([pscustomobject][ordered]@{
    schema_version = 1
    component_id = "unified-acceleration-h3-compat576-cu129-torch280"
    component_version = "fixture-v02"
    files = $entries
})
$archiveName = "PRISM-H3_Compat57680-Acceleration-H3-CUDA12-Torch280_2026-08-10_v02_test.7z"
$archive = Join-Path $componentRoot $archiveName
& $sevenZip a -t7z $archive (Join-Path $componentStage "*") -mx=0 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Fixture acceleration archive failed." }
$archiveFile = Get-Item -LiteralPath $archive

Write-Utf8Json -Path (Join-Path $zero "COMPONENT_CATALOG.json") -Value ([pscustomobject][ordered]@{
    schema_version = 1
    catalog_id = "PRISM-H3-COMPAT57680-v02-FIXTURE"
    frontend_version = "0.4.20"
    components = @([pscustomobject][ordered]@{
        id = "acceleration-h3"
        payload_id = "unified-acceleration-h3-compat576-cu129-torch280"
        display_name = "compat acceleration fixture"
        required = $false
        default_8gb = $true
        default_12gb = $true
        installed_bytes = [int64](($entries | Measure-Object size_bytes -Sum).Sum)
        archive_first = $archiveName
        files = @([pscustomobject][ordered]@{
            name = $archiveName
            bytes = [int64]$archiveFile.Length
            sha256 = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
        })
    })
})

$target = Join-Path $testRoot "installed\PRISM-H3-Compat57680"
$runtimeRoot = Join-Path $target "payload\backend\ComfyUI-H3"
$sitePackages = Join-Path $runtimeRoot "python_embeded\Lib\site-packages"
foreach ($path in @(
    (Join-Path $runtimeRoot "python_embeded\python.exe"),
    (Join-Path $runtimeRoot "ComfyUI\main.py"),
    (Join-Path $sitePackages "triton\old_371.py"),
    (Join-Path $sitePackages "triton_windows-3.7.1.post27.dist-info\METADATA"),
    (Join-Path $sitePackages "sageattention\old_cuda13.py"),
    (Join-Path $sitePackages "sageattention-2.2.0+cu130torch2.10.dist-info\METADATA")
)) {
    [IO.Directory]::CreateDirectory((Split-Path -Parent $path)) | Out-Null
    [IO.File]::WriteAllText($path, "old", [Text.Encoding]::ASCII)
}

$facts = Join-Path $testRoot "facts.json"
Write-Utf8Json -Path $facts -Value ([pscustomobject]@{ ram_gib = 64; vram_gib = 32 })
$shortcut = Join-Path $testRoot "shortcuts"
$installer = Join-Path $zero "PRISM-H3-Unified-Install.ps1"
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -Preset 12gb -Acceleration yes -RtxSuperResolution no -Ref2VA no -ComponentRoot $componentRoot -InstallRoot $target -SkipHardwareCheck -HardwareFactsPath $facts -ShortcutRoot $shortcut
if ($LASTEXITCODE -ne 0) { throw "Compatibility v02 fixture update failed: $LASTEXITCODE" }

foreach ($required in @(
    (Join-Path $sitePackages "triton\compat_v02.py"),
    (Join-Path $sitePackages "sageattention\compat_v02.py"),
    (Join-Path $runtimeRoot "ComfyUI\custom_nodes\ComfyUI-KJNodes\nodes\ltxv_nodes.py"),
    (Join-Path $runtimeRoot "ComfyUI\custom_nodes\ComfyUI-Spectrum-MiniMax-H3\nodes.py"),
    (Join-Path $runtimeRoot "ComfyUI\custom_nodes\ComfyUI-MiniMax-H3-Turbo\__init__.py"),
    (Join-Path $runtimeRoot "ComfyUI\models\loras\minimax_h3_turbo_4step_ema_ckpt850.safetensors")
)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Updated acceleration file is missing: $required" }
}
if (Test-Path -LiteralPath (Join-Path $sitePackages "triton\old_371.py")) { throw "Old Triton package was not moved before overlay extraction." }
if (Test-Path -LiteralPath (Join-Path $sitePackages "sageattention\old_cuda13.py")) { throw "Old SageAttention package was not moved before overlay extraction." }

$receiptPath = Join-Path $target ".prism-h3-components\acceleration-h3.receipt.json"
$receipt = Get-Content -LiteralPath $receiptPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$receipt.payload_id -ne "unified-acceleration-h3-compat576-cu129-torch280") { throw "Acceleration receipt payload mismatch." }
if ([string]::IsNullOrWhiteSpace([string]$receipt.compatibility_backup) -or -not (Test-Path -LiteralPath ([string]$receipt.compatibility_backup))) {
    throw "Compatibility backup was not recorded or preserved."
}
$backup = [string]$receipt.compatibility_backup
foreach ($old in @("triton\old_371.py", "sageattention\old_cuda13.py")) {
    if (-not (Test-Path -LiteralPath (Join-Path $backup $old) -PathType Leaf)) { throw "Backed-up conflict is missing: $old" }
}

$receiptHash = (Get-FileHash -LiteralPath $receiptPath -Algorithm SHA256).Hash
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -Preset 12gb -Acceleration yes -RtxSuperResolution no -Ref2VA no -ComponentRoot $componentRoot -InstallRoot $target -SkipHardwareCheck -HardwareFactsPath $facts -ShortcutRoot $shortcut
if ($LASTEXITCODE -ne 0) { throw "Compatibility v02 repeat fixture update failed: $LASTEXITCODE" }
if ((Get-FileHash -LiteralPath $receiptPath -Algorithm SHA256).Hash -ne $receiptHash) { throw "Repeat update rewrote an unchanged acceleration receipt." }

[pscustomobject][ordered]@{
    status = "PASS"
    base_runtime_reused = "passed"
    old_triton_and_sage_backed_up = "passed"
    compatible_acceleration_overlay = "passed"
    four_feature_assets = "passed"
    repeat_install_skip = "passed"
    target_generation = "not_run"
} | ConvertTo-Json
