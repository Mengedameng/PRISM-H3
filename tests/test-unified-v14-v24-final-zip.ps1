param(
    [Parameter(Mandatory = $true)] [string]$ZipPath,
    [string]$StageNamePattern = "*v24_Herrgotts*"
)

$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$allowedParent = [IO.Path]::GetFullPath((Join-Path $workspace "staging-tests")).TrimEnd("\")
$extractRoot = Join-Path $allowedParent ("v24-final-zip-verify-" + [guid]::NewGuid().ToString("N"))
$resolvedExtractRoot = [IO.Path]::GetFullPath($extractRoot)
if (-not $resolvedExtractRoot.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unsafe v24 ZIP verification path: $resolvedExtractRoot"
}

$zip = Get-Item -LiteralPath ([IO.Path]::GetFullPath($ZipPath))
$stageParent = Join-Path $workspace "packaging\unified-v14-zero-stage"
$stage = Get-ChildItem -LiteralPath $stageParent -Directory | Where-Object { $_.Name -like $StageNamePattern } | Select-Object -First 1
if ($null -eq $stage) { throw "Unified v24 stage is missing." }
$sevenZip = Join-Path $stage.FullName "tools\7za.exe"

try {
    [IO.Directory]::CreateDirectory($resolvedExtractRoot) | Out-Null
    & $sevenZip x $zip.FullName ("-o" + $resolvedExtractRoot) -y | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Final ZIP extraction failed (exit $LASTEXITCODE)." }

    $manifest = Get-Content -LiteralPath (Join-Path $resolvedExtractRoot "ZERO_VOLUME_MANIFEST.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    $failures = New-Object System.Collections.Generic.List[string]
    foreach ($entry in @($manifest.files)) {
        $path = Join-Path $resolvedExtractRoot ([string]$entry.relative_path)
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            $failures.Add("missing " + [string]$entry.relative_path)
            continue
        }
        $item = Get-Item -LiteralPath $path
        if ([int64]$item.Length -ne [int64]$entry.size_bytes) {
            $failures.Add("size " + [string]$entry.relative_path)
            continue
        }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne [string]$entry.sha256) {
            $failures.Add("hash " + [string]$entry.relative_path)
        }
    }

    $archiveFiles = @(Get-ChildItem -LiteralPath $resolvedExtractRoot -Recurse -File -Force)
    $expectedArchiveFiles = [int]$manifest.file_count + 2 # Manifest and its generator are intentionally not self-listed.
    if ($archiveFiles.Count -ne $expectedArchiveFiles) {
        $failures.Add("entry_count expected=$expectedArchiveFiles actual=$($archiveFiles.Count)")
    }
    if ($failures.Count -gt 0) { throw ($failures -join "; ") }

    $catalog = Get-Content -LiteralPath (Join-Path $resolvedExtractRoot "COMPONENT_CATALOG.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    $herrgotts = @($catalog.components | Where-Object { [string]$_.id -eq "herrgotts-h3-infinite-v121" })
    if ($herrgotts.Count -ne 1 -or -not [bool]$herrgotts[0].required -or -not [bool]$herrgotts[0].default_8gb -or -not [bool]$herrgotts[0].default_12gb) {
        throw "Final ZIP Herrgotts routing is not required for every profile."
    }
    $installerSource = Get-Content -LiteralPath (Join-Path $resolvedExtractRoot "PRISM-H3-Unified-Install.ps1") -Raw
    if ($installerSource -match '\[string\]\$component\.id -eq "herrgotts-h3-infinite-v121" -and \$resolvedPreset -eq "12gb"') {
        throw "Final ZIP retains the obsolete 12GB-only Herrgotts predicate."
    }

    [pscustomobject][ordered]@{
        status = "PASS"
        zip = $zip.FullName
        bytes = [int64]$zip.Length
        sha256 = (Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash
        package_id = [string]$manifest.package_id
        manifest_files = [int]$manifest.file_count
        archive_files = $archiveFiles.Count
        herrgotts_profiles = "required_for_8gb_12gb_and_auto"
    } | ConvertTo-Json -Depth 3
} finally {
    if (Test-Path -LiteralPath $resolvedExtractRoot -PathType Container) {
        Remove-Item -LiteralPath $resolvedExtractRoot -Recurse -Force
    }
}
