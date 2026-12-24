[CmdletBinding()]
param()

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$allowedParent = Join-Path $workspace "staging-tests"
$testRoot = Join-Path $allowedParent "unified-v13-e2e"
if (-not $testRoot.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe test root." }
if (Test-Path -LiteralPath $testRoot) { [IO.Directory]::Delete($testRoot, $true) }
[IO.Directory]::CreateDirectory($testRoot) | Out-Null

$sourceZero = Join-Path $workspace "packaging\unified-v13"
$netdiskRoot = Join-Path $testRoot "netdisk"
$currentEntryName = (-join @([char]0x5F53, [char]0x524D, [char]0x5B89, [char]0x88C5, [char]0x5165, [char]0x53E3)) + "_" + (-join @([char]0x66F4, [char]0x65B0))
$reusableComponentsName = -join @([char]0x590D, [char]0x7528, [char]0x7EC4, [char]0x4EF6)
$zero = Join-Path $netdiskRoot ($currentEntryName + "\zero-volume-v13")
$componentsRoot = Join-Path $netdiskRoot $reusableComponentsName
$stages = Join-Path $testRoot "component-stages"
Copy-Item -LiteralPath $sourceZero -Destination $zero -Recurse
[IO.Directory]::CreateDirectory($componentsRoot) | Out-Null
[IO.Directory]::CreateDirectory($stages) | Out-Null
$sevenZip = Join-Path $zero "tools\7za.exe"

function Write-Utf8Json {
    param([string]$Path, [object]$Value, [int]$Depth = 10)
    [IO.File]::WriteAllText($Path, ($Value | ConvertTo-Json -Depth $Depth) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
}

function New-FixtureComponent {
    param(
        [string]$Id,
        [string]$PayloadId,
        [string]$ArchiveBase,
        [hashtable]$PayloadFiles,
        [bool]$Required,
        [bool]$Split,
        [bool]$HashFiles = $true
    )
    $stage = Join-Path $stages $Id
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    foreach ($relative in $PayloadFiles.Keys) {
        $path = Join-Path $stage $relative
        [IO.Directory]::CreateDirectory((Split-Path -Parent $path)) | Out-Null
        [IO.File]::WriteAllText($path, [string]$PayloadFiles[$relative], [Text.Encoding]::ASCII)
    }
    $entries = @(Get-ChildItem -LiteralPath $stage -Recurse -File | ForEach-Object {
        [pscustomobject][ordered]@{
            relative_path = $_.FullName.Substring($stage.Length + 1).Replace("/", "\")
            size_bytes = [int64]$_.Length
            sha256 = $(if ($HashFiles) { (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash } else { "" })
        }
    } | Sort-Object relative_path)
    Write-Utf8Json -Path (Join-Path $stage "COMPONENT_PAYLOAD_MANIFEST.json") -Value ([pscustomobject][ordered]@{
        schema_version = 1
        component_id = $PayloadId
        component_version = "fixture"
        file_count = $entries.Count
        total_bytes = [int64](($entries | Measure-Object size_bytes -Sum).Sum)
        files = $entries
    })
    $archive = Join-Path $componentsRoot $ArchiveBase
    $args = @("a", "-t7z", $archive, (Join-Path $stage "*"), "-mx=0")
    if ($Split) { $args += "-v200k" }
    & $sevenZip @args | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Fixture archive failed: $Id" }
    $archiveFiles = if ($Split) {
        @(Get-ChildItem -LiteralPath $componentsRoot -Filter ((Split-Path -Leaf $archive) + ".???") -File | Sort-Object Name)
    } else { @(Get-Item -LiteralPath $archive) }
    return [pscustomobject][ordered]@{
        id = $Id
        payload_id = $PayloadId
        display_name = $Id
        required = $Required
        default_8gb = $Id -eq "acceleration-h3"
        default_12gb = $Id -in @("acceleration-h3", "ref2va-native")
        installed_bytes = [int64](($entries | Measure-Object size_bytes -Sum).Sum)
        archive_first = $archiveFiles[0].Name
        files = @($archiveFiles | ForEach-Object { [pscustomobject][ordered]@{ name = $_.Name; bytes = [int64]$_.Length; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash } })
    }
}

$componentList = @(
    (New-FixtureComponent -Id "model-fl2va-native" -PayloadId "model-fl2va-native" -ArchiveBase "PRISM-H3_Unified-Model-FL2VA-Native_2026-08-08_v01_candidate.7z" -PayloadFiles @{ "payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\minimax_h3_fl2va_pruned_int8_convrot.safetensors" = "fl2va" } -Required $true -Split $true),
    (New-FixtureComponent -Id "model-text-encoder-nvfp4" -PayloadId "model-text-encoder-nvfp4" -ArchiveBase "PRISM-H3_Unified-Model-TextEncoder-NVFP4_2026-08-08_v01_candidate.7z" -PayloadFiles @{ "payload\backend\ComfyUI-H3\ComfyUI\models\text_encoders\qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors" = "text" } -Required $true -Split $true),
    (New-FixtureComponent -Id "model-video-vae-fp16" -PayloadId "model-video-vae-fp16" -ArchiveBase "PRISM-H3_Unified-Model-VideoVAE-FP16_2026-08-08_v01_candidate.7z" -PayloadFiles @{ "payload\backend\ComfyUI-H3\ComfyUI\models\vae\minimax_h3_video_vae_fp16.safetensors" = "video" } -Required $true -Split $true),
    (New-FixtureComponent -Id "model-audio-vae-fp32" -PayloadId "model-audio-vae-fp32" -ArchiveBase "PRISM-H3_Unified-Model-AudioVAE-FP32_2026-08-08_v01_candidate.7z" -PayloadFiles @{ "payload\backend\ComfyUI-H3\ComfyUI\models\vae\minimax_h3_audio_vae_fp32.safetensors" = "audio" } -Required $true -Split $true),
    (New-FixtureComponent -Id "runtime-win-cuda13" -PayloadId "unified-runtime-win-cuda13-torch210" -ArchiveBase "PRISM-H3_Unified-Runtime-Win-CUDA13_2026-08-08_v01_candidate.7z" -PayloadFiles @{ "payload\backend\ComfyUI-H3\python_embeded\python.exe" = "python"; "payload\backend\ComfyUI-H3\ComfyUI\main.py" = "main" } -Required $true -Split $false -HashFiles $false),
    (New-FixtureComponent -Id "acceleration-h3" -PayloadId "unified-acceleration-h3" -ArchiveBase "PRISM-H3_Unified-Acceleration-H3_2026-08-08_v01_candidate.7z" -PayloadFiles @{ "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-KJNodes\nodes\ltxv_nodes.py" = "sage"; "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-Spectrum-MiniMax-H3\nodes.py" = "spectrum"; "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-MiniMax-H3-Turbo\__init__.py" = "turbo" } -Required $false -Split $false),
    (New-FixtureComponent -Id "rtx-super-resolution" -PayloadId "unified-rtx-super-resolution" -ArchiveBase "PRISM-H3_Unified-RTX-SuperResolution_2026-08-09_v01_candidate.7z" -PayloadFiles @{ "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Nvidia_RTX_Nodes_ComfyUI\__init__.py" = "RTXVideoSuperResolution"; "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\nvvfx\__init__.py" = "nvvfx"; "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\nvidia_vfx-0.1.0.1.dist-info\METADATA" = "Version: 0.1.0.1" } -Required $false -Split $false),
    (New-FixtureComponent -Id "ref2va-native" -PayloadId "unified-ref2va-native" -ArchiveBase "PRISM-H3_Unified-Ref2VA-Native_2026-08-08_v01_candidate.7z" -PayloadFiles @{ "payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\minimax_h3_ref2va_pruned_int8_convrot.safetensors" = "ref" } -Required $false -Split $true)
)
Write-Utf8Json -Path (Join-Path $zero "COMPONENT_CATALOG.json") -Value ([pscustomobject][ordered]@{
    schema_version = 1
    catalog_id = "PRISM-H3-UNIFIED-FIXTURE-v13"
    frontend_version = "0.4.22"
    components = $componentList
})

$facts8 = Join-Path $testRoot "facts8.json"
$facts8Ram16 = Join-Path $testRoot "facts8-15.81ram.json"
$facts8RamUnder15 = Join-Path $testRoot "facts8-14.99ram.json"
$facts12Ram16 = Join-Path $testRoot "facts12-15.81ram.json"
$facts12 = Join-Path $testRoot "facts12.json"
$facts12InPlace = Join-Path $testRoot "facts12-in-place-61.95gib.json"
Write-Utf8Json -Path $facts8 -Value ([pscustomobject]@{ ram_gib = 32; vram_gib = 8 })
$facts8Template = Get-Content -LiteralPath (Join-Path $workspace "packaging\installer\fixtures\pass-8gb.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$facts8Template.ram_gib = 15.81
Write-Utf8Json -Path $facts8Ram16 -Value $facts8Template
$facts8Template.ram_gib = 14.99
Write-Utf8Json -Path $facts8RamUnder15 -Value $facts8Template
$facts12Template = Get-Content -LiteralPath (Join-Path $workspace "packaging\installer\fixtures\pass-12gb.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$facts12Template.ram_gib = 15.81
Write-Utf8Json -Path $facts12Ram16 -Value $facts12Template
Write-Utf8Json -Path $facts12 -Value ([pscustomobject]@{ ram_gib = 32; vram_gib = 12 })
Write-Utf8Json -Path $facts12InPlace -Value ([pscustomobject][ordered]@{
    is_windows = $true
    is_64bit = $true
    os_caption = "Microsoft Windows 11 Pro"
    os_version = "10.0.26200"
    cpu_architecture = "x64"
    cpu_name = "Fixture CPU"
    cpu_logical_processors = 16
    gpu_vendor = "NVIDIA"
    gpu_name = "NVIDIA GeForce RTX 5070 Ti"
    vram_gib = 15.92
    driver_version = "610.88"
    ram_gib = 31.1
    pagefile_gib = 64
    automatic_managed_pagefile = $false
    install_root = "E:\PRISM"
    install_drive = "E:"
    install_free_gib = 61.95
    filesystem = "NTFS"
    drive_type = "fixed"
    system_drive = "C:"
    target_exists = $true
    target_nonempty = $true
    port_8188_in_use = $false
})
$installer = Join-Path $zero "PRISM-H3-Unified-Install.ps1"
$preflight = Join-Path $zero "installer\PRISM-H3-Preflight.ps1"
$uxText = Get-Content -LiteralPath (Join-Path $zero "INSTALL_UI.zh-CN.json") -Raw -Encoding UTF8 | ConvertFrom-Json

function Invoke-PreflightAssertion {
    param([string]$Bundle, [string]$Facts, [int]$ExpectedExit, [string]$ExpectedStatus, [string]$ExpectedRamState)
    $output = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $preflight -Bundle $Bundle -FactsPath $Facts -HardwareOnly -JsonOnly)
    $actualExit = $LASTEXITCODE
    $report = ($output -join [Environment]::NewLine) | ConvertFrom-Json
    $ramCheck = @($report.checks | Where-Object { $_.id -eq "memory.ram" })[0]
    if ($actualExit -ne $ExpectedExit -or [string]$report.status -ne $ExpectedStatus -or [string]$ramCheck.state -ne $ExpectedRamState) {
        throw "Unexpected RAM preflight result: $Bundle / exit=$actualExit / status=$($report.status) / ram=$($ramCheck.state)"
    }
}

Invoke-PreflightAssertion -Bundle "8gb_lite" -Facts $facts8Ram16 -ExpectedExit 0 -ExpectedStatus "warning" -ExpectedRamState "warn"
Invoke-PreflightAssertion -Bundle "8gb_lite" -Facts $facts8RamUnder15 -ExpectedExit 2 -ExpectedStatus "blocked" -ExpectedRamState "fail"
Invoke-PreflightAssertion -Bundle "12gb_plus_full" -Facts $facts12Ram16 -ExpectedExit 2 -ExpectedStatus "blocked" -ExpectedRamState "fail"

function Invoke-TestInstall {
    param([string]$Preset, [string]$Facts, [string]$Target, [string]$Ref, [string]$Shortcut, [string]$Rtx = "yes", [string]$Components = $componentsRoot)
    & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -Preset $Preset -Acceleration yes -RtxSuperResolution $Rtx -Ref2VA $Ref -ComponentRoot $Components -InstallRoot $Target -SkipHardwareCheck -HardwareFactsPath $Facts -ShortcutRoot $Shortcut
    if ($LASTEXITCODE -ne 0) { throw "Unified fixture install failed: $Preset / $LASTEXITCODE" }
}

# Simulate the public netdisk layout exactly. No ComponentRoot is supplied here.
$autoInstall = Join-Path $testRoot "installed\PRISM-H3-Unified-AutoComponents"
$autoShortcut = Join-Path $testRoot "shortcuts-auto-components"
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -Preset "8gb" -Acceleration yes -RtxSuperResolution yes -Ref2VA no -InstallRoot $autoInstall -SkipHardwareCheck -HardwareFactsPath $facts8 -ShortcutRoot $autoShortcut
if ($LASTEXITCODE -ne 0) { throw "Unified v13 did not auto-discover the sibling 复用组件 directory." }
if (-not (Test-Path -LiteralPath (Join-Path $autoInstall "UNIFIED_INSTALL_RECEIPT_v13.json"))) { throw "Auto-discovery install receipt missing." }

$install8 = Join-Path $testRoot "installed\PRISM-H3-Unified-8GB"
$shortcut8 = Join-Path $testRoot "shortcuts8"
Invoke-TestInstall -Preset "8gb" -Facts $facts8 -Target $install8 -Ref "no" -Shortcut $shortcut8
$accelReceipt = Join-Path $install8 ".prism-h3-components\acceleration-h3.receipt.json"
$accelReceiptHash = (Get-FileHash -LiteralPath $accelReceipt -Algorithm SHA256).Hash
Invoke-TestInstall -Preset "8gb" -Facts $facts8 -Target $install8 -Ref "no" -Shortcut $shortcut8
if ((Get-FileHash -LiteralPath $accelReceipt -Algorithm SHA256).Hash -ne $accelReceiptHash) { throw "Resume unexpectedly rewrote unchanged acceleration receipt." }

$receipt8 = Get-Content -LiteralPath (Join-Path $install8 "UNIFIED_INSTALL_RECEIPT_v13.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$receipt8.runtime_profile -ne "8gb_lite" -or [bool]$receipt8.ref2va) { throw "Unexpected 8GB preset result." }
if (-not [bool]$receipt8.rtx_super_resolution) { throw "8GB RTX option was not recorded." }
if (-not (Test-Path -LiteralPath (Join-Path $install8 "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-KJNodes\nodes\ltxv_nodes.py"))) { throw "8GB acceleration node missing." }
if (-not (Test-Path -LiteralPath (Join-Path $install8 "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Nvidia_RTX_Nodes_ComfyUI\__init__.py"))) { throw "8GB RTX node missing." }
if (-not (Test-Path -LiteralPath (Join-Path $install8 "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\nvvfx\__init__.py"))) { throw "8GB NVIDIA VFX runtime missing." }
$frontendExe8 = Get-ChildItem -LiteralPath (Join-Path $install8 "payload\PRISM-H3-Console") -Filter "*.exe" | Where-Object { $_.Name.StartsWith("PRISM H3") } | Select-Object -First 1
if ($null -eq $frontendExe8 -or -not ([string]$frontendExe8.VersionInfo.FileVersion).StartsWith("0.4.22", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unified v13 did not install frontend 0.4.22."
}

$legacyInstall = Join-Path $testRoot "installed\PRISM-H3-Unified-Legacy"
$legacyShortcut = Join-Path $testRoot "shortcuts-legacy"
Invoke-TestInstall -Preset "8gb" -Facts $facts8 -Target $legacyInstall -Ref "no" -Shortcut $legacyShortcut -Rtx "no"
$rtxOnlyRoot = Join-Path $testRoot "rtx-only-update"
[IO.Directory]::CreateDirectory($rtxOnlyRoot) | Out-Null
Copy-Item -LiteralPath (Join-Path $componentsRoot "PRISM-H3_Unified-RTX-SuperResolution_2026-08-09_v01_candidate.7z") -Destination $rtxOnlyRoot
Invoke-TestInstall -Preset "8gb" -Facts $facts8 -Target $legacyInstall -Ref "no" -Shortcut $legacyShortcut -Rtx "yes" -Components $rtxOnlyRoot
if (-not (Test-Path -LiteralPath (Join-Path $legacyInstall ".prism-h3-components\rtx-super-resolution.receipt.json"))) { throw "RTX-only incremental update receipt missing." }
if (-not (Test-Path -LiteralPath (Join-Path $legacyInstall "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Nvidia_RTX_Nodes_ComfyUI\__init__.py"))) { throw "RTX-only incremental update node missing." }

$install12 = Join-Path $testRoot "installed\PRISM-H3-Unified-12GB"
$shortcut12 = Join-Path $testRoot "shortcuts12"
Invoke-TestInstall -Preset "12gb" -Facts $facts12 -Target $install12 -Ref "yes" -Shortcut $shortcut12
$receipt12 = Get-Content -LiteralPath (Join-Path $install12 "UNIFIED_INSTALL_RECEIPT_v13.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$receipt12.runtime_profile -ne "12gb_stable" -or -not [bool]$receipt12.ref2va) { throw "Unexpected 12GB preset result." }
if (-not [bool]$receipt12.rtx_super_resolution) { throw "12GB RTX option was not recorded." }
if (-not (Test-Path -LiteralPath (Join-Path $install12 "payload\backend\ComfyUI-H3\ComfyUI\models\diffusion_models\minimax_h3_ref2va_pruned_int8_convrot.safetensors"))) { throw "12GB Ref2VA component missing." }

# Regression: an existing Unified install with valid component receipts must use
# the in-place 30 GiB preflight threshold, not the fresh-copy 95 GiB threshold.
$receiptHashesBefore = @{}
Get-ChildItem -LiteralPath (Join-Path $install12 ".prism-h3-components") -Filter "*.receipt.json" -File | ForEach-Object {
    $receiptHashesBefore[$_.Name] = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
}
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -Preset "12gb" -Acceleration yes -RtxSuperResolution yes -Ref2VA yes -ComponentRoot $componentsRoot -InstallRoot $install12 -HardwareFactsPath $facts12InPlace -ShortcutRoot $shortcut12
if ($LASTEXITCODE -ne 0) { throw "Existing 12GB install was incorrectly blocked by the fresh-copy disk threshold." }
foreach ($name in $receiptHashesBefore.Keys) {
    $path = Join-Path (Join-Path $install12 ".prism-h3-components") $name
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $receiptHashesBefore[$name]) {
        throw "In-place frontend update unexpectedly rewrote component receipt: $name"
    }
}

$blockedFacts = Join-Path $workspace "packaging\installer\fixtures\blocked-low-spec.json"
$blockedTarget = Join-Path $testRoot "blocked-preflight-target"
$savedErrorPreference = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$blockedOutput = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -Preset "12gb" -Acceleration yes -RtxSuperResolution yes -Ref2VA yes -ComponentRoot $componentsRoot -InstallRoot $blockedTarget -HardwareFactsPath $blockedFacts 2>&1 | ForEach-Object { [string]$_ })
$blockedExit = $LASTEXITCODE
$ErrorActionPreference = $savedErrorPreference
$blockedText = $blockedOutput -join [Environment]::NewLine
if ($blockedExit -ne 2) { throw "Blocked preflight returned unexpected exit code: $blockedExit" }
if (-not $blockedText.Contains([string]$uxText.preflight_summary_intro) -or
    -not $blockedText.Contains([string]$uxText.preflight_summary_footer)) {
    throw "Blocked preflight did not show a readable Chinese summary."
}
if ($blockedText -match '"schema_version"' -or $blockedText -match '"checks"') { throw "Blocked preflight leaked raw JSON into the main error text." }

$emptyComponents = Join-Path $testRoot "empty-components"
[IO.Directory]::CreateDirectory($emptyComponents) | Out-Null
$missingTarget = Join-Path $testRoot "missing-component-target"
$ErrorActionPreference = "Continue"
$missingOutput = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -Preset "8gb" -Acceleration yes -RtxSuperResolution no -Ref2VA no -ComponentRoot $emptyComponents -InstallRoot $missingTarget -SkipHardwareCheck -HardwareFactsPath $facts8 2>&1 | ForEach-Object { [string]$_ })
$missingExit = $LASTEXITCODE
$ErrorActionPreference = $savedErrorPreference
$missingText = $missingOutput -join [Environment]::NewLine
if ($missingExit -ne 2 -or -not $missingText.Contains(([string]$uxText.component_incomplete_console).Split("{")[0]) -or $missingText -notmatch "FL2VA-Native") {
    throw "Missing component error did not identify the exact missing archive."
}

[pscustomobject][ordered]@{
    status = "PASS"
    sibling_reusable_components_auto_discovery = "passed"
    install_8gb = "passed"
    resume_unchanged_components = "passed"
    legacy_install_rtx_only_update = "passed"
    install_12gb = "passed"
    inplace_update_61_95gib = "passed"
    inplace_update_preserved_component_receipts = "passed"
    ram_8gb_15_81gib_warning_allowed = "passed"
    ram_8gb_under_15gib_blocked = "passed"
    ram_12gb_15_81gib_blocked = "passed"
    runtime_profile_8gb = [string]$receipt8.runtime_profile
    runtime_profile_12gb = [string]$receipt12.runtime_profile
    acceleration_8gb = [bool]$receipt8.acceleration
    rtx_super_resolution_8gb = [bool]$receipt8.rtx_super_resolution
    rtx_super_resolution_12gb = [bool]$receipt12.rtx_super_resolution
    ref2va_8gb = [bool]$receipt8.ref2va
    ref2va_12gb = [bool]$receipt12.ref2va
    frontend_version = $frontendExe8.VersionInfo.FileVersion
    readable_preflight_summary = "passed"
    raw_preflight_json_hidden = "passed"
    exact_missing_component_name = "passed"
} | ConvertTo-Json -Depth 4
