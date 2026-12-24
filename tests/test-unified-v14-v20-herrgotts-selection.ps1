param(
    [switch]$KeepFixture,
    [string]$StageNamePattern = "*v20_Herrgotts*"
)

$ErrorActionPreference = "Stop"

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$stageParent = Join-Path $workspace "packaging\unified-v14-zero-stage"
$stage = Get-ChildItem -LiteralPath $stageParent -Directory | Where-Object { $_.Name -like $StageNamePattern } | Select-Object -First 1 -ExpandProperty FullName
$installer = Join-Path $stage "PRISM-H3-Unified-Install.ps1"
$catalog = Get-Content -LiteralPath (Join-Path $stage "COMPONENT_CATALOG.json") -Raw | ConvertFrom-Json
$source = Get-Content -LiteralPath $installer -Raw

if (-not (Test-Path -LiteralPath $installer -PathType Leaf)) { throw "Unified installer stage is missing for pattern $StageNamePattern." }
if ($source -notmatch '\[string\]\$component\.id -eq "herrgotts-h3-infinite-v121" -and \$resolvedPreset -eq "12gb"') {
    throw "Selected stage does not select Herrgotts for 12GB Full."
}

$herrgotts = @($catalog.components | Where-Object { [string]$_.id -eq "herrgotts-h3-infinite-v121" })
if ($herrgotts.Count -ne 1 -or -not [bool]$herrgotts[0].default_12gb -or [bool]$herrgotts[0].default_8gb) {
    throw "Herrgotts catalog profile routing is invalid."
}

$allowedParent = Join-Path $workspace "staging-tests"
$runId = [guid]::NewGuid().ToString("N")
$fixture = Join-Path $allowedParent ("unified-v20-herrgotts-selection-" + $runId)
$componentRoot = Join-Path $fixture "components"
$shortcutRoot = Join-Path $allowedParent ("unified-v20-herrgotts-shortcuts-" + $runId)

try {
    $allowedPrefix = [IO.Path]::GetFullPath($allowedParent) + [IO.Path]::DirectorySeparatorChar
    foreach ($path in @($fixture, $componentRoot, $shortcutRoot)) {
        if (-not [IO.Path]::GetFullPath($path).StartsWith($allowedPrefix, [StringComparison]::OrdinalIgnoreCase)) {
            throw "Unsafe fixture path: $path"
        }
        [IO.Directory]::CreateDirectory($path) | Out-Null
    }

    $selected = @($catalog.components | Where-Object {
        [bool]$_.required -or [string]$_.id -in @("acceleration-h3", "rtx-super-resolution", "ref2va-native", "herrgotts-h3-infinite-v121")
    })
    $stateRoot = Join-Path $fixture ".prism-h3-components"
    [IO.Directory]::CreateDirectory($stateRoot) | Out-Null
    foreach ($component in @($selected | Where-Object { [string]$_.id -ne "herrgotts-h3-infinite-v121" })) {
        $signatureParts = @($component.files | ForEach-Object { ([string]$_.name) + ":" + ([string]$_.sha256) })
        $signature = [string]::Join([char]124, [string[]]$signatureParts)
        $receipt = [pscustomobject][ordered]@{
            schema_version = 1
            catalog_id = [string]$catalog.catalog_id
            component_id = [string]$component.id
            payload_id = [string]$component.payload_id
            component_signature = $signature
            installed_at = [DateTimeOffset]::Now.ToString("o")
            archive_files = @($component.files)
        }
        $manifest = [pscustomobject][ordered]@{ schema_version = 1; component_id = [string]$component.payload_id; files = @() }
        [IO.File]::WriteAllText((Join-Path $stateRoot (([string]$component.id) + ".receipt.json")), ($receipt | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
        [IO.File]::WriteAllText((Join-Path $stateRoot (([string]$component.id) + ".manifest.json")), ($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
    }

    $backendRoot = Join-Path $fixture "payload\backend\ComfyUI-H3"
    $motionContext = Join-Path $backendRoot "ComfyUI\custom_nodes\ComfyUI-H3-Motion-Context"
    [IO.Directory]::CreateDirectory((Join-Path $backendRoot "python_embeded")) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $backendRoot "ComfyUI")) | Out-Null
    [IO.Directory]::CreateDirectory($motionContext) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $fixture "payload\PRISM-H3-Console\resources")) | Out-Null
    [IO.File]::WriteAllText((Join-Path $backendRoot "python_embeded\python.exe"), "python", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $backendRoot "ComfyUI\main.py"), "main", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $motionContext "nodes.py"), "old-motion-context", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $fixture "payload\PRISM-H3-Console\PRISM H3 Console.exe"), "old-frontend", [Text.Encoding]::ASCII)

    $numberedHerrgottsDirectory = Join-Path $componentRoot "10_Herrgotts"
    [IO.Directory]::CreateDirectory($numberedHerrgottsDirectory) | Out-Null
    $archive = Get-ChildItem -LiteralPath $workspace -Recurse -File -Filter ([string]$herrgotts[0].files[0].name) | Select-Object -First 1
    if ($null -eq $archive) { throw "Real Herrgotts component archive is missing." }
    Copy-Item -LiteralPath $archive.FullName -Destination (Join-Path $numberedHerrgottsDirectory ([string]$herrgotts[0].files[0].name))

    $output = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -SkipHardwareCheck -Preset 12gb -Acceleration yes -RtxSuperResolution yes -Ref2VA yes -InstallRoot $fixture -ShortcutRoot $shortcutRoot -ComponentRoot $componentRoot 2>&1 | ForEach-Object { [string]$_ })
    if ($LASTEXITCODE -ne 0) { throw "12GB Herrgotts repair install failed: $($output -join ' | ')" }

    $newNode = Join-Path $backendRoot "ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite\nodes.py"
    if (-not (Test-Path -LiteralPath $newNode -PathType Leaf)) { throw "Herrgotts nodes were not installed." }
    if (Test-Path -LiteralPath $motionContext -PathType Container) { throw "Old Motion Context was not removed from the active backend." }
    if ($null -eq (Get-ChildItem -LiteralPath (Join-Path $fixture ".prism-h3-update-backup") -Recurse -Directory -Filter "*Motion-Context-superseded-*" -ErrorAction SilentlyContinue | Select-Object -First 1)) {
        throw "Old Motion Context was not preserved in a rollback backup."
    }
    $receipt = Get-Content -LiteralPath (Join-Path $fixture "UNIFIED_INSTALL_RECEIPT_v14.json") -Raw | ConvertFrom-Json
    if (@($receipt.components) -notcontains "herrgotts-h3-infinite-v121") { throw "Herrgotts is missing from the final install receipt." }
    $profile = Get-Content -LiteralPath (Join-Path $fixture "payload\package.profile.json") -Raw | ConvertFrom-Json
    if (@($profile.installed_components) -notcontains "herrgotts-h3-infinite-v121") { throw "Herrgotts is missing from the package metadata." }
    if (-not (Test-Path -LiteralPath (Join-Path $stateRoot "herrgotts-h3-infinite-v121.receipt.json") -PathType Leaf)) { throw "Herrgotts component receipt was not written." }

    Write-Output "PRISM_H3_UNIFIED_V20_HERRGOTTS_SELECTION_OK"
} finally {
    if (-not $KeepFixture) {
        foreach ($path in @($fixture, $shortcutRoot)) {
            if (Test-Path -LiteralPath $path -PathType Container) {
                Remove-Item -LiteralPath $path -Recurse -Force
            }
        }
    }
}
