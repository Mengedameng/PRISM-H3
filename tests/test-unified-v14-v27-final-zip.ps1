param(
    [Parameter(Mandatory = $true)] [string]$ZipPath,
    [string]$ExpectedPortableSha256 = "ADC4E513B5EF6E6B7BBD4283424496834B713837EB66AD664A3BE02A47F4FA16"
)

$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$allowedParent = [IO.Path]::GetFullPath((Join-Path $workspace "staging-tests")).TrimEnd("\")
$extractRoot = Join-Path $allowedParent ("v27-final-zip-verify-" + [guid]::NewGuid().ToString("N"))
$resolvedExtractRoot = [IO.Path]::GetFullPath($extractRoot)
if (-not $resolvedExtractRoot.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unsafe v27 ZIP verification path: $resolvedExtractRoot"
}

$zip = Get-Item -LiteralPath ([IO.Path]::GetFullPath($ZipPath))
$stage = Get-ChildItem -LiteralPath (Join-Path $workspace "packaging\unified-v14-zero-stage") -Directory |
    Where-Object { $_.Name -like "*v27_*" } | Select-Object -First 1
if ($null -eq $stage) { throw "Unified v27 source stage is missing." }
$sevenZip = Join-Path $stage.FullName "tools\7za.exe"

try {
    [IO.Directory]::CreateDirectory($resolvedExtractRoot) | Out-Null
    & $sevenZip x $zip.FullName ("-o" + $resolvedExtractRoot) -y | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Final ZIP extraction failed (exit $LASTEXITCODE)." }

    $manifest = Get-Content -LiteralPath (Join-Path $resolvedExtractRoot "ZERO_VOLUME_MANIFEST.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([string]$manifest.package_id -ne "PRISM-H3-UNIFIED-ZERO-2026-09-04-v14-v27-te-core-integrity-compat") { throw "Unexpected v27 package identity." }
    $failures = New-Object System.Collections.Generic.List[string]
    foreach ($entry in @($manifest.files)) {
        $path = Join-Path $resolvedExtractRoot ([string]$entry.relative_path)
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $failures.Add("missing " + [string]$entry.relative_path); continue }
        $item = Get-Item -LiteralPath $path
        if ([int64]$item.Length -ne [int64]$entry.size_bytes) { $failures.Add("size " + [string]$entry.relative_path); continue }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne [string]$entry.sha256) { $failures.Add("hash " + [string]$entry.relative_path) }
    }
    $archiveFiles = @(Get-ChildItem -LiteralPath $resolvedExtractRoot -Recurse -File -Force)
    if ($archiveFiles.Count -ne ([int]$manifest.file_count + 2)) { $failures.Add("entry_count") }
    if ($failures.Count -gt 0) { throw ($failures -join "; ") }

    $portable = Join-Path $resolvedExtractRoot "frontend\PRISM-H3-Console-Portable-0.4.47.zip"
    if ((Get-FileHash -LiteralPath $portable -Algorithm SHA256).Hash -ne $ExpectedPortableSha256) { throw "Embedded portable frontend hash mismatch." }
    $portableListing = & $sevenZip l $portable
    foreach ($required in @("Switch-PRISMH3MainModel.ps1", "01_", "02_", "03_", "04_", "05_")) {
        if (-not ($portableListing -match [regex]::Escape($required))) { throw "Portable model-switcher entry missing: $required" }
    }
    $installerText = Get-Content -LiteralPath (Join-Path $resolvedExtractRoot "PRISM-H3-Unified-Install.ps1") -Raw -Encoding UTF8
    foreach ($required in @("Get-ApprovedLocalIntegrityOverrides", "3708A9333E74175CF7B9D7E18AF52AD37B765A7729F0B78C564ADC8DEA092057")) {
        if (-not $installerText.Contains($required)) { throw "TE-Speed integrity compatibility marker missing: $required" }
    }

    [pscustomobject][ordered]@{
        status = "PASS"
        zip = $zip.FullName
        bytes = [int64]$zip.Length
        sha256 = (Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash
        package_id = [string]$manifest.package_id
        manifest_files = [int]$manifest.file_count
        archive_files = $archiveFiles.Count
        portable_sha256 = $ExpectedPortableSha256
        model_switcher = "FL2VA and Ref2VA switch/restore launchers present"
        te_speed_core_integrity_compat = "present"
    } | ConvertTo-Json -Depth 3
} finally {
    if (Test-Path -LiteralPath $resolvedExtractRoot -PathType Container) {
        Remove-Item -LiteralPath $resolvedExtractRoot -Recurse -Force
    }
}
