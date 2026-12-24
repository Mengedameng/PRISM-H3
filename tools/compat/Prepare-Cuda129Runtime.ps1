[CmdletBinding()]
param(
    [string]$StageRoot = "E:\PRISM-H3-Compat-Build\cuda129-57680\runtime-stage\payload\backend\ComfyUI-H3",
    [string]$WheelRoot = "E:\PRISM-H3-Compat-Build\cuda129-57680\wheels"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$stage = [IO.Path]::GetFullPath($StageRoot).TrimEnd("\")
$wheels = [IO.Path]::GetFullPath($WheelRoot).TrimEnd("\")
$allowedRoot = [IO.Path]::GetFullPath("E:\PRISM-H3-Compat-Build\cuda129-57680").TrimEnd("\")
if (-not $stage.StartsWith($allowedRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw "StageRoot must stay inside the isolated compatibility build root: $stage"
}

$python = Join-Path $stage "python_embeded\python.exe"
if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw "Staged Python is missing: $python"
}

$packages = @(
    [pscustomobject]@{
        Name = "torch-2.8.0+cu129-cp313-cp313-win_amd64.whl"
        Sha256 = "2CEF066F9759FF4D7868A8C3695AA60D9A878598ACB3685BB1EF2FDAC29DCD68"
    },
    [pscustomobject]@{
        Name = "torchvision-0.23.0+cu129-cp313-cp313-win_amd64.whl"
        Sha256 = "A486A0CEE466807A17749D0B916D52088343453DC911BAA20F0F459B2FA43C9A"
    },
    [pscustomobject]@{
        Name = "torchaudio-2.8.0+cu129-cp313-cp313-win_amd64.whl"
        Sha256 = "42B462E8DE400421C693DDBD3C88FDE5FBE2C2474C3E4A709DB99D635C512E79"
    },
    [pscustomobject]@{
        Name = "comfy_kitchen-0.2.26-py3-none-any.whl"
        Sha256 = "C945F5BE80D4FD1280C22F7219B496F3C1B42B268C59BFE0A7B8D83F6A3F0636"
    }
)

foreach ($package in $packages) {
    $path = Join-Path $wheels $package.Name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Required wheel is missing: $path"
    }
    $actual = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
    if ($actual -ne $package.Sha256) {
        throw "Wheel hash mismatch: $($package.Name) expected=$($package.Sha256) actual=$actual"
    }
}

$buildRoot = Split-Path -Parent (Split-Path -Parent $stage)
$env:TEMP = Join-Path $allowedRoot "temp"
$env:TMP = $env:TEMP
$env:PIP_CACHE_DIR = Join-Path $allowedRoot "pip-cache"
[IO.Directory]::CreateDirectory($env:TEMP) | Out-Null
[IO.Directory]::CreateDirectory($env:PIP_CACHE_DIR) | Out-Null

& $python -m pip uninstall -y torch torchvision torchaudio comfy-kitchen sageattention
if ($LASTEXITCODE -ne 0) { throw "Failed to remove CUDA 13 Python packages from the isolated stage." }

$wheelPaths = @($packages | ForEach-Object { Join-Path $wheels $_.Name })
& $python -m pip install --no-index --no-deps @wheelPaths
if ($LASTEXITCODE -ne 0) { throw "Failed to install CUDA 12.9 compatibility wheels." }

& $python -m pip check
if ($LASTEXITCODE -ne 0) { throw "pip check failed after CUDA 12.9 package replacement." }

& $python -c "import importlib.metadata as m, torch, torchvision, torchaudio; print('torch='+torch.__version__); print('cuda='+str(torch.version.cuda)); print('torchvision='+torchvision.__version__); print('torchaudio='+torchaudio.__version__); print('comfy-kitchen='+m.version('comfy-kitchen')); print('cuda_available='+str(torch.cuda.is_available()))"
if ($LASTEXITCODE -ne 0) { throw "CUDA 12.9 staged runtime import check failed." }

# The Windows PyTorch wheel contains multi-gigabyte static development
# libraries. They are not loaded by Python/ComfyUI at runtime and would nearly
# double the customer archive, so the compatibility delivery omits them.
$torchRoot = Join-Path $stage "python_embeded\Lib\site-packages\torch"
$staticLibraries = @(Get-ChildItem -LiteralPath $torchRoot -Recurse -File -Filter "*.lib" -Force)
foreach ($library in $staticLibraries) {
    if (-not $library.FullName.StartsWith($torchRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to prune a file outside the isolated torch package: $($library.FullName)"
    }
    Remove-Item -LiteralPath $library.FullName -Force
}
Write-Output ("pruned_static_libraries=" + $staticLibraries.Count)

Write-Output "compat_runtime_prepare=pass"
