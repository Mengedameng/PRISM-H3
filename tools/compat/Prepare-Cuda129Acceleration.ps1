[CmdletBinding()]
param(
    [string]$BuildRoot = "E:\PRISM-H3-Compat-Build\cuda129-57680",
    [string]$SourceArchive = "E:\ChatGPT\minimax\packaging\unified-v05-build\components\PRISM-H3_Unified-Acceleration-H3_2026-08-08_v01_candidate.7z",
    [string]$SevenZip = "E:\ChatGPT\minimax\packaging\unified-v11\tools\7za.exe",
    [switch]$ResetStage
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$allowedRoot = [IO.Path]::GetFullPath("E:\PRISM-H3-Compat-Build\cuda129-57680").TrimEnd("\")
$build = [IO.Path]::GetFullPath($BuildRoot).TrimEnd("\")
if (-not $build.Equals($allowedRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw "BuildRoot must be the isolated compatibility build root: $allowedRoot"
}
foreach ($required in @($SourceArchive, $SevenZip)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Required file is missing: $required" }
}

$sourceHash = (Get-FileHash -LiteralPath $SourceArchive -Algorithm SHA256).Hash
if ($sourceHash -ne "220E51D1315FA116F85379D9A31C1743310289EA6B9FBD7ACC2531C25B88C74B") {
    throw "Sealed source acceleration archive hash mismatch: $sourceHash"
}

$stage = Join-Path $build "acceleration-stage"
if (Test-Path -LiteralPath $stage) {
    if (-not $ResetStage) { throw "Acceleration stage already exists; pass -ResetStage to rebuild only this isolated stage: $stage" }
    $resolvedStage = [IO.Path]::GetFullPath($stage).TrimEnd("\")
    if (-not $resolvedStage.Equals((Join-Path $allowedRoot "acceleration-stage"), [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to remove an unexpected stage path: $resolvedStage"
    }
    Remove-Item -LiteralPath $resolvedStage -Recurse -Force
}
[IO.Directory]::CreateDirectory($stage) | Out-Null

& $SevenZip x $SourceArchive ("-o" + $stage) -y | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Failed to extract the sealed acceleration source archive." }

$oldManifest = Join-Path $stage "COMPONENT_PAYLOAD_MANIFEST.json"
if (Test-Path -LiteralPath $oldManifest -PathType Leaf) { Remove-Item -LiteralPath $oldManifest -Force }

$runtime = Join-Path $build "runtime-stage\payload\backend\ComfyUI-H3"
$python = Join-Path $runtime "python_embeded\python.exe"
if (-not (Test-Path -LiteralPath $python -PathType Leaf)) { throw "Compatibility runtime Python is missing: $python" }

$wheelRoot = Join-Path $build "wheels"
$packages = @(
    [pscustomobject]@{
        Name = "sageattention-2.2.0+cu128torch2.8.0-cp313-cp313-win_amd64.whl"
        Sha256 = "107F4DAB43A722AFB2913B19E9967E80D413856905384971DF107F5126F112DC"
        Purpose = "SageAttention 2.2.0 for Python 3.13 / Torch 2.8 / CUDA 12.x / sm_120"
    },
    [pscustomobject]@{
        Name = "triton_windows-3.4.0.post21-cp313-cp313-win_amd64.whl"
        Sha256 = "C211C3025FEE1CF4E9AB146CDA6629933DE3B8B60E4C7BB148CF431C55CB570E"
        Purpose = "Triton Windows version matched to Torch 2.8"
    }
)
foreach ($package in $packages) {
    $path = Join-Path $wheelRoot $package.Name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required wheel is missing: $path" }
    $actual = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
    if ($actual -ne $package.Sha256) { throw "Wheel hash mismatch: $($package.Name) expected=$($package.Sha256) actual=$actual" }
}

$sitePackages = Join-Path $stage "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages"
[IO.Directory]::CreateDirectory($sitePackages) | Out-Null
$wheelPaths = @($packages | ForEach-Object { Join-Path $wheelRoot $_.Name })
& $python -m pip install --no-index --no-deps --target $sitePackages @wheelPaths
if ($LASTEXITCODE -ne 0) { throw "Failed to stage SageAttention/Triton wheels." }

# Do not ship bytecode compiled against the CUDA 13 development runtime.
Get-ChildItem -LiteralPath $stage -Directory -Recurse -Force -Filter "__pycache__" | Sort-Object FullName -Descending | ForEach-Object {
    if (-not $_.FullName.StartsWith($stage, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe bytecode path: $($_.FullName)" }
    Remove-Item -LiteralPath $_.FullName -Recurse -Force
}
Get-ChildItem -LiteralPath $stage -File -Recurse -Force -Filter "*.pyc" | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }

$lora = Join-Path $stage "payload\backend\ComfyUI-H3\ComfyUI\models\loras\minimax_h3_turbo_4step_ema_ckpt850.safetensors"
if (-not (Test-Path -LiteralPath $lora -PathType Leaf)) { throw "Turbo LoRA is missing from the source acceleration component: $lora" }

$source = [pscustomobject][ordered]@{
    schema_version = 1
    component_id = "unified-acceleration-h3-compat576-cu129-torch280"
    source_acceleration_archive = [pscustomobject][ordered]@{
        name = [IO.Path]::GetFileName($SourceArchive)
        sha256 = $sourceHash
    }
    runtime_contract = [pscustomobject][ordered]@{
        python = "3.13"
        torch = "2.8.0+cu129"
        cuda_runtime = "12.9"
        cuda_binary_compatibility = "SageAttention wheel built with CUDA 12.8; CUDA 12 minor-version compatibility used with cu129 runtime"
        triton_windows = "3.4.0.post21"
        sageattention = "2.2.0+cu128torch2.8.0"
        target_gpu = "RTX 5090 / sm_120"
    }
    wheels = @($packages | ForEach-Object {
        [pscustomobject][ordered]@{ name = $_.Name; sha256 = $_.Sha256; purpose = $_.Purpose }
    })
    nodes = @("MiniMaxH3MemoryEfficientSageAttentionPatch", "SpectrumApplyMiniMaxH3", "MiniMaxH3TurboLoRA", "MiniMaxH3TurboSampler")
    turbo_lora = [pscustomobject][ordered]@{
        name = [IO.Path]::GetFileName($lora)
        bytes = [int64](Get-Item -LiteralPath $lora).Length
        sha256 = (Get-FileHash -LiteralPath $lora -Algorithm SHA256).Hash
    }
    required_preclean = @("python_embeded\Lib\site-packages\triton", "python_embeded\Lib\site-packages\triton_windows-*.dist-info", "python_embeded\Lib\site-packages\sageattention", "python_embeded\Lib\site-packages\sageattention-*.dist-info")
    generated_at = [DateTimeOffset]::Now.ToString("o")
}
$sourcePath = Join-Path $stage "ACCELERATION_BUILD_SOURCE.json"
[IO.File]::WriteAllText($sourcePath, (($source | ConvertTo-Json -Depth 8) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))

[pscustomobject][ordered]@{
    status = "acceleration_stage_prepared"
    stage = $stage
    sageattention_wheel = $packages[0].Name
    triton_wheel = $packages[1].Name
    turbo_lora_bytes = [int64](Get-Item -LiteralPath $lora).Length
} | ConvertTo-Json
