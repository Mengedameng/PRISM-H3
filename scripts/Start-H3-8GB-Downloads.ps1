[CmdletBinding()]
param(
    [string]$WorkRoot = "D:\PRISM-H3-8GB-work"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$workFull = [IO.Path]::GetFullPath($WorkRoot)
$logs = Join-Path $workFull "logs\segmented"
[IO.Directory]::CreateDirectory($logs) | Out-Null
$downloader = Join-Path $PSScriptRoot "Download-SegmentedFile.ps1"
if (-not (Test-Path -LiteralPath $downloader -PathType Leaf)) { throw "Downloader is missing: $downloader" }

$jobs = @(
    [pscustomobject]@{
        name = "FL2VA"
        arguments = @(
            "-Uri", "https://huggingface.co/Abiray/MiniMax-H3-GGUF/resolve/8da9bb6ba9d55b4c908a86b743fca92998ce5fb2/unet/MiniMax-H3-FL2VA-Q3_K_M.gguf?download=true",
            "-ExpectedBytes", "15567048992",
            "-ExpectedSha256", "5cf5285fbedf870ce4e74b49cd3d14b8d508a59ea5be8fa8699a4d4f728c41df",
            "-Destination", (Join-Path $workFull "downloads\MiniMax-H3-FL2VA-Q3_K_M.gguf"),
            "-AllowedRoot", $workFull,
            "-ChunkMiB", "64",
            "-Concurrency", "8",
            "-ProxyMode", "Direct"
        )
    },
    [pscustomobject]@{
        name = "TEXT"
        arguments = @(
            "-Uri", "https://huggingface.co/Abiray/MiniMax-H3-GGUF/resolve/8da9bb6ba9d55b4c908a86b743fca92998ce5fb2/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf?download=true",
            "-ExpectedBytes", "14576977960",
            "-ExpectedSha256", "ccfaa8d786cafce211cb4cd3ab69b64a5240f124eb237d62c0178e58d3ba5121",
            "-Destination", (Join-Path $workFull "downloads\qwen3vl_32b_minimax_h3-Q4_K_M.gguf"),
            "-AllowedRoot", $workFull,
            "-ChunkMiB", "64",
            "-Concurrency", "8",
            "-ProxyMode", "Socks5",
            "-Proxy", "127.0.0.1:10808"
        )
    }
)

$started = foreach ($job in $jobs) {
    $stdout = Join-Path $logs ($job.name + ".stdout.log")
    $stderr = Join-Path $logs ($job.name + ".stderr.log")
    $arguments = @(
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy", "Bypass",
        "-File", $downloader
    ) + @($job.arguments)
    $process = Start-Process -FilePath "powershell.exe" -ArgumentList $arguments -RedirectStandardOutput $stdout -RedirectStandardError $stderr -WindowStyle Hidden -PassThru
    [pscustomobject]@{ name = $job.name; pid = $process.Id; started_at = [DateTimeOffset]::Now.ToString("o"); stdout = $stdout; stderr = $stderr }
}

$pidPath = Join-Path $logs "processes.json"
[IO.File]::WriteAllText($pidPath, (($started | ConvertTo-Json -Depth 4) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))
$started | ConvertTo-Json -Depth 4
