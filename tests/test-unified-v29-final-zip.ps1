[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$ZipPath)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$repo=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$root=Join-Path $repo ('staging-tests/v29-final-'+[guid]::NewGuid().ToString('N'))
$seven=Join-Path $repo 'packaging/unified-v14/tools/7za.exe'
& $seven x $ZipPath ('-o'+$root) -y | Out-Null
if ($LASTEXITCODE) {throw 'ZIP extraction failed'}
$manifest=Get-Content -LiteralPath (Join-Path $root 'ZERO_VOLUME_MANIFEST.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.package_id -ne 'PRISM-H3-UNIFIED-ZERO-2026-09-08-v14-v29-secondpass-all-profiles') {throw 'Wrong package identity'}
foreach ($entry in $manifest.files) {
    $p=Join-Path $root $entry.relative_path
    if ((Get-Item $p).Length -ne $entry.size_bytes -or (Get-FileHash $p).Hash -ne $entry.sha256) {throw "Manifest mismatch: $p"}
}
if (@(Get-ChildItem $root -File -Recurse).Count -ne $manifest.file_count+2) {throw 'Unmanifested files'}
if (@($manifest.supports) -notcontains 'secondpass_bf16_all_profiles') {throw 'Second-pass support marker absent'}
$baseline=Join-Path $repo 'packaging/unified-v14-zero-stage/PRISM-H3_Unified-v14第0卷_2026-09-04_v28_Herrgotts可选锚点候选'
$baselineManifest=Get-Content -LiteralPath (Join-Path $baseline 'ZERO_VOLUME_MANIFEST.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$expectedChanges=@('COMPONENT_CATALOG.json','TEST_RESULTS_UNIFIED_v14.json','组件编号文件夹说明.txt')
$unchanged=0
foreach ($entry in $baselineManifest.files) {
    if ($entry.relative_path -in $expectedChanges) {continue}
    if ((Get-FileHash (Join-Path $root $entry.relative_path)).Hash -ne $entry.sha256) {throw "Unexpected baseline change: $($entry.relative_path)"}
    $unchanged++
}
$catalog=Get-Content -LiteralPath (Join-Path $root 'COMPONENT_CATALOG.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($catalog.components.Count -ne 12) {throw 'Expected 12 components'}
$second=@($catalog.components | Where-Object id -eq 'h3-secondpass-bf16-personal-20260822')
if ($second.Count -ne 1 -or -not $second[0].required -or -not $second[0].default_8gb -or -not $second[0].default_12gb) {throw 'Invalid second-pass selection'}
$results=Get-Content -LiteralPath (Join-Path $root 'TEST_RESULTS_UNIFIED_v14.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($results.validation -ne 'passed' -or $results.cases.Count -ne 4) {throw 'Four profile results missing'}
$report=[ordered]@{status='PASS';zip=$ZipPath;zip_sha256=(Get-FileHash $ZipPath).Hash;zip_bytes=(Get-Item $ZipPath).Length;manifest_files=$manifest.file_count;unchanged_baseline_files=$unchanged;components=12;real_component_profiles=4;generation_submitted=$false;extracted_root=$root}
$report | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path (Split-Path $ZipPath -Parent) '验证结果.json') -Encoding UTF8
$report | ConvertTo-Json -Depth 4
