param(
    [switch]$KeepFixture,
    [string]$StageNamePattern = "*v24_Herrgotts*"
)

$ErrorActionPreference = "Stop"

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$stageParent = Join-Path $workspace "packaging\unified-v14-zero-stage"
$stage = Get-ChildItem -LiteralPath $stageParent -Directory | Where-Object { $_.Name -like $StageNamePattern } | Select-Object -First 1 -ExpandProperty FullName
if ([string]::IsNullOrWhiteSpace($stage)) { throw "Unified v24 stage is missing for pattern $StageNamePattern." }

$installer = Join-Path $stage "PRISM-H3-Unified-Install.ps1"
if (-not (Test-Path -LiteralPath $installer -PathType Leaf)) { throw "Unified installer is missing: $installer" }

$catalog = Get-Content -LiteralPath (Join-Path $stage "COMPONENT_CATALOG.json") -Raw | ConvertFrom-Json
$source = Get-Content -LiteralPath $installer -Raw
$herrgotts = @($catalog.components | Where-Object { [string]$_.id -eq "herrgotts-h3-infinite-v121" })

if ($herrgotts.Count -ne 1) { throw "Herrgotts catalog entry is missing or duplicated." }
if (-not [bool]$herrgotts[0].required -or -not [bool]$herrgotts[0].default_8gb -or -not [bool]$herrgotts[0].default_12gb) {
    throw "Herrgotts is not required for every profile in the v24 catalog."
}
if ($source -match '\[string\]\$component\.id -eq "herrgotts-h3-infinite-v121" -and \$resolvedPreset -eq "12gb"') {
    throw "The obsolete 12GB-only Herrgotts selection predicate is still present."
}

$allowedParent = Join-Path $workspace "staging-tests"
$createdPaths = New-Object System.Collections.Generic.List[string]
$archive = Get-ChildItem -LiteralPath $workspace -Recurse -File -Filter ([string]$herrgotts[0].files[0].name) | Select-Object -First 1
$payloadKind = "real_archive"

try {
    if ($null -eq $archive) {
        # The historical release archive may have been removed after delivery. Build a
        # minimal structurally valid component only for installer-control regression;
        # the production catalog and its published archive hash remain untouched.
        $runId = [guid]::NewGuid().ToString("N")
        $testStage = Join-Path $allowedParent ("unified-v24-herrgotts-stage-" + $runId)
        $syntheticSource = Join-Path $allowedParent ("unified-v24-herrgotts-component-source-" + $runId)
        $syntheticArchive = Join-Path $allowedParent ([string]$herrgotts[0].files[0].name)
        $allowedPrefix = [IO.Path]::GetFullPath($allowedParent) + [IO.Path]::DirectorySeparatorChar
        foreach ($path in @($testStage, $syntheticSource)) {
            if (-not [IO.Path]::GetFullPath($path).StartsWith($allowedPrefix, [StringComparison]::OrdinalIgnoreCase)) {
                throw "Unsafe synthetic fixture path: $path"
            }
            $createdPaths.Add($path)
        }
        Copy-Item -LiteralPath $stage -Destination $testStage -Recurse

        $nodeDirectory = Join-Path $syntheticSource "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite"
        [IO.Directory]::CreateDirectory($nodeDirectory) | Out-Null
        $nodePath = Join-Path $nodeDirectory "nodes.py"
        [IO.File]::WriteAllText($nodePath, "HERRGOTTS_V24_SYNTHETIC_INSTALL_FIXTURE", (New-Object Text.UTF8Encoding($false)))
        $nodeItem = Get-Item -LiteralPath $nodePath
        $nodeHash = (Get-FileHash -LiteralPath $nodePath -Algorithm SHA256).Hash
        $payloadManifest = [pscustomobject][ordered]@{
            schema_version = 1
            component_id = "unified-herrgotts-h3-infinite-v121"
            component_version = "v1.2.1-v24-synthetic-regression"
            supersedes = @("payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-H3-Motion-Context")
            files = @([pscustomobject][ordered]@{
                relative_path = "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite\nodes.py"
                size_bytes = [int64]$nodeItem.Length
                sha256 = $nodeHash
            })
        }
        [IO.File]::WriteAllText((Join-Path $syntheticSource "COMPONENT_PAYLOAD_MANIFEST.json"), ($payloadManifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

        $sevenZip = Join-Path $testStage "tools\7za.exe"
        Push-Location $syntheticSource
        try {
            & $sevenZip a -t7z $syntheticArchive ".\*" -mx=1 | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "Synthetic Herrgotts component archive creation failed (exit $LASTEXITCODE)." }
        } finally {
            Pop-Location
        }
        $createdPaths.Add($syntheticArchive)

        $testCatalogPath = Join-Path $testStage "COMPONENT_CATALOG.json"
        $catalog = Get-Content -LiteralPath $testCatalogPath -Raw | ConvertFrom-Json
        $testHerrgotts = @($catalog.components | Where-Object { [string]$_.id -eq "herrgotts-h3-infinite-v121" })[0]
        $archiveItem = Get-Item -LiteralPath $syntheticArchive
        $testHerrgotts.files[0].bytes = [int64]$archiveItem.Length
        $testHerrgotts.files[0].sha256 = (Get-FileHash -LiteralPath $syntheticArchive -Algorithm SHA256).Hash
        [IO.File]::WriteAllText($testCatalogPath, ($catalog | ConvertTo-Json -Depth 12) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

        $installer = Join-Path $testStage "PRISM-H3-Unified-Install.ps1"
        $archive = $archiveItem
        $payloadKind = "synthetic_archive"
    }

    foreach ($preset in @("8gb", "12gb")) {
        $runId = [guid]::NewGuid().ToString("N")
        $fixture = Join-Path $allowedParent ("unified-v24-herrgotts-" + $preset + "-" + $runId)
        $componentRoot = Join-Path $fixture "components"
        $shortcutRoot = Join-Path $allowedParent ("unified-v24-herrgotts-shortcuts-" + $preset + "-" + $runId)
        $allowedPrefix = [IO.Path]::GetFullPath($allowedParent) + [IO.Path]::DirectorySeparatorChar

        foreach ($path in @($fixture, $componentRoot, $shortcutRoot)) {
            if (-not [IO.Path]::GetFullPath($path).StartsWith($allowedPrefix, [StringComparison]::OrdinalIgnoreCase)) {
                throw "Unsafe fixture path: $path"
            }
            [IO.Directory]::CreateDirectory($path) | Out-Null
            $createdPaths.Add($path)
        }

        $selected = @($catalog.components | Where-Object {
            [bool]$_.required -or [string]$_.id -in @("acceleration-h3", "rtx-super-resolution", "ref2va-native")
        })
        if (@($selected | Where-Object { [string]$_.id -eq "herrgotts-h3-infinite-v121" }).Count -ne 1) {
            throw "Herrgotts is absent from required component selection for preset $preset."
        }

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
        Copy-Item -LiteralPath $archive.FullName -Destination (Join-Path $numberedHerrgottsDirectory ([string]$herrgotts[0].files[0].name))

        $output = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -SkipHardwareCheck -Preset $preset -Acceleration yes -RtxSuperResolution yes -Ref2VA yes -InstallRoot $fixture -ShortcutRoot $shortcutRoot -ComponentRoot $componentRoot 2>&1 | ForEach-Object { [string]$_ })
        if ($LASTEXITCODE -ne 0) { throw "$preset Herrgotts install failed: $($output -join ' | ')" }

        $newNode = Join-Path $backendRoot "ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite\nodes.py"
        if (-not (Test-Path -LiteralPath $newNode -PathType Leaf)) { throw "Herrgotts nodes were not installed for preset $preset." }
        if (Test-Path -LiteralPath $motionContext -PathType Container) { throw "Old Motion Context remained active for preset $preset." }
        if ($null -eq (Get-ChildItem -LiteralPath (Join-Path $fixture ".prism-h3-update-backup") -Recurse -Directory -Filter "*Motion-Context-superseded-*" -ErrorAction SilentlyContinue | Select-Object -First 1)) {
            throw "Old Motion Context backup is missing for preset $preset."
        }

        $receipt = Get-Content -LiteralPath (Join-Path $fixture "UNIFIED_INSTALL_RECEIPT_v14.json") -Raw | ConvertFrom-Json
        if (@($receipt.components) -notcontains "herrgotts-h3-infinite-v121") { throw "Herrgotts is missing from the final receipt for preset $preset." }
        $profile = Get-Content -LiteralPath (Join-Path $fixture "payload\package.profile.json") -Raw | ConvertFrom-Json
        if (@($profile.installed_components) -notcontains "herrgotts-h3-infinite-v121") { throw "Herrgotts is missing from package metadata for preset $preset." }
        if (-not (Test-Path -LiteralPath (Join-Path $stateRoot "herrgotts-h3-infinite-v121.receipt.json") -PathType Leaf)) {
            throw "Herrgotts component receipt is missing for preset $preset."
        }
    }

    Write-Output ("PRISM_H3_UNIFIED_V24_HERRGOTTS_ALL_PROFILES_OK payload=" + $payloadKind)
} finally {
    if (-not $KeepFixture) {
        foreach ($path in @($createdPaths | Sort-Object { $_.Length } -Descending -Unique)) {
            $fullPath = [IO.Path]::GetFullPath($path)
            $allowedPrefix = [IO.Path]::GetFullPath($allowedParent) + [IO.Path]::DirectorySeparatorChar
            if ($fullPath.StartsWith($allowedPrefix, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $fullPath)) {
                Remove-Item -LiteralPath $fullPath -Recurse -Force
            }
        }
    }
}
