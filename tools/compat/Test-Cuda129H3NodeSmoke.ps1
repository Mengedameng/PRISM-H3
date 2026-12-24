[CmdletBinding()]
param(
    [string]$RuntimeRoot = "E:\PRISM-H3-Compat-Build\cuda129-57680\runtime-stage\payload\backend\ComfyUI-H3",
    [string]$AccelerationStageRoot = "",
    [int]$Port = 8196
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$runtime = [IO.Path]::GetFullPath($RuntimeRoot).TrimEnd("\")
$allowedRoot = [IO.Path]::GetFullPath("E:\PRISM-H3-Compat-Build\cuda129-57680").TrimEnd("\")
if (-not $runtime.StartsWith($allowedRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw "RuntimeRoot must stay inside the isolated compatibility build root: $runtime"
}
if ($Port -lt 1024 -or $Port -gt 65535) { throw "Unsafe smoke-test port: $Port" }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    throw "Smoke-test port is already in use: $Port"
}

$python = Join-Path $runtime "python_embeded\python.exe"
$main = Join-Path $runtime "ComfyUI\main.py"
foreach ($required in @($python, $main)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Required file is missing: $required" }
}

# ComfyUI enumerates this directory unconditionally during pre-startup. The
# delivery runtime intentionally contains no third-party custom nodes yet, but
# the empty directory itself is still part of the required runtime structure.
[IO.Directory]::CreateDirectory((Join-Path $runtime "ComfyUI\custom_nodes")) | Out-Null

$logRoot = Join-Path $allowedRoot "smoke-logs"
[IO.Directory]::CreateDirectory($logRoot) | Out-Null
$stdout = Join-Path $logRoot "cuda129-h3-node-smoke.stdout.log"
$stderr = Join-Path $logRoot "cuda129-h3-node-smoke.stderr.log"
$process = $null
$junctions = @()
$pathBridge = $null
$oldPythonPath = $env:PYTHONPATH
$oldTritonCache = $env:TRITON_CACHE_DIR
try {
    $requiredNodes = @(
        "EmptyMiniMaxH3LatentAV",
        "MiniMaxH3ImageToVideo",
        "MiniMaxH3ReferenceToVideo"
    )
    if (-not [string]::IsNullOrWhiteSpace($AccelerationStageRoot)) {
        $accelerationStage = [IO.Path]::GetFullPath($AccelerationStageRoot).TrimEnd("\")
        if (-not $accelerationStage.StartsWith($allowedRoot, [StringComparison]::OrdinalIgnoreCase)) {
            throw "AccelerationStageRoot must stay inside the isolated compatibility build root: $accelerationStage"
        }
        $overlay = Join-Path $accelerationStage "payload\backend\ComfyUI-H3"
        $overlayNodes = Join-Path $overlay "ComfyUI\custom_nodes"
        $overlaySitePackages = Join-Path $overlay "python_embeded\Lib\site-packages"
        foreach ($nodeDirectory in @("ComfyUI-KJNodes", "ComfyUI-Spectrum-MiniMax-H3", "ComfyUI-MiniMax-H3-Turbo")) {
            $source = Join-Path $overlayNodes $nodeDirectory
            $link = Join-Path $runtime "ComfyUI\custom_nodes\$nodeDirectory"
            if (-not (Test-Path -LiteralPath $source -PathType Container)) { throw "Acceleration node source is missing: $source" }
            if (Test-Path -LiteralPath $link) { throw "Refusing to replace an existing runtime custom node: $link" }
            New-Item -ItemType Junction -Path $link -Target $source | Out-Null
            $junctions += $link
        }
        $env:PYTHONPATH = if ([string]::IsNullOrWhiteSpace($oldPythonPath)) { $overlaySitePackages } else { $overlaySitePackages + ";" + $oldPythonPath }
        # Embedded Python uses an isolated ._pth file and ignores PYTHONPATH.
        # A temporary .pth bridge keeps the overlay separate while making it
        # visible to the smoke-test process. It is removed in finally.
        $runtimeSitePackages = Join-Path $runtime "python_embeded\Lib\site-packages"
        $pathBridge = Join-Path $runtimeSitePackages "prism_h3_compat_acceleration_test.pth"
        if (Test-Path -LiteralPath $pathBridge) { throw "Temporary acceleration path bridge already exists: $pathBridge" }
        [IO.File]::WriteAllText($pathBridge, $overlaySitePackages + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
        $env:TRITON_CACHE_DIR = Join-Path $allowedRoot "triton-cache"
        [IO.Directory]::CreateDirectory($env:TRITON_CACHE_DIR) | Out-Null
        $requiredNodes += @(
            "MiniMaxH3MemoryEfficientSageAttentionPatch",
            "SpectrumApplyMiniMaxH3",
            "MiniMaxH3TurboLoRA",
            "MiniMaxH3TurboSampler"
        )
    }
    $arguments = @(
        "-s",
        $main,
        "--windows-standalone-build",
        "--fast-disk",
        "--listen", "127.0.0.1",
        "--port", [string]$Port,
        "--disable-auto-launch",
        "--cache-none"
    )
    $process = Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $runtime -RedirectStandardOutput $stdout -RedirectStandardError $stderr -WindowStyle Hidden -PassThru
    $deadline = [DateTimeOffset]::Now.AddSeconds(120)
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
        $tail = if (Test-Path -LiteralPath $stderr) { (Get-Content -LiteralPath $stderr -Tail 100) -join [Environment]::NewLine } else { "" }
        throw "CUDA 12.9 smoke backend did not become ready. ${tail}"
    }

    $nodeResults = [ordered]@{}
    foreach ($node in $requiredNodes) {
        $nodeResults[$node] = ($null -ne $objectInfo.PSObject.Properties[$node])
    }
    $passed = -not ($nodeResults.Values -contains $false)
    [pscustomobject][ordered]@{
        passed = $passed
        port = $Port
        process_id = $process.Id
        required_nodes = $nodeResults
        sage_node_present = ($null -ne $objectInfo.PSObject.Properties["MiniMaxH3MemoryEfficientSageAttentionPatch"])
        spectrum_node_present = ($null -ne $objectInfo.PSObject.Properties["SpectrumApplyMiniMaxH3"])
        turbo_lora_node_present = ($null -ne $objectInfo.PSObject.Properties["MiniMaxH3TurboLoRA"])
        turbo_sampler_node_present = ($null -ne $objectInfo.PSObject.Properties["MiniMaxH3TurboSampler"])
        stdout = $stdout
        stderr = $stderr
    } | ConvertTo-Json -Depth 5
    if (-not $passed) { throw "One or more required MiniMax H3 nodes are missing." }
} finally {
    if ($null -ne $process -and -not $process.HasExited) {
        Stop-Process -Id $process.Id -Force
        $null = $process.WaitForExit(10000)
    }
    foreach ($junction in @($junctions | Sort-Object -Descending)) {
        if (Test-Path -LiteralPath $junction) {
            $item = Get-Item -LiteralPath $junction -Force
            if ($item.LinkType -ne "Junction") { throw "Refusing to remove a non-junction path: $junction" }
            [IO.Directory]::Delete($junction)
        }
    }
    if ($null -ne $pathBridge -and (Test-Path -LiteralPath $pathBridge -PathType Leaf)) {
        Remove-Item -LiteralPath $pathBridge -Force
    }
    $env:PYTHONPATH = $oldPythonPath
    $env:TRITON_CACHE_DIR = $oldTritonCache
}
