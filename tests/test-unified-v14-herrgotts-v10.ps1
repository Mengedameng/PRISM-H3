$ErrorActionPreference = "Stop"
$root = Join-Path $PSScriptRoot "..\packaging\unified-v14-zero-stage\PRISM-H3_Unified-v14第0卷_2026-08-16_v10_交付候选"
$component = Join-Path $PSScriptRoot "..\packaging\unified-v14-herrgotts-v10-build\PRISM-H3_Unified-Herrgotts-H3-Infinite-v1.2.1_2026-08-16_v01_candidate.7z"
$sevenZip = Join-Path $root "tools\7za.exe"
$catalog = Get-Content -LiteralPath (Join-Path $root "COMPONENT_CATALOG.json") -Raw | ConvertFrom-Json
$entry = @($catalog.components | Where-Object id -eq "herrgotts-h3-infinite-v121")
if ($catalog.frontend_version -ne "0.4.37") { throw "Unified v10 catalog frontend mismatch." }
if ($entry.Count -ne 1 -or $entry[0].default_8gb -or -not $entry[0].default_12gb) { throw "Herrgotts profile routing is invalid." }
if ((Get-FileHash -LiteralPath $component -Algorithm SHA256).Hash -ne $entry[0].files[0].sha256) { throw "Herrgotts archive hash mismatch." }
$portable = Join-Path $root "frontend\PRISM-H3-Console-Portable-0.4.37.zip"
$work = Join-Path ([IO.Path]::GetTempPath()) ("prism-h3-unified-v10-" + [guid]::NewGuid().ToString("N"))
try {
    [IO.Directory]::CreateDirectory($work) | Out-Null
    & $sevenZip x $component ("-o" + $work) -y | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Herrgotts archive extraction failed." }
    $payloadManifest = Get-Content -LiteralPath (Join-Path $work "COMPONENT_PAYLOAD_MANIFEST.json") -Raw | ConvertFrom-Json
    if ($payloadManifest.component_id -ne "unified-herrgotts-h3-infinite-v121") { throw "Herrgotts payload identity mismatch." }
    $nodeRoot = Join-Path $work "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite"
    foreach ($required in @("__init__.py", "nodes.py", "LICENSE", "README.md")) {
        if (-not (Test-Path -LiteralPath (Join-Path $nodeRoot $required) -PathType Leaf)) { throw "Missing Herrgotts source file: $required" }
    }
    if (Get-ChildItem -LiteralPath $nodeRoot -Recurse -Force | Where-Object { $_.Name -in @(".git", ".pytest_cache", "__pycache__") }) { throw "Development cache leaked into Herrgotts component." }
    $portableWork = Join-Path $work "portable"
    & $sevenZip x $portable ("-o" + $portableWork) -y | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Frontend archive extraction failed." }
    $exe = Get-ChildItem -LiteralPath $portableWork -Recurse -Filter "PRISM H3 控制台.exe" | Select-Object -First 1
    if ($null -eq $exe -or -not $exe.VersionInfo.FileVersion.StartsWith("0.4.37")) { throw "Portable frontend is not 0.4.37." }
    $installerSource = Get-Content -LiteralPath (Join-Path $root "PRISM-H3-Unified-Install.ps1") -Raw
    if ($installerSource -notmatch 'execution_success' -and $installerSource -notmatch 'motion-context-superseded') { throw "Herrgotts safe supersession logic is missing." }
    if ($installerSource -notmatch 'herrgotts-h3-infinite-v121" -and \$resolvedPreset -eq "12gb"') { throw "Herrgotts is not selected for the 12GB install profile." }
    [void][ScriptBlock]::Create($installerSource)
} finally {
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
Write-Output "PRISM_H3_UNIFIED_V14_HERRGOTTS_V10_OK"
