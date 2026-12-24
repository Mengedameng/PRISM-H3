[CmdletBinding()]
param()

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$sourceRoot = Join-Path $workspace "packaging\sage-repair-win19045-v03\source"
$buildRoot = Join-Path $workspace "packaging\sage-repair-win19045-v03\build"
$deliveryRoot = Join-Path $workspace "packaging\deliverables\PRISM-H3_Win19045-6456_RTX4060Ti_SageAttention_2026-08-29_v03_candidate"
$packageName = "PRISM-H3_Win19045-6456_RTX4060Ti_SageAttention_2026-08-29_v03_candidate"
$stageRoot = Join-Path $buildRoot $packageName
$payloadStage = Join-Path $buildRoot "payload-stage"
$extractRoot = Join-Path $buildRoot "source-extract"
$sevenZip = Join-Path $workspace "packaging\unified-v14\tools\7za.exe"
$sourceArchive = Join-Path $workspace "packaging\deliverables\PRISM-H3_Compat57680_Full_2026-08-10_v02_test-candidate\component-update-only\PRISM-H3_Compat57680-Acceleration-H3-CUDA12-Torch280_2026-08-10_v02_test.7z"
$payloadArchiveName = "PRISM-H3_SageAttention220_Triton340_Torch280_CUDA129_2026-08-29_v03.7z"
$componentId = "PRISM-H3-WIN19045-RTX4060TI-SAGE220-TRITON340-VCREDIST-V03"

foreach ($required in @($sourceRoot, $sevenZip, $sourceArchive)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required build input is missing: $required" }
}
$sourceItem = Get-Item -LiteralPath $sourceArchive
if ([int64]$sourceItem.Length -ne 605750953) { throw "Source acceleration archive size changed." }
$sourceHash = (Get-FileHash -LiteralPath $sourceArchive -Algorithm SHA256).Hash.ToUpperInvariant()
if ($sourceHash -ne "2103E4A3EF0766791D3CC8BCFD378CA1F9620652049C7887247ADA321404CCED") { throw "Source acceleration archive hash changed." }

foreach ($target in @($buildRoot, $deliveryRoot)) {
    $full = [IO.Path]::GetFullPath($target)
    $allowed = [IO.Path]::GetFullPath((Join-Path $workspace "packaging")).TrimEnd("\") + "\"
    if (-not $full.StartsWith($allowed, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe build cleanup target: $full" }
    if (Test-Path -LiteralPath $full) { Remove-Item -LiteralPath $full -Recurse -Force }
    [IO.Directory]::CreateDirectory($full) | Out-Null
}
[IO.Directory]::CreateDirectory($extractRoot) | Out-Null
[IO.Directory]::CreateDirectory($payloadStage) | Out-Null
[IO.Directory]::CreateDirectory($stageRoot) | Out-Null

$includePaths = @(
    "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\sageattention\*",
    "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\sageattention-2.2.0+cu128torch2.8.0.dist-info\*",
    "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\triton\*",
    "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\triton_windows-3.4.0.post21.dist-info\*"
)
$arguments = @("x", $sourceArchive, ("-o" + $extractRoot), "-y", "-aoa", "-bso1", "-bsp0", "-bse1") + $includePaths
& $sevenZip $arguments
if ($LASTEXITCODE -ne 0) { throw "Selected Sage/Triton extraction failed: $LASTEXITCODE" }
$sourceSitePackages = Join-Path $extractRoot "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages"
foreach ($name in @("sageattention", "sageattention-2.2.0+cu128torch2.8.0.dist-info", "triton", "triton_windows-3.4.0.post21.dist-info")) {
    $source = Join-Path $sourceSitePackages $name
    if (-not (Test-Path -LiteralPath $source -PathType Container)) { throw "Extracted package directory is missing: $name" }
    Copy-Item -LiteralPath $source -Destination (Join-Path $payloadStage $name) -Recurse
}
foreach ($cache in @(Get-ChildItem -LiteralPath $payloadStage -Recurse -Directory -Filter "__pycache__" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending)) {
    Remove-Item -LiteralPath $cache.FullName -Recurse -Force
}

$payloadEntries = @(Get-ChildItem -LiteralPath $payloadStage -Recurse -File | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = $_.FullName.Substring($payloadStage.Length + 1).Replace("/", "\")
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToUpperInvariant()
    }
} | Sort-Object relative_path)
foreach ($required in @("sageattention\_qattn_sm89.cp313-win_amd64.pyd", "sageattention\core.py", "triton\_C\libtriton.pyd")) {
    if (-not ($payloadEntries.relative_path -contains $required)) { throw "Required payload file is missing: $required" }
}

$payloadManifest = [pscustomobject][ordered]@{
    schema_version = 1
    component_id = $componentId
    source_archive_sha256 = $sourceHash
    file_count = $payloadEntries.Count
    total_bytes = [int64](($payloadEntries | Measure-Object size_bytes -Sum).Sum)
    files = $payloadEntries
}
[IO.File]::WriteAllText((Join-Path $payloadStage "PAYLOAD_MANIFEST.json"), (($payloadManifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))

$payloadArchive = Join-Path $stageRoot $payloadArchiveName
Push-Location $payloadStage
try {
    & $sevenZip a -t7z $payloadArchive "*" -mx=9 -m0=lzma2 -ms=on
    if ($LASTEXITCODE -ne 0) { throw "Payload archive build failed: $LASTEXITCODE" }
} finally { Pop-Location }

foreach ($name in @("APPLY_SAGE_COMPONENT.cmd", "ROLLBACK_SAGE_COMPONENT.cmd", "Apply-PRISMH3-SageComponent.ps1", "Rollback-PRISMH3-SageComponent.ps1", "CUSTOMER_INSTRUCTIONS.txt")) {
    Copy-Item -LiteralPath (Join-Path $sourceRoot $name) -Destination $stageRoot
}
[IO.Directory]::CreateDirectory((Join-Path $stageRoot "tools")) | Out-Null
Copy-Item -LiteralPath $sevenZip -Destination (Join-Path $stageRoot "tools\7za.exe")
foreach ($scriptName in @("Apply-PRISMH3-SageComponent.ps1", "Rollback-PRISMH3-SageComponent.ps1")) {
    $scriptPath = Join-Path $stageRoot $scriptName
    $scriptText = [IO.File]::ReadAllText($scriptPath, [Text.Encoding]::UTF8)
    [IO.File]::WriteAllText($scriptPath, $scriptText, (New-Object Text.UTF8Encoding($true)))
}

$payloadItem = Get-Item -LiteralPath $payloadArchive
$packageManifest = [pscustomobject][ordered]@{
    schema_version = 1
    component_id = $componentId
    status = "target_specific_candidate"
    generated_at = [DateTimeOffset]::Now.ToString("o")
    target = [pscustomobject][ordered]@{
        install_root = "D:\H3"
        windows_build = "19045.6456"
        gpu = "NVIDIA GeForce RTX 4060 Ti"
        driver = "616.56"
        torch = "2.8.0+cu129"
        cuda_runtime = "12.9"
        cuda_arch = "sm89"
    }
    payload_archive = [pscustomobject][ordered]@{
        name = $payloadArchiveName
        bytes = [int64]$payloadItem.Length
        sha256 = (Get-FileHash -LiteralPath $payloadArchive -Algorithm SHA256).Hash.ToUpperInvariant()
        file_count = $payloadEntries.Count
        unpacked_bytes = [int64](($payloadEntries | Measure-Object size_bytes -Sum).Sum)
    }
    vcredist = [pscustomobject][ordered]@{
        architecture = "x64"
        minimum_file_version = "14.42.34438.0"
        official_url = "https://aka.ms/vc14/vc_redist.x64.exe"
        validation = "Microsoft Authenticode signature and System32 DLL versions"
        bundled = $false
    }
    component_versions = [pscustomobject][ordered]@{
        triton_windows = "3.4.0.post21"
        sageattention = "2.2.0+cu128torch2.8.0"
    }
    validation = @(
        "runtime receipt and file hashes",
        "official Microsoft VC++ x64 runtime",
        "app-local VC runtime deployment",
        "Triton 3.4 libtriton import",
        "CUDA capability sm89",
        "SageAttention architecture and binaries",
        "minimum Sage CUDA attention operation"
    )
    comfyui_started = $false
    model_generation_submitted = $false
}
[IO.File]::WriteAllText((Join-Path $stageRoot "PACKAGE_MANIFEST.json"), (($packageManifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))

$zipPath = Join-Path $deliveryRoot ($packageName + ".zip")
Push-Location $buildRoot
try {
    & $sevenZip a -tzip $zipPath $packageName -mx=0
    if ($LASTEXITCODE -ne 0) { throw "Delivery ZIP build failed: $LASTEXITCODE" }
} finally { Pop-Location }
$zipItem = Get-Item -LiteralPath $zipPath
$zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToUpperInvariant()
[IO.File]::WriteAllText((Join-Path $deliveryRoot "SHA256SUMS.txt"), ($zipHash + "  " + $zipItem.Name + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))
Copy-Item -LiteralPath $stageRoot -Destination (Join-Path $deliveryRoot "extract-check") -Recurse

[pscustomobject][ordered]@{
    status = "PASS"
    package = $zipPath
    bytes = [int64]$zipItem.Length
    sha256 = $zipHash
    payload_bytes = [int64]$payloadItem.Length
    payload_files = $payloadEntries.Count
    vcredist_bundled = $false
    model_generation_submitted = $false
} | ConvertTo-Json
