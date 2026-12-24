param(
    [Parameter(Mandatory = $true)] [string]$ZipPath,
    [string]$ExpectedPortableSha256 = "30CD5C3F8317FCBF933EF9EC159F2A8CFD74398C1EDE1A740CB15EA2731108ED"
)

$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$allowedParent = [IO.Path]::GetFullPath((Join-Path $workspace "staging-tests")).TrimEnd("\")
$extractRoot = Join-Path $allowedParent ("v25-final-zip-verify-" + [guid]::NewGuid().ToString("N"))
$resolvedExtractRoot = [IO.Path]::GetFullPath($extractRoot)
if (-not $resolvedExtractRoot.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unsafe v25 ZIP verification path: $resolvedExtractRoot"
}

$zip = Get-Item -LiteralPath ([IO.Path]::GetFullPath($ZipPath))
$stage = Get-ChildItem -LiteralPath (Join-Path $workspace "packaging\unified-v14-zero-stage") -Directory |
    Where-Object { $_.Name -like "*v25_*" } | Select-Object -First 1
if ($null -eq $stage) { throw "Unified v25 source stage is missing." }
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
    $expectedArchiveFiles = [int]$manifest.file_count + 2
    if ($archiveFiles.Count -ne $expectedArchiveFiles) {
        $failures.Add("entry_count expected=$expectedArchiveFiles actual=$($archiveFiles.Count)")
    }
    if ($failures.Count -gt 0) { throw ($failures -join "; ") }

    $catalog = Get-Content -LiteralPath (Join-Path $resolvedExtractRoot "COMPONENT_CATALOG.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    if (@($catalog.components).Count -ne 11) { throw "Unexpected reusable-component catalog count." }
    if (@($catalog.components | Where-Object { [string]$_.id -eq "h3-secondpass-bf16-personal-20260822" }).Count -ne 0) {
        throw "Private second-pass component must not be required by this installer."
    }
    $portable = Join-Path $resolvedExtractRoot "frontend\PRISM-H3-Console-Portable-0.4.47.zip"
    if ((Get-FileHash -LiteralPath $portable -Algorithm SHA256).Hash -ne $ExpectedPortableSha256) {
        throw "Embedded portable frontend hash mismatch."
    }
    $currentManual = Get-ChildItem -LiteralPath (Join-Path $resolvedExtractRoot "docs") -File -Filter "*v0.4.47.pdf" | Select-Object -First 1
    if ($null -eq $currentManual) {
        throw "Current operation manual is missing."
    }
    $installerSource = Get-Content -LiteralPath (Join-Path $resolvedExtractRoot "PRISM-H3-Unified-Install.ps1") -Raw
    if ($installerSource -notmatch '\[IO\.Path\]::GetTempPath\(\)') { throw "Safe temporary-directory fallback is missing." }

    [pscustomobject][ordered]@{
        status = "PASS"
        zip = $zip.FullName
        bytes = [int64]$zip.Length
        sha256 = (Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash
        package_id = [string]$manifest.package_id
        manifest_files = [int]$manifest.file_count
        archive_files = $archiveFiles.Count
        reusable_components = @($catalog.components).Count
        frontend_version = [string]$catalog.frontend_version
    } | ConvertTo-Json -Depth 3
} finally {
    if (Test-Path -LiteralPath $resolvedExtractRoot -PathType Container) {
        Remove-Item -LiteralPath $resolvedExtractRoot -Recurse -Force
    }
}
