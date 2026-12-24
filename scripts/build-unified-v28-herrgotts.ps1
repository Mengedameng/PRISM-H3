[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$baselineStage = Join-Path $repoRoot 'packaging\unified-v14-zero-stage\PRISM-H3_Unified-v14第0卷_2026-09-04_v27_TE核心兼容修复候选'
$herrgottsSource = Join-Path $repoRoot 'packaging\deliverables\herrgotts-h3-infinite-v121-20260816\Herrgotts-H3-Infinite-Continuation-Suite'
$assemblyRoot = Join-Path $repoRoot 'packaging\assembly\unified-v14-v28-herrgotts-component'
$componentStage = Join-Path $assemblyRoot 'component-stage'
$zeroStage = Join-Path $repoRoot 'packaging\unified-v14-zero-stage\PRISM-H3_Unified-v14第0卷_2026-09-04_v28_Herrgotts可选锚点候选'
$deliveryRoot = Join-Path $repoRoot 'packaging\交付\PRISM-H3_Unified安装器与Herrgotts组件_2026-09-04_v28_交付候选'
$componentName = 'PRISM-H3_Unified-Herrgotts-H3-Infinite-v1.2.1_2026-09-04_v02_optional-anchors.7z'
$zeroName = 'PRISM-H3_Unified一键安装与更新器_2026-09-04_v28_交付候选.zip'
$expectedNodesSha256 = '8EDBB06D84C5FB3784B372F29849FFD891BF84412FDA4C3BAB9C16C3AD068EE7'

foreach ($required in @($baselineStage, $herrgottsSource)) {
    if (-not (Test-Path -LiteralPath $required -PathType Container)) { throw "Missing build input: $required" }
}
foreach ($output in @($assemblyRoot, $zeroStage, $deliveryRoot)) {
    if (Test-Path -LiteralPath $output) { throw "Output already exists; refusing to overwrite: $output" }
}

$sevenZip = Join-Path $baselineStage 'tools\7za.exe'
if (-not (Test-Path -LiteralPath $sevenZip -PathType Leaf)) { throw "Missing bundled 7-Zip: $sevenZip" }
$nodesPath = Join-Path $herrgottsSource 'nodes.py'
if ((Get-FileHash -LiteralPath $nodesPath -Algorithm SHA256).Hash -ne $expectedNodesSha256) {
    throw 'Herrgotts nodes.py is not the accepted optional-anchor source.'
}

[IO.Directory]::CreateDirectory($componentStage) | Out-Null
$payloadTarget = Join-Path $componentStage 'payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite'
[IO.Directory]::CreateDirectory((Split-Path -Parent $payloadTarget)) | Out-Null
Copy-Item -LiteralPath $herrgottsSource -Destination $payloadTarget -Recurse

foreach ($noise in @(Get-ChildItem -LiteralPath $payloadTarget -Directory -Recurse -Force |
    Where-Object { $_.Name -in @('.git', '.github', '.pytest_cache', '__pycache__', 'tests', 'examples') } |
    Sort-Object { $_.FullName.Length } -Descending)) {
    foreach ($file in @(Get-ChildItem -LiteralPath $noise.FullName -File -Recurse -Force -ErrorAction SilentlyContinue)) {
        if ($file.IsReadOnly) { $file.IsReadOnly = $false }
    }
    [IO.Directory]::Delete($noise.FullName, $true)
}
foreach ($bytecode in @(Get-ChildItem -LiteralPath $payloadTarget -File -Recurse -Force -Filter '*.pyc')) {
    [IO.File]::Delete($bytecode.FullName)
}

$payloadRoot = Join-Path $componentStage 'payload'
$payloadFiles = @(Get-ChildItem -LiteralPath $payloadRoot -Recurse -File -Force | Sort-Object FullName)
$manifestFiles = @($payloadFiles | ForEach-Object {
    [pscustomobject][ordered]@{
        relative_path = 'payload\' + $_.FullName.Substring($payloadRoot.Length + 1).Replace('/', '\')
        size_bytes = [int64]$_.Length
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
})
$componentManifest = [pscustomobject][ordered]@{
    schema_version = 1
    component_id = 'unified-herrgotts-h3-infinite-v121'
    display_name = 'Herrgotts H3 Infinite v1.2.1'
    version = '1.2.1+prism.optional-anchors.20260904'
    license = 'GPL-3.0'
    target = 'payload/backend/ComfyUI-H3/ComfyUI/custom_nodes/Herrgotts-H3-Infinite-Continuation-Suite'
    supersedes = @('payload/backend/ComfyUI-H3/ComfyUI/custom_nodes/ComfyUI-H3-Motion-Context')
    notes = 'PRISM H3长视频续接组件；首帧、尾帧和参考图均按工作流需要选填。'
    files = $manifestFiles
}
[IO.File]::WriteAllText(
    (Join-Path $componentStage 'COMPONENT_PAYLOAD_MANIFEST.json'),
    ($componentManifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine,
    (New-Object Text.UTF8Encoding($false))
)

[IO.Directory]::CreateDirectory($deliveryRoot) | Out-Null
$componentDeliveryDir = Join-Path $deliveryRoot '10_Herrgotts长视频组件'
[IO.Directory]::CreateDirectory($componentDeliveryDir) | Out-Null
$componentArchive = Join-Path $componentDeliveryDir $componentName
Push-Location $componentStage
try {
    & $sevenZip a -t7z $componentArchive '*' '-mx=9' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Component archive creation failed: $LASTEXITCODE" }
} finally { Pop-Location }
& $sevenZip t $componentArchive | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Component archive integrity check failed: $LASTEXITCODE" }

$componentItem = Get-Item -LiteralPath $componentArchive
$componentSha256 = (Get-FileHash -LiteralPath $componentArchive -Algorithm SHA256).Hash
$installedBytes = [int64](($payloadFiles | Measure-Object -Property Length -Sum).Sum)

Copy-Item -LiteralPath $baselineStage -Destination $zeroStage -Recurse
$catalogPath = Join-Path $zeroStage 'COMPONENT_CATALOG.json'
$catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding UTF8 | ConvertFrom-Json
$component = @($catalog.components | Where-Object { [string]$_.id -eq 'herrgotts-h3-infinite-v121' })
if ($component.Count -ne 1) { throw 'Herrgotts catalog entry is missing or duplicated.' }
$component[0].installed_bytes = $installedBytes
$component[0].archive_first = $componentName
$component[0].files = @([pscustomobject][ordered]@{
    name = $componentName
    aliases = @('10_' + $componentName)
    bytes = [int64]$componentItem.Length
    sha256 = $componentSha256
})
[IO.File]::WriteAllText($catalogPath, ($catalog | ConvertTo-Json -Depth 10) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

$manifestScriptPath = Join-Path $zeroStage 'New-UnifiedZeroManifest.ps1'
$manifestScriptText = [IO.File]::ReadAllText($manifestScriptPath)
$manifestScriptText = $manifestScriptText.Replace(
    'PRISM-H3-UNIFIED-ZERO-2026-09-04-v14-v27-te-core-integrity-compat',
    'PRISM-H3-UNIFIED-ZERO-2026-09-04-v14-v28-herrgotts-optional-anchors'
)
$manifestScriptText = $manifestScriptText.Replace(
    '"te_speed_patched_core_integrity_compat"',
    '"te_speed_patched_core_integrity_compat"' + [Environment]::NewLine + '        "herrgotts_optional_anchor_component_v02"'
)
[IO.File]::WriteAllText($manifestScriptPath, $manifestScriptText, (New-Object Text.UTF8Encoding($false)))

$guidePath = Join-Path $zeroStage '组件编号文件夹说明.txt'
$guideText = [IO.File]::ReadAllText($guidePath).Replace('Unified v14 v19', 'Unified v14 v28')
$guideText += [Environment]::NewLine + '第10组件必须使用2026-09-04 v02 optional-anchors归档；旧2026-08-16 v01归档与当前无锚点工作流不匹配。' + [Environment]::NewLine
[IO.File]::WriteAllText($guidePath, $guideText, (New-Object Text.UTF8Encoding($false)))

$testResultsPath = Join-Path $zeroStage 'TEST_RESULTS_UNIFIED_v14.json'
$testResults = Get-Content -LiteralPath $testResultsPath -Raw -Encoding UTF8 | ConvertFrom-Json
$testResults.release = 'Unified v14 v28 Herrgotts optional-anchor component candidate'
$testResults.validation.component_catalog_contract = 'Herrgotts v02 optional-anchor archive hash-locked; remaining long-term components unchanged'
$testResults.validation | Add-Member -NotePropertyName herrgotts_component_archive -NotePropertyValue 'pending_post_build_verification' -Force
$testResults.validation | Add-Member -NotePropertyName old_herrgotts_receipt_upgrade -NotePropertyValue 'pending_post_build_verification' -Force
[IO.File]::WriteAllText($testResultsPath, ($testResults | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

& $manifestScriptPath -Root $zeroStage | Out-Null
$zeroArchive = Join-Path $deliveryRoot $zeroName
Push-Location $zeroStage
try {
    & $sevenZip a -tzip $zeroArchive '*' '-mx=9' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Zero-volume ZIP creation failed: $LASTEXITCODE" }
} finally { Pop-Location }
& $sevenZip t $zeroArchive | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Zero-volume ZIP integrity check failed: $LASTEXITCODE" }

$zeroItem = Get-Item -LiteralPath $zeroArchive
$zeroSha256 = (Get-FileHash -LiteralPath $zeroArchive -Algorithm SHA256).Hash
$instructions = @"
网盘只替换两处：
1. 用 $zeroName 替换旧的一键安装器 ZIP。
2. 删除“10_Herrgotts长视频组件”里的旧 2026-08-16 v01 归档，放入 $componentName。

其余长期复用组件保持不变。安装或更新前关闭 PRISM H3 控制台与 ComfyUI。
更新完成后重启后端，只做一次最小无首帧、无尾帧续接验证；不要重复提交失败任务。
"@
[IO.File]::WriteAllText((Join-Path $deliveryRoot '网盘替换说明.txt'), $instructions, (New-Object Text.UTF8Encoding($false)))
$sums = @(
    "$zeroSha256 *$zeroName",
    "$componentSha256 *10_Herrgotts长视频组件\$componentName"
) -join [Environment]::NewLine
[IO.File]::WriteAllText((Join-Path $deliveryRoot 'SHA256SUMS.txt'), $sums + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))

[pscustomobject][ordered]@{
    delivery_root = $deliveryRoot
    zero_archive = $zeroArchive
    zero_bytes = [int64]$zeroItem.Length
    zero_sha256 = $zeroSha256
    component_archive = $componentArchive
    component_bytes = [int64]$componentItem.Length
    component_sha256 = $componentSha256
    installed_bytes = $installedBytes
    payload_files = $payloadFiles.Count
    nodes_sha256 = $expectedNodesSha256
} | ConvertTo-Json -Depth 4
