[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)] [uri]$Uri,
    [Parameter(Mandatory = $true)] [int64]$ExpectedBytes,
    [Parameter(Mandatory = $true)] [string]$ExpectedSha256,
    [Parameter(Mandatory = $true)] [string]$Destination,
    [string]$AllowedRoot = "D:\PRISM-H3-8GB-work",
    [ValidateRange(64, 2048)] [int]$ChunkMiB = 256,
    [ValidateRange(1, 16)] [int]$Concurrency = 8,
    [ValidateSet("Direct", "Http", "Socks5")] [string]$ProxyMode = "Direct",
    [string]$Proxy = ""
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

function Assert-UnderRoot {
    param([string]$Path, [string]$Root)
    $full = [IO.Path]::GetFullPath($Path)
    $rootPrefix = [IO.Path]::GetFullPath($Root).TrimEnd("\") + "\"
    if (-not $full.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Path escapes allowed root: $full"
    }
    return $full
}

$destinationFull = Assert-UnderRoot -Path $Destination -Root $AllowedRoot
$destinationDirectory = Split-Path $destinationFull -Parent
$partsRoot = Assert-UnderRoot -Path ($destinationFull + ".parts") -Root $AllowedRoot
[IO.Directory]::CreateDirectory($destinationDirectory) | Out-Null
[IO.Directory]::CreateDirectory($partsRoot) | Out-Null

if (Test-Path -LiteralPath $destinationFull -PathType Leaf) {
    $existing = Get-Item -LiteralPath $destinationFull
    if ($existing.Length -ne $ExpectedBytes) {
        throw "Existing destination has the wrong size: $destinationFull"
    }
    $existingHash = (Get-FileHash -LiteralPath $destinationFull -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($existingHash -ne $ExpectedSha256.ToLowerInvariant()) {
        throw "Existing destination has the wrong SHA256: $destinationFull"
    }
    [pscustomobject]@{ status = "already_complete"; path = $destinationFull; bytes = $ExpectedBytes; sha256 = $existingHash } | ConvertTo-Json -Compress
    exit 0
}

$chunkBytes = [int64]$ChunkMiB * 1MB
$segments = New-Object System.Collections.Generic.List[object]
$index = 0
for ($start = [int64]0; $start -lt $ExpectedBytes; $start += $chunkBytes) {
    $end = [math]::Min($ExpectedBytes - 1, $start + $chunkBytes - 1)
    $name = "part-{0:D5}-{1}-{2}.bin" -f $index, $start, $end
    $segments.Add([pscustomobject]@{
        index = $index
        start = $start
        end = $end
        bytes = [int64]($end - $start + 1)
        path = Join-Path $partsRoot $name
        download = Join-Path $partsRoot ($name + ".download")
        log = Join-Path $partsRoot ($name + ".log")
    })
    $index++
}

$pending = New-Object System.Collections.Generic.Queue[object]
foreach ($segment in $segments) {
    if (Test-Path -LiteralPath $segment.path -PathType Leaf) {
        if ((Get-Item -LiteralPath $segment.path).Length -eq $segment.bytes) { continue }
    }
    if (Test-Path -LiteralPath $segment.download -PathType Leaf) {
        if ((Get-Item -LiteralPath $segment.download).Length -eq $segment.bytes) {
            Move-Item -LiteralPath $segment.download -Destination $segment.path -Force
            continue
        }
    }
    $pending.Enqueue($segment)
}

$running = @{}
$startedAt = [DateTimeOffset]::Now
try {
    while ($pending.Count -gt 0 -or $running.Count -gt 0) {
        while ($pending.Count -gt 0 -and $running.Count -lt $Concurrency) {
            $segment = $pending.Dequeue()
            $arguments = @(
                "-L",
                "--fail",
                "--retry", "10",
                "--retry-all-errors",
                "--connect-timeout", "30",
                "--silent",
                "--show-error",
                "--range", "$($segment.start)-$($segment.end)",
                "--output", $segment.download
            )
            if ($ProxyMode -eq "Http") {
                if ([string]::IsNullOrWhiteSpace($Proxy)) { throw "HTTP proxy is empty" }
                $arguments += @("--proxy", $Proxy)
            } elseif ($ProxyMode -eq "Socks5") {
                if ([string]::IsNullOrWhiteSpace($Proxy)) { throw "SOCKS5 proxy is empty" }
                $arguments += @("--socks5-hostname", $Proxy)
            } else {
                $arguments += @("--noproxy", "*")
            }
            $arguments += [string]$Uri
            $process = Start-Process -FilePath "curl.exe" -ArgumentList $arguments -RedirectStandardError $segment.log -WindowStyle Hidden -PassThru
            $running[[string]$process.Id] = [pscustomobject]@{ process = $process; segment = $segment }
        }

        Start-Sleep -Milliseconds 500
        foreach ($key in @($running.Keys)) {
            $item = $running[$key]
            if (-not $item.process.HasExited) { continue }
            $item.process.WaitForExit()
            $item.process.Refresh()
            $segment = $item.segment
            $running.Remove($key)
            if (-not (Test-Path -LiteralPath $segment.download -PathType Leaf)) {
                throw "Segment output is missing: $($segment.download)"
            }
            $actualBytes = (Get-Item -LiteralPath $segment.download).Length
            if ($actualBytes -ne $segment.bytes) {
                $tail = if (Test-Path -LiteralPath $segment.log) { (Get-Content -LiteralPath $segment.log -Tail 20) -join " | " } else { "" }
                throw "Segment $($segment.index) is incomplete: expected $($segment.bytes), got $actualBytes. $tail"
            }
            Move-Item -LiteralPath $segment.download -Destination $segment.path -Force
            $completeCount = @($segments | Where-Object { Test-Path -LiteralPath $_.path -PathType Leaf }).Count
            $completeBytes = [int64](($segments | Where-Object { Test-Path -LiteralPath $_.path -PathType Leaf } | ForEach-Object { (Get-Item -LiteralPath $_.path).Length } | Measure-Object -Sum).Sum)
            $elapsed = [math]::Max(0.1, ([DateTimeOffset]::Now - $startedAt).TotalSeconds)
            [pscustomobject]@{
                status = "downloading"
                complete_segments = $completeCount
                total_segments = $segments.Count
                percent = [math]::Round(100 * $completeBytes / $ExpectedBytes, 2)
                average_mibps = [math]::Round(($completeBytes / 1MB) / $elapsed, 2)
                file = Split-Path $destinationFull -Leaf
            } | ConvertTo-Json -Compress
        }
    }
} finally {
    foreach ($item in @($running.Values)) {
        if (-not $item.process.HasExited) {
            Stop-Process -Id $item.process.Id -Force -ErrorAction SilentlyContinue
        }
    }
}

$assembling = Assert-UnderRoot -Path ($destinationFull + ".assembling") -Root $AllowedRoot
$output = [IO.File]::Open($assembling, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
try {
    foreach ($segment in $segments | Sort-Object index) {
        $input = [IO.File]::OpenRead($segment.path)
        try { $input.CopyTo($output, 8MB) } finally { $input.Dispose() }
    }
} finally {
    $output.Dispose()
}
if ((Get-Item -LiteralPath $assembling).Length -ne $ExpectedBytes) {
    throw "Assembled file has the wrong size: $assembling"
}
$hash = (Get-FileHash -LiteralPath $assembling -Algorithm SHA256).Hash.ToLowerInvariant()
if ($hash -ne $ExpectedSha256.ToLowerInvariant()) {
    throw "Assembled file has the wrong SHA256: $hash"
}
Move-Item -LiteralPath $assembling -Destination $destinationFull
[pscustomobject]@{ status = "complete"; path = $destinationFull; bytes = $ExpectedBytes; sha256 = $hash } | ConvertTo-Json -Compress
