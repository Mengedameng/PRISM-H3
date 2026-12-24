[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("FL2VA", "Ref2VA")]
    [string]$Model,
    [string]$DestinationRoot = "D:\PRISM-H3-BF16-CloudTest-20260831\source-models",
    [string]$Proxy = "http://127.0.0.1:7890",
    [int]$MaxAttempts = 100
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$spec = if ($Model -eq "FL2VA") {
    [pscustomobject]@{
        FileName = "minimax_h3_fl2va_pruned_bf16.safetensors"
        Sha256 = "A32572FB90B5508B201EC7C2EDDCC184B13DDFD3C6F6D2CF06A0B46535D541B4"
    }
} else {
    [pscustomobject]@{
        FileName = "minimax_h3_ref2va_pruned_bf16.safetensors"
        Sha256 = "37C0DA793E20CA735272EC2BE655F08A2E10F97A3EC8FDFB40F5B39A736ED6FE"
    }
}

$expectedBytes = [int64]40225724176
$root = [IO.Path]::GetFullPath($DestinationRoot).TrimEnd("\")
[IO.Directory]::CreateDirectory($root) | Out-Null
$target = Join-Path $root $spec.FileName
$url = "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/" + $spec.FileName
$logRoot = Join-Path $root "download-logs"
[IO.Directory]::CreateDirectory($logRoot) | Out-Null

for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
    if ((Test-Path -LiteralPath $target -PathType Leaf) -and -not (Test-Path -LiteralPath ($target + ".aria2") -PathType Leaf)) {
        $item = Get-Item -LiteralPath $target
        if ([int64]$item.Length -ne $expectedBytes) {
            throw "Completed file size mismatch: $($spec.FileName)"
        }
        $hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
        if ($hash -ne [string]$spec.Sha256) {
            throw "Completed file SHA-256 mismatch: $($spec.FileName)"
        }
        Write-Output "$Model download and SHA-256 verification complete."
        exit 0
    }

    $attemptLog = Join-Path $logRoot ("$($Model.ToLowerInvariant())-attempt-{0:D3}.log" -f $attempt)
    Write-Output "$Model resume attempt $attempt/$MaxAttempts"
    $headers = @(& curl.exe -sS -I --proxy $Proxy --connect-timeout 10 --max-time 20 $url 2>$null)
    $locationLine = @($headers | Where-Object { $_ -match '^Location:' } | Select-Object -Last 1)
    if ($LASTEXITCODE -ne 0 -or $locationLine.Count -ne 1) {
        Write-Output "$Model source endpoint is temporarily unavailable; retaining the same control file."
        Start-Sleep -Seconds 5
        continue
    }
    $downloadUrl = ([string]$locationLine[0] -replace '^Location:\s*', '').Trim()
    $arguments = @(
        "--all-proxy=$Proxy",
        "--continue=true",
        "--max-connection-per-server=8",
        "--split=8",
        "--min-split-size=16M",
        "--file-allocation=none",
        "--allow-overwrite=true",
        "--auto-file-renaming=false",
        "--max-tries=1",
        "--retry-wait=0",
        "--connect-timeout=20",
        "--timeout=45",
        "--lowest-speed-limit=256K",
        "--summary-interval=30",
        "--console-log-level=error",
        "--download-result=hide",
        "--dir=$root",
        "--out=$($spec.FileName)",
        $downloadUrl
    )
    & aria2c.exe @arguments *> $attemptLog
    $transferExitCode = $LASTEXITCODE
    if ($transferExitCode -eq 0 -and -not (Test-Path -LiteralPath ($target + ".aria2") -PathType Leaf)) { continue }

    $raw = if (Test-Path -LiteralPath $attemptLog) { Get-Content -LiteralPath $attemptLog -Raw -ErrorAction SilentlyContinue } else { "" }
    $matches = [regex]::Matches($raw, '(?<done>[0-9.]+(?:MiB|GiB))/(?<total>[0-9.]+GiB)\((?<percent>\d+)%\)')
    if ($matches.Count -gt 0) {
        $last = $matches[$matches.Count - 1]
        Write-Output ("$Model checkpoint: {0}/{1} ({2}%)" -f $last.Groups["done"].Value, $last.Groups["total"].Value, $last.Groups["percent"].Value)
    } else {
        Write-Output "$Model transfer paused before a progress checkpoint; resuming the same control file."
    }
    Start-Sleep -Seconds 3
}

throw "$Model download did not finish within $MaxAttempts resume attempts."
