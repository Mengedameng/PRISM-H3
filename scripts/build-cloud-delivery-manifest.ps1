[CmdletBinding()]
param([Parameter(Mandatory = $true)] [string]$DeliveryRoot)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$delivery = [IO.Path]::GetFullPath($DeliveryRoot).TrimEnd("\")
$allowed = Join-Path $workspace "packaging\交付"
if (-not $delivery.StartsWith($allowed + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Delivery root is outside packaging\交付: $delivery"
}

$forbidden = '(?i)(owner-tools|private|issued|sign-license|Generate-PRISM-H3-License|永久授权|\.license$|private-key|\.pem$)'
$files = @(Get-ChildItem -LiteralPath $delivery -Recurse -File -Force | Where-Object {
    $_.Name -notin @("SHA256SUMS.txt", "DELIVERY_MANIFEST.json")
} | Sort-Object FullName)
$blocked = @($files | Where-Object { $_.FullName.Substring($delivery.Length + 1) -match $forbidden })
if ($blocked.Count -gt 0) { throw "Forbidden signing material found: $($blocked.FullName -join ', ')" }

$catalogPath = Join-Path $delivery "COMPONENT_CATALOG.json"
$catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding UTF8 | ConvertFrom-Json
$catalogHashes = @{}
foreach ($component in @($catalog.components)) {
    foreach ($file in @($component.files)) { $catalogHashes[[string]$file.name] = [string]$file.sha256 }
}

$entries = @($files | ForEach-Object {
    $relative = $_.FullName.Substring($delivery.Length + 1).Replace("/", "\")
    $known = $catalogHashes[$_.Name]
    [pscustomobject][ordered]@{
        relative_path = $relative
        size_bytes = [int64]$_.Length
        sha256 = $(if ($known) { $known } else { (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash })
        hash_source = $(if ($known) { "verified_component_catalog" } else { "computed_current" })
    }
})

$manifest = [pscustomobject][ordered]@{
    schema_version = 1
    package = "PRISM-H3_Unified完整交付包_2026-08-09_v06_交付候选"
    status = "delivery_candidate"
    frontend_version = "0.4.18"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    signing_tool_included = $false
    file_count = $entries.Count
    total_bytes = [int64](($entries | Measure-Object size_bytes -Sum).Sum)
    files = $entries
}
[IO.File]::WriteAllText((Join-Path $delivery "DELIVERY_MANIFEST.json"), ($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
$sumLines = @($entries | ForEach-Object { "$($_.sha256)  $($_.relative_path)" })
[IO.File]::WriteAllLines((Join-Path $delivery "SHA256SUMS.txt"), $sumLines, (New-Object Text.UTF8Encoding($false)))
Write-Output (Join-Path $delivery "DELIVERY_MANIFEST.json")
