[CmdletBinding()]
param(
    [switch]$Apply
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..")).TrimEnd("\")
$expectedWorkspace = "E:\ChatGPT\minimax"
if (-not $workspace.Equals($expectedWorkspace, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing unexpected workspace: $workspace"
}

$mustKeep = @(
    "deliverables\PRISM-H3_12GBPlus-Full-17GB分卷_2026-08-08_v06_交付候选",
    "deliverables\PRISM-H3_12GB基础包第0卷一键安装器_2026-08-08_v06_交付候选",
    "deliverables\PRISM-H3_前端与稳定运行更新_2026-08-08_v07_交付候选",
    "deliverables\PRISM-H3_8GB-Lite-NativeOffload-17GB分卷_2026-08-08_v03_交付候选",
    "staging\PRISM-H3_12GBPlus-Full_2026-08-08_v01_评审"
)
foreach ($relative in $mustKeep) {
    $path = Join-Path $workspace $relative
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Required keep target is missing: $path"
    }
}

$targets = New-Object System.Collections.Generic.List[string]
function Add-CleanupTarget {
    param([Parameter(Mandatory = $true)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $full = [IO.Path]::GetFullPath($Path)
    if (-not $full.StartsWith($workspace + "\", [StringComparison]::OrdinalIgnoreCase)) {
        throw "Target escaped workspace: $full"
    }
    if ($full.Equals($workspace, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing workspace root"
    }
    foreach ($keepRelative in $mustKeep) {
        $keep = [IO.Path]::GetFullPath((Join-Path $workspace $keepRelative))
        if ($full.Equals($keep, [StringComparison]::OrdinalIgnoreCase) -or
            $keep.StartsWith($full + "\", [StringComparison]::OrdinalIgnoreCase)) {
            throw "Target would contain a keep path: $full"
        }
    }
    if (-not $targets.Contains($full)) { $targets.Add($full) }
}

Add-CleanupTarget (Join-Path $workspace "staging-tests\PRISM-H3_12GBPlus-Full_v01_cold-install")
Add-CleanupTarget (Join-Path $workspace "staging-tests\frontend-update-v07")
Add-CleanupTarget (Join-Path $workspace "staging-tests\zero-volume-e2e")
Add-CleanupTarget (Join-Path $workspace "staging-tests\zero-volume-pagefile-block")
Add-CleanupTarget (Join-Path $workspace "staging-tests\frontend-update-v07-8gb")
Add-CleanupTarget (Join-Path $workspace "staging-tests\frontend-update-v07-8gb-rollback")
Add-CleanupTarget (Join-Path $workspace "staging-tests\zero-volume-8gb-e2e")
Add-CleanupTarget (Join-Path $workspace "staging-tests\zero-volume-8gb-pagefile-block")

Get-ChildItem -LiteralPath (Join-Path $workspace "output") -Force | Where-Object {
    $_.Name -like "patch-v05-validation-*" -or
    $_.Name -like "patch-v07-frontend-staging-*" -or
    $_.Name -like "v03-patch-validation-*" -or
    $_.Name -like "v04-patch-validation-*"
} | ForEach-Object { Add-CleanupTarget $_.FullName }

Add-CleanupTarget (Join-Path $workspace ".isolated-packaged-test")

Get-ChildItem -LiteralPath (Join-Path $workspace "release") -Force | Where-Object {
    $_.Name -ne "win-unpacked" -and $_.Name -ne "builder-debug.yml"
} | ForEach-Object { Add-CleanupTarget $_.FullName }

Get-ChildItem -LiteralPath (Join-Path $workspace "deliverables") -Force | Where-Object {
    $_.Name -match "^PRISM-H3_12GBPlus-Full-17GB分卷_2026-08-08_v0[1-5]_" -or
    $_.Name -match "^PRISM-H3_12GB基础包第0卷一键安装器_2026-08-08_v0[1-5]_" -or
    $_.Name -match "^PRISM-H3_8GB-Lite-NativeOffload-17GB分卷_2026-08-08_v0[1-2]_" -or
    $_.Name -match "^PRISM-H3_8GB基础包第0卷一键安装器_2026-08-08_v0[2-3]_" -or
    $_.Name -match "^PRISM-H3_8GB下载后先看说明_2026-08-08_v02_" -or
    $_.Name -match "^PRISM-H3_(快速安装补丁|就地安装补丁|就地安装稳定性补丁|前端与安装器更新|永久离线授权与前端更新)_" -or
    $_.Name -match "^MiniMax-H3-通用前端-v" -or
    $_.Name -eq "FrameCabin-v0.4.0-preview"
} | ForEach-Object { Add-CleanupTarget $_.FullName }

$rows = @()
foreach ($target in $targets) {
    $item = Get-Item -LiteralPath $target -Force
    if ($item.PSIsContainer) {
        $measure = Get-ChildItem -LiteralPath $target -Recurse -File -Force -ErrorAction SilentlyContinue |
            Measure-Object Length -Sum
        $bytes = [int64]$measure.Sum
    } else {
        $bytes = [int64]$item.Length
    }
    $rows += [pscustomobject]@{
        path = $target.Substring($workspace.Length + 1)
        type = if ($item.PSIsContainer) { "directory" } else { "file" }
        logical_bytes = $bytes
    }
}

if (-not $Apply) {
    [pscustomobject]@{
        status = "DRY_RUN"
        target_count = $rows.Count
        logical_gib = [math]::Round((($rows | Measure-Object logical_bytes -Sum).Sum) / 1GB, 3)
        note = "Logical size includes old hardlinks; current v06 hardlinks remain preserved."
        targets = $rows
    } | ConvertTo-Json -Depth 5
    exit 0
}

$freeBefore = (Get-PSDrive E).Free
$deleted = 0
foreach ($row in $rows) {
    $target = Join-Path $workspace $row.path
    Write-Output ("[{0}/{1}] {2}" -f ($deleted + 1), $rows.Count, $row.path)
    $item = Get-Item -LiteralPath $target -Force
    if ($item.PSIsContainer) {
        [IO.Directory]::Delete($target, $true)
    } else {
        [IO.File]::Delete($target)
    }
    $deleted++
}
$freeAfter = (Get-PSDrive E).Free

[pscustomobject]@{
    status = "PASS"
    deleted_targets = $deleted
    free_before_gib = [math]::Round($freeBefore / 1GB, 2)
    free_after_gib = [math]::Round($freeAfter / 1GB, 2)
    freed_gib = [math]::Round(($freeAfter - $freeBefore) / 1GB, 2)
} | ConvertTo-Json
