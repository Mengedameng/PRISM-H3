[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)] [string]$ZeroZip,
    [Parameter(Mandatory = $true)] [string]$ComponentArchive
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$allowedParent = [IO.Path]::GetFullPath((Join-Path $workspace 'staging-tests')).TrimEnd('\')
$testRoot = Join-Path $allowedParent ('unified-v28-herrgotts-' + [guid]::NewGuid().ToString('N'))
$extractZero = Join-Path $testRoot 'zero'
$extractComponent = Join-Path $testRoot 'component'
$installRoot = Join-Path $testRoot 'installed'
$shortcutRoot = Join-Path $testRoot 'shortcuts'
$componentRoot = Split-Path -Parent ([IO.Path]::GetFullPath($ComponentArchive))
$expectedNodesSha256 = '8EDBB06D84C5FB3784B372F29849FFD891BF84412FDA4C3BAB9C16C3AD068EE7'
$oldArchiveName = 'PRISM-H3_Unified-Herrgotts-H3-Infinite-v1.2.1_2026-08-16_v01_candidate.7z'
$oldArchiveSha256 = 'AC961367E6DC68532B236F728A9B5ABE2AEEB73E36306C30287A8933F8A29DE6'

foreach ($path in @($ZeroZip, $ComponentArchive)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing test artifact: $path" }
}

try {
    [IO.Directory]::CreateDirectory($extractZero) | Out-Null
    [IO.Directory]::CreateDirectory($extractComponent) | Out-Null
    & 'C:\Program Files\7-Zip\7z.exe' x ([IO.Path]::GetFullPath($ZeroZip)) ("-o" + $extractZero) -y | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Failed to extract v28 zero-volume ZIP.' }
    $sevenZip = Join-Path $extractZero 'tools\7za.exe'
    & $sevenZip x ([IO.Path]::GetFullPath($ComponentArchive)) ("-o" + $extractComponent) -y | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Failed to extract v28 Herrgotts archive.' }

    $zeroManifest = Get-Content -LiteralPath (Join-Path $extractZero 'ZERO_VOLUME_MANIFEST.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([string]$zeroManifest.package_id -ne 'PRISM-H3-UNIFIED-ZERO-2026-09-04-v14-v28-herrgotts-optional-anchors') {
        throw 'Unexpected v28 package identity.'
    }
    $reverseFailures = New-Object System.Collections.Generic.List[string]
    foreach ($entry in @($zeroManifest.files)) {
        $path = Join-Path $extractZero ([string]$entry.relative_path)
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $reverseFailures.Add('missing ' + [string]$entry.relative_path); continue }
        $item = Get-Item -LiteralPath $path
        if ([int64]$item.Length -ne [int64]$entry.size_bytes) { $reverseFailures.Add('size ' + [string]$entry.relative_path); continue }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne [string]$entry.sha256) { $reverseFailures.Add('hash ' + [string]$entry.relative_path) }
    }
    $zeroFiles = @(Get-ChildItem -LiteralPath $extractZero -Recurse -File -Force)
    if ($zeroFiles.Count -ne ([int]$zeroManifest.file_count + 2)) { $reverseFailures.Add('entry_count') }
    if ($reverseFailures.Count -gt 0) { throw ($reverseFailures -join '; ') }

    $catalogPath = Join-Path $extractZero 'COMPONENT_CATALOG.json'
    $catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $component = @($catalog.components | Where-Object { [string]$_.id -eq 'herrgotts-h3-infinite-v121' })
    if ($component.Count -ne 1) { throw 'Herrgotts catalog entry is missing or duplicated.' }
    $archiveItem = Get-Item -LiteralPath $ComponentArchive
    $archiveHash = (Get-FileHash -LiteralPath $archiveItem.FullName -Algorithm SHA256).Hash
    if ([string]$component[0].files[0].name -ne $archiveItem.Name -or
        [int64]$component[0].files[0].bytes -ne [int64]$archiveItem.Length -or
        [string]$component[0].files[0].sha256 -ne $archiveHash) {
        throw 'The v28 catalog does not lock the delivered Herrgotts archive.'
    }

    $payloadManifestPath = Join-Path $extractComponent 'COMPONENT_PAYLOAD_MANIFEST.json'
    $payloadManifest = Get-Content -LiteralPath $payloadManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([string]$payloadManifest.component_id -ne [string]$component[0].payload_id) { throw 'Payload identity mismatch.' }
    foreach ($entry in @($payloadManifest.files)) {
        $path = Join-Path $extractComponent ([string]$entry.relative_path)
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Payload file missing: $($entry.relative_path)" }
        if ([int64](Get-Item -LiteralPath $path).Length -ne [int64]$entry.size_bytes) { throw "Payload size mismatch: $($entry.relative_path)" }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne [string]$entry.sha256) { throw "Payload hash mismatch: $($entry.relative_path)" }
    }
    $nodePath = Join-Path $extractComponent 'payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite\nodes.py'
    if ((Get-FileHash -LiteralPath $nodePath -Algorithm SHA256).Hash -ne $expectedNodesSha256) { throw 'Unexpected Herrgotts nodes.py hash.' }
    foreach ($forbidden in @('.git', '.github', '.pytest_cache', '__pycache__', 'tests', 'examples')) {
        if (@(Get-ChildItem -LiteralPath $extractComponent -Directory -Recurse -Force | Where-Object Name -eq $forbidden).Count -gt 0) {
            throw "Development-only directory leaked into component archive: $forbidden"
        }
    }
    if (@(Get-ChildItem -LiteralPath $extractComponent -File -Recurse -Force -Filter '*.pyc').Count -gt 0) { throw 'Python bytecode leaked into component archive.' }

    $singleCatalog = [pscustomobject][ordered]@{
        schema_version = 1
        catalog_id = [string]$catalog.catalog_id
        frontend_version = [string]$catalog.frontend_version
        components = @($component[0])
    }
    [IO.File]::WriteAllText($catalogPath, ($singleCatalog | ConvertTo-Json -Depth 10) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

    [IO.Directory]::CreateDirectory((Join-Path $installRoot 'payload\backend\ComfyUI-H3\python_embeded')) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $installRoot 'payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite')) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $installRoot '.prism-h3-components')) | Out-Null
    [IO.File]::WriteAllText((Join-Path $installRoot 'payload\backend\ComfyUI-H3\python_embeded\python.exe'), 'fixture', [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $installRoot 'payload\backend\ComfyUI-H3\ComfyUI\main.py'), 'fixture', [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $installRoot 'payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite\nodes.py'), 'old-required-anchor-node', [Text.Encoding]::ASCII)
    $oldReceipt = [pscustomobject][ordered]@{
        schema_version = 1
        catalog_id = [string]$catalog.catalog_id
        component_id = 'herrgotts-h3-infinite-v121'
        payload_id = 'unified-herrgotts-h3-infinite-v121'
        component_signature = $oldArchiveName + ':' + $oldArchiveSha256
    }
    [IO.File]::WriteAllText(
        (Join-Path $installRoot '.prism-h3-components\herrgotts-h3-infinite-v121.receipt.json'),
        ($oldReceipt | ConvertTo-Json -Depth 6) + [Environment]::NewLine,
        (New-Object Text.UTF8Encoding($false))
    )

    $installer = Join-Path $extractZero 'PRISM-H3-Unified-Install.ps1'
    $installerOutput = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -SkipHardwareCheck -Preset 12gb -Acceleration no -RtxSuperResolution no -Ref2VA no -InstallRoot $installRoot -ShortcutRoot $shortcutRoot -ComponentRoot $componentRoot 2>&1 | ForEach-Object { [string]$_ })
    if ($LASTEXITCODE -ne 0) { throw "v28 old-receipt upgrade fixture failed: $($installerOutput -join ' | ')" }
    $installedNode = Join-Path $installRoot 'payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite\nodes.py'
    if ((Get-FileHash -LiteralPath $installedNode -Algorithm SHA256).Hash -ne $expectedNodesSha256) { throw 'Old Herrgotts receipt was skipped instead of upgraded.' }
    $newReceipt = Get-Content -LiteralPath (Join-Path $installRoot '.prism-h3-components\herrgotts-h3-infinite-v121.receipt.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $expectedSignature = [string]$component[0].files[0].name + ':' + [string]$component[0].files[0].sha256
    if ([string]$newReceipt.component_signature -ne $expectedSignature) { throw 'Herrgotts receipt was not updated to the v28 component signature.' }

    $importRoot = Join-Path $testRoot 'python-import'
    [IO.Directory]::CreateDirectory($importRoot) | Out-Null
    Copy-Item -LiteralPath (Split-Path -Parent $installedNode) -Destination (Join-Path $importRoot 'herrgotts_test') -Recurse
    $env:PRISM_H3_V28_IMPORT_ROOT = $importRoot
    try {
        $objectInfo = & 'E:\AI\ComfyUI-H3\python_embeded\python.exe' -c "import os,sys,json; sys.path.insert(0, os.environ['PRISM_H3_V28_IMPORT_ROOT']); sys.path.insert(0, r'E:\AI\ComfyUI-H3\ComfyUI'); import herrgotts_test as h; x=h.NODE_CLASS_MAPPINGS['H3ContinuousStartV11'].INPUT_TYPES(); print(json.dumps({'required':list(x['required']),'optional':list(x.get('optional',{}))}))"
        if ($LASTEXITCODE -ne 0) { throw 'Extracted Herrgotts node import failed.' }
    } finally { Remove-Item Env:PRISM_H3_V28_IMPORT_ROOT -ErrorAction SilentlyContinue }
    $inputs = $objectInfo | ConvertFrom-Json
    foreach ($anchor in @('first_frame', 'last_frame', 'reference_image')) {
        if (@($inputs.optional) -notcontains $anchor -or @($inputs.required) -contains $anchor) { throw "Anchor is not optional after actual archive install: $anchor" }
    }

    [pscustomobject][ordered]@{
        status = 'PASS'
        zero_manifest_reverse_hash = 'passed'
        component_archive_hash = $archiveHash
        payload_files = @($payloadManifest.files).Count
        nodes_sha256 = $expectedNodesSha256
        old_receipt_upgrade = 'passed'
        installed_object_info_required = @($inputs.required)
        installed_object_info_optional = @($inputs.optional)
        generation_submitted = $false
    } | ConvertTo-Json -Depth 5
} finally {
    if (Test-Path -LiteralPath $testRoot -PathType Container) { [IO.Directory]::Delete($testRoot, $true) }
}
