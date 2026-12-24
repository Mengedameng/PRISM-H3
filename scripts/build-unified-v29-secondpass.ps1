[CmdletBinding()]
param([ValidateSet('Prepare','Pack')][string]$Mode = 'Prepare')
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$stage = Join-Path $repo 'packaging/unified-v14-zero-stage/PRISM-H3_Unified-v14第0卷_2026-09-08_v29_二采全档位安装候选'
$delivery = Join-Path $repo 'packaging/交付/PRISM-H3_Unified安装器_2026-09-08_v29_二采安装候选'
$assembly = Join-Path $repo 'packaging/assembly/unified-v29-secondpass'
$zip = Join-Path $delivery 'PRISM-H3_Unified一键安装与更新器_2026-09-08_v29.zip'
$baseline = Join-Path $repo 'packaging/交付/PRISM-H3_Unified安装器与Herrgotts组件_2026-09-04_v28_交付候选/PRISM-H3_Unified一键安装与更新器_2026-09-04_v28_交付候选.zip'
$sourceCatalog = Join-Path $repo 'packaging/unified-v14-zero-stage/PRISM-H3_Unified-v14第0卷_2026-08-22_v23_个人二采全档位必装候选/COMPONENT_CATALOG.json'
$archive = Join-Path $repo 'packaging/交付/822-v23-个人二采全档位必装-validated/云盘手动更新文件/长期复用组件/12_H3二采BF16个人自用组件/PRISM-H3_Unified-H3SecondPass-BF16_2026-08-22_personal-v01.7z'
$seven = Join-Path $repo 'packaging/unified-v14/tools/7za.exe'
function Write-Text([string]$Path,[string]$Value) { [IO.File]::WriteAllText($Path,$Value,(New-Object Text.UTF8Encoding($false))) }
function Write-Json([string]$Path,[object]$Value) { Write-Text $Path (($Value | ConvertTo-Json -Depth 15) + [Environment]::NewLine) }
if ($Mode -eq 'Prepare') {
    foreach ($p in @($stage,$delivery)) { if (Test-Path -LiteralPath $p) { throw "Output exists: $p" } }
    if ((Get-FileHash -LiteralPath $baseline).Hash -ne 'DE0E1C01E81F2DFE3782A14B57A0607323B71E2A5D31E6FD89B3205C62CD6009') { throw 'v28 baseline hash mismatch' }
    $old = Get-Content -LiteralPath $sourceCatalog -Raw -Encoding UTF8 | ConvertFrom-Json
    $entry = @($old.components | Where-Object id -eq 'h3-secondpass-bf16-personal-20260822')
    if ($entry.Count -ne 1 -or -not $entry[0].required) { throw 'Expected all-profile component contract missing' }
    if ((Get-FileHash -LiteralPath $archive).Hash -ne $entry[0].files[0].sha256 -or (Get-Item -LiteralPath $archive).Length -ne $entry[0].files[0].bytes) { throw 'Second-pass archive identity mismatch' }
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    [IO.Directory]::CreateDirectory($delivery) | Out-Null
    [IO.Directory]::CreateDirectory($assembly) | Out-Null
    & $seven x $baseline ('-o'+$stage) -y | Out-Null
    if ($LASTEXITCODE) { throw 'v28 extraction failed' }
    $catPath = Join-Path $stage 'COMPONENT_CATALOG.json'
    $cat = Get-Content -LiteralPath $catPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (@($cat.components).Count -ne 11) { throw 'Unexpected baseline catalog' }
    $cat.components = @($cat.components) + @($entry[0])
    Write-Json $catPath $cat
    $manifestScript = Join-Path $stage 'New-UnifiedZeroManifest.ps1'
    $text = [IO.File]::ReadAllText($manifestScript).Replace('PRISM-H3-UNIFIED-ZERO-2026-09-04-v14-v28-herrgotts-optional-anchors','PRISM-H3-UNIFIED-ZERO-2026-09-08-v14-v29-secondpass-all-profiles')
    $text = $text.Replace('"herrgotts_optional_anchor_component_v02"','"herrgotts_optional_anchor_component_v02"'+[Environment]::NewLine+'        "secondpass_bf16_all_profiles"')
    Write-Text $manifestScript $text
    $guide = @'
PRISM H3 Unified v29 安装与更新

1. 完整解压本安装器，将其与“长期复用组件”文件夹放在同一父目录下。
2. 确认长期复用组件中包含以下文件：
   12_H3二采BF16个人自用组件\PRISM-H3_Unified-H3SecondPass-BF16_2026-08-22_personal-v01.7z
3. 等待任务结束，关闭 PRISM H3 控制台与 ComfyUI，运行“一键安装或更新 PRISM H3 Unified.cmd”。
4. 已安装用户选择原安装目录。8GB、12GB和自动档均会安装二采组件；已有匹配版本会跳过。
5. 日志应显示“H3 二采 BF16 个人自用组件”的安装或跳过记录。安装完成后启动后端和客户端，检查“二采增强（实验）”是否可选；仍为灰色时保存后端启动日志。

本次更新复用已有第12组件包，其他组件继续使用原文件。第10组件沿用2026-09-04 v02 optional-anchors版本。
二采属于实验增强功能。组件安装成功后，实际生成能力仍取决于后端加载、硬件和参数。
'@
    Write-Text (Join-Path $stage '组件编号文件夹说明.txt') $guide
    Write-Text (Join-Path $delivery '安装说明.txt') $guide
    Write-Json (Join-Path $stage 'TEST_RESULTS_UNIFIED_v14.json') ([ordered]@{release='Unified v14 v29';validation='pending';generation_submitted=$false})
    Write-Json (Join-Path $assembly 'build-inputs.json') ([ordered]@{baseline=$baseline;baseline_sha256=(Get-FileHash $baseline).Hash;component=$archive;component_sha256=(Get-FileHash $archive).Hash;stage=$stage})
    Write-Output $stage
} else {
    if (Test-Path -LiteralPath $zip) { throw 'ZIP already exists' }
    $results = Get-Content -LiteralPath (Join-Path $stage 'TEST_RESULTS_UNIFIED_v14.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($results.validation -ne 'passed') { throw 'Stage validation must pass before packing' }
    & (Join-Path $stage 'New-UnifiedZeroManifest.ps1') -Root $stage | Out-Null
    Push-Location $stage
    try { & $seven a -tzip $zip '*' '-mx=5' | Out-Null; if ($LASTEXITCODE) { throw 'ZIP build failed' } } finally { Pop-Location }
    & $seven t $zip | Out-Null
    if ($LASTEXITCODE) { throw 'ZIP integrity failed' }
    Write-Text (Join-Path $delivery 'SHA256SUMS.txt') ((Get-FileHash $zip).Hash+' *'+[IO.Path]::GetFileName($zip)+[Environment]::NewLine)
    [pscustomobject]@{zip=$zip;bytes=(Get-Item $zip).Length;sha256=(Get-FileHash $zip).Hash} | ConvertTo-Json
}
