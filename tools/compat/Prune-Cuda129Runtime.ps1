[CmdletBinding()]
param(
    [string]$BuildRoot = "E:\PRISM-H3-Compat-Build\cuda129-57680",
    [switch]$RemoveOversizedArchive
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$allowedRoot = [IO.Path]::GetFullPath("E:\PRISM-H3-Compat-Build\cuda129-57680").TrimEnd("\")
$build = [IO.Path]::GetFullPath($BuildRoot).TrimEnd("\")
if (-not $build.Equals($allowedRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw "BuildRoot must be the isolated compatibility build root: $allowedRoot"
}

$torchRoot = Join-Path $build "runtime-stage\payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\torch"
if (-not (Test-Path -LiteralPath $torchRoot -PathType Container)) { throw "Torch package is missing: $torchRoot" }
$staticLibraries = @(Get-ChildItem -LiteralPath $torchRoot -Recurse -File -Filter "*.lib" -Force)
$prunedBytes = [int64](($staticLibraries | Measure-Object Length -Sum).Sum)
foreach ($library in $staticLibraries) {
    if (-not $library.FullName.StartsWith($torchRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Unsafe prune target: $($library.FullName)"
    }
    Remove-Item -LiteralPath $library.FullName -Force
}

$archiveRemoved = $false
if ($RemoveOversizedArchive) {
    $archive = Join-Path $build "components\PRISM-H3_Compat57680-Runtime-Win-CUDA129-Torch280_2026-08-10_v01_test.7z"
    if (-not $archive.StartsWith($build, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe archive target: $archive" }
    if (Test-Path -LiteralPath $archive -PathType Leaf) {
        Remove-Item -LiteralPath $archive -Force
        $archiveRemoved = $true
    }
}

[pscustomobject][ordered]@{
    pruned_static_library_count = $staticLibraries.Count
    pruned_bytes = $prunedBytes
    pruned_gib = [Math]::Round($prunedBytes / 1GB, 3)
    oversized_test_archive_removed = $archiveRemoved
} | ConvertTo-Json
