[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)] [string]$BaseDirectory,
    [Parameter(Mandatory = $true)] [string]$PythonPath,
    [Parameter(Mandatory = $true)] [string]$ComfyMainPath,
    [int]$Port = 8197
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$baseFull = [IO.Path]::GetFullPath($BaseDirectory)
$pythonFull = [IO.Path]::GetFullPath($PythonPath)
$mainFull = [IO.Path]::GetFullPath($ComfyMainPath)
if (-not (Test-Path -LiteralPath $baseFull -PathType Container)) { throw "Base directory is missing: $baseFull" }
if (-not (Test-Path -LiteralPath $pythonFull -PathType Leaf)) { throw "Python is missing: $pythonFull" }
if (-not (Test-Path -LiteralPath $mainFull -PathType Leaf)) { throw "ComfyUI main.py is missing: $mainFull" }
if ($Port -lt 1024 -or $Port -gt 65535) { throw "Unsafe smoke-test port: $Port" }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    throw "Smoke-test port is already in use: $Port"
}

$stdout = Join-Path $baseFull "comfy.stdout.log"
$stderr = Join-Path $baseFull "comfy.stderr.log"
$extraSite = Join-Path $baseFull "site-packages"
$wrapperPath = Join-Path $PSScriptRoot "comfy-extra-site-wrapper.py"
if (-not (Test-Path -LiteralPath $wrapperPath -PathType Leaf)) { throw "Python wrapper is missing: $wrapperPath" }
$process = $null
try {
    $arguments = @(
        "-s",
        $wrapperPath,
        $extraSite,
        $mainFull,
        "--base-directory", $baseFull,
        "--listen", "127.0.0.1",
        "--port", [string]$Port,
        "--disable-auto-launch",
        "--cpu",
        "--cache-none"
    )
    $process = Start-Process -FilePath $pythonFull -ArgumentList $arguments -RedirectStandardOutput $stdout -RedirectStandardError $stderr -WindowStyle Hidden -PassThru
    $deadline = [DateTimeOffset]::Now.AddSeconds(90)
    $objectInfo = $null
    while ([DateTimeOffset]::Now -lt $deadline) {
        Start-Sleep -Milliseconds 500
        try {
            $objectInfo = Invoke-RestMethod -Uri "http://127.0.0.1:${Port}/object_info" -TimeoutSec 2
            break
        } catch {
            if ($process.HasExited) { break }
        }
    }
    if ($null -eq $objectInfo) {
        $tail = if (Test-Path -LiteralPath $stderr) { (Get-Content -LiteralPath $stderr -Tail 80) -join [Environment]::NewLine } else { "" }
        throw "Smoke backend did not become ready. ${tail}"
    }
    $unetNode = $objectInfo.PSObject.Properties["UnetLoaderGGUF"]
    $clipNode = $objectInfo.PSObject.Properties["CLIPLoaderGGUF"]
    [pscustomobject][ordered]@{
        passed = ($null -ne $unetNode -and $null -ne $clipNode)
        unet_loader_gguf = ($null -ne $unetNode)
        clip_loader_gguf = ($null -ne $clipNode)
        unet_model_count = if ($null -ne $unetNode) { @($unetNode.Value.input.required.unet_name[0]).Count } else { 0 }
        clip_model_count = if ($null -ne $clipNode) { @($clipNode.Value.input.required.clip_name[0]).Count } else { 0 }
        port = $Port
        python_path = $pythonFull
        base_directory = $baseFull
    } | ConvertTo-Json -Depth 4
} finally {
    if ($null -ne $process -and -not $process.HasExited) {
        Stop-Process -Id $process.Id -Force
        $null = $process.WaitForExit(10000)
    }
}
