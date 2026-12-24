[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PackageRoot
)

$ErrorActionPreference = "Stop"
$PackageRoot = [IO.Path]::GetFullPath($PackageRoot)
$manifestPath = Join-Path $PackageRoot "05_版本与SHA256\PACKAGE_MANIFEST.json"
$shaPath = Join-Path $PackageRoot "05_版本与SHA256\SHA256SUMS.txt"
$reuseRoot = Join-Path $PackageRoot "01_长期复用组件_一般不用更新"

$files = @(Get-ChildItem -LiteralPath $PackageRoot -Recurse -File -Force |
    Where-Object { $_.FullName -notin @($manifestPath, $shaPath) } |
    Sort-Object FullName)
$entries = foreach ($file in $files) {
    [pscustomobject][ordered]@{
        path = [IO.Path]::GetRelativePath($PackageRoot, $file.FullName).Replace("\", "/")
        bytes = [int64]$file.Length
        sha256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToUpperInvariant()
    }
}
$manifest = [pscustomobject][ordered]@{
    schema_version = 1
    package_id = "COMFYUI-MINIMAX-H3-DESKTOP-2026-09-01-v01"
    status = "delivery-candidate"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    package_root_name = Split-Path -Leaf $PackageRoot
    intended_workflow_count = 3
    reuse_component_archive_count = @(Get-ChildItem -LiteralPath $reuseRoot -Recurse -File -Force).Count
    files = @($entries)
}
[IO.File]::WriteAllText(
    $manifestPath,
    (($manifest | ConvertTo-Json -Depth 10) + [Environment]::NewLine),
    (New-Object Text.UTF8Encoding($false))
)

$shaFiles = @(Get-ChildItem -LiteralPath $PackageRoot -Recurse -File -Force |
    Where-Object { $_.FullName -ne $shaPath } |
    Sort-Object FullName)
$shaLines = foreach ($file in $shaFiles) {
    $relative = [IO.Path]::GetRelativePath($PackageRoot, $file.FullName).Replace("\", "/")
    "{0} *{1}" -f ((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToUpperInvariant()), $relative
}
[IO.File]::WriteAllLines($shaPath, $shaLines, (New-Object Text.UTF8Encoding($false)))

$finalFiles = @(Get-ChildItem -LiteralPath $PackageRoot -Recurse -File -Force)
$totalBytes = ($finalFiles | Measure-Object Length -Sum).Sum
Write-Output "FILES=$($finalFiles.Count)"
Write-Output "BYTES=$totalBytes"
Write-Output ("GIB={0:N3}" -f ($totalBytes / 1GB))
Write-Output "REUSE_FILES=$(@(Get-ChildItem -LiteralPath $reuseRoot -Recurse -File -Force).Count)"
Write-Output "MANIFEST_SHA256=$((Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash)"
Write-Output "SHA256SUMS_SHA256=$((Get-FileHash -LiteralPath $shaPath -Algorithm SHA256).Hash)"
