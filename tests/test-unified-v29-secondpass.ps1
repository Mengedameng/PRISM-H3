[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Stage,[Parameter(Mandatory=$true)][string]$ComponentArchive)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$repo=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$testRoot=Join-Path $repo ('staging-tests/v29-secondpass-'+[guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($testRoot) | Out-Null
$catalog=Get-Content -LiteralPath (Join-Path $Stage 'COMPONENT_CATALOG.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$second=@($catalog.components | Where-Object id -eq 'h3-secondpass-bf16-personal-20260822')
if ($catalog.components.Count -ne 12 -or $second.Count -ne 1 -or -not $second[0].required) {throw 'Invalid catalog'}
$baselineCatalog=Get-Content -LiteralPath (Join-Path $repo 'packaging/unified-v14-zero-stage/PRISM-H3_Unified-v14第0卷_2026-09-04_v28_Herrgotts可选锚点候选/COMPONENT_CATALOG.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (($baselineCatalog.components | ConvertTo-Json -Depth 12 -Compress) -cne (@($catalog.components | Where-Object id -ne $second[0].id) | ConvertTo-Json -Depth 12 -Compress)) {throw 'Baseline components changed'}
$seven=Join-Path $Stage 'tools/7za.exe'
if ((Get-FileHash -LiteralPath $ComponentArchive).Hash -ne $second[0].files[0].sha256) {throw 'Archive hash mismatch'}
$payload=Join-Path $testRoot 'payload-source'
& $seven x $ComponentArchive ('-o'+$payload) -y | Out-Null
if ($LASTEXITCODE) {throw 'Component extraction failed'}
$payloadManifest=Get-Content -LiteralPath (Join-Path $payload 'COMPONENT_PAYLOAD_MANIFEST.json') -Raw -Encoding UTF8 | ConvertFrom-Json
function Verify-Payload([string]$Root) {
    foreach ($entry in $payloadManifest.files) {
        $file=Join-Path $Root $entry.relative_path
        if ((Get-Item -LiteralPath $file).Length -ne $entry.size_bytes -or (Get-FileHash -LiteralPath $file).Hash -ne $entry.sha256) {throw "Payload mismatch: $file"}
    }
}
function Save-Json([string]$Path,[object]$Value) {[IO.File]::WriteAllText($Path,($Value | ConvertTo-Json -Depth 12),(New-Object Text.UTF8Encoding($false)))}
Verify-Payload $payload
$componentRoot=Join-Path $testRoot 'long-term-components/12_secondpass'
[IO.Directory]::CreateDirectory($componentRoot) | Out-Null
Copy-Item -LiteralPath $ComponentArchive -Destination (Join-Path $componentRoot $second[0].archive_first)
$reports=@()
foreach ($case in @(@{name='8gb';preset='8gb';vram=8},@{name='12gb';preset='12gb';vram=12},@{name='auto8';preset='auto';vram=8},@{name='auto12';preset='auto';vram=12})) {
    $root=Join-Path $testRoot $case.name
    $install=Join-Path $root 'install'
    $state=Join-Path $install '.prism-h3-components'
    foreach ($dir in @($state,(Join-Path $install 'payload/backend/ComfyUI-H3/python_embeded'),(Join-Path $install 'payload/backend/ComfyUI-H3/ComfyUI'),(Join-Path $install 'user-projects'))) {[IO.Directory]::CreateDirectory($dir) | Out-Null}
    [IO.File]::WriteAllText((Join-Path $install 'payload/backend/ComfyUI-H3/python_embeded/python.exe'),'fixture')
    [IO.File]::WriteAllText((Join-Path $install 'payload/backend/ComfyUI-H3/ComfyUI/main.py'),'fixture')
    $sentinel=Join-Path $install 'user-projects/preserved.json'
    [IO.File]::WriteAllText($sentinel,'{"keep":"existing project"}')
    $sentinelHash=(Get-FileHash $sentinel).Hash
    foreach ($component in @($catalog.components | Where-Object id -ne $second[0].id)) {
        $signature=@($component.files | ForEach-Object { $_.name+':'+$_.sha256 }) -join '|'
        Save-Json (Join-Path $state ($component.id+'.receipt.json')) ([ordered]@{schema_version=1;catalog_id=$catalog.catalog_id;component_id=$component.id;payload_id=$component.payload_id;component_signature=$signature})
    }
    $receiptHashes=@{}
    Get-ChildItem -LiteralPath $state -File | ForEach-Object {$receiptHashes[$_.Name]=(Get-FileHash $_.FullName).Hash}
    $facts=Join-Path $root 'facts.json'
    Save-Json $facts @{ram_gib=32;vram_gib=$case.vram}
    $installer=Join-Path $Stage 'PRISM-H3-Unified-Install.ps1'
    $argsList=@('-NoProfile','-ExecutionPolicy','Bypass','-File',$installer,'-NoUi','-SkipHardwareCheck','-Preset',$case.preset,'-Acceleration','yes','-RtxSuperResolution','yes','-Ref2VA','yes','-InstallRoot',$install,'-ShortcutRoot',(Join-Path $root 'shortcuts'),'-ComponentRoot',(Split-Path $componentRoot -Parent),'-HardwareFactsPath',$facts)
    $log=@(& powershell.exe @argsList 2>&1 | ForEach-Object {[string]$_})
    $log | Set-Content -LiteralPath (Join-Path $root 'install.log') -Encoding UTF8
    if ($LASTEXITCODE) {throw "Install failed in $($case.name): $($log -join ' | ')"}
    Verify-Payload $install
    if ((Get-FileHash $sentinel).Hash -ne $sentinelHash) {throw 'Project sentinel changed'}
    foreach ($name in $receiptHashes.Keys) {if ((Get-FileHash (Join-Path $state $name)).Hash -ne $receiptHashes[$name]) {throw "Existing receipt changed: $name"}}
    $profile=Get-Content -LiteralPath (Join-Path $install 'payload/package.profile.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if (@($profile.installed_components) -notcontains $second[0].id) {throw 'Profile missing second-pass'}
    $receipt=Join-Path $state ($second[0].id+'.receipt.json')
    $before=(Get-FileHash $receipt).Hash
    $repeat=@(& powershell.exe @argsList 2>&1 | ForEach-Object {[string]$_})
    $repeat | Set-Content -LiteralPath (Join-Path $root 'repeat.log') -Encoding UTF8
    if ($LASTEXITCODE -or (Get-FileHash $receipt).Hash -ne $before) {throw 'Repeat failed or reinstalled second-pass'}
    $skipLine=@($repeat | Where-Object {$_ -match '跳过' -and $_ -match '二采'})
    if ($skipLine.Count -ne 1) {throw 'Second-pass skip output absent'}
    $reports+=@{case=$case.name;bundle=$profile.bundle_key;payload_files=@($payloadManifest.files).Count;receipt_preserved=$true;project_preserved=$true;repeat_skip=$true}
    Write-Output ('PASS '+$case.name)
}
$report=[ordered]@{release='Unified v14 v29';validation='passed';baseline_components_unchanged=11;component_sha256=(Get-FileHash $ComponentArchive).Hash;cases=$reports;test_root=$testRoot;hardware='fixture';generation_submitted=$false;target_machine='pending'}
Save-Json (Join-Path $Stage 'TEST_RESULTS_UNIFIED_v14.json') $report
Save-Json (Join-Path $testRoot 'report.json') $report
$report | ConvertTo-Json -Depth 8
