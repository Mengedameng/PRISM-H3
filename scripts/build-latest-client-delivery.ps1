[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$OutputDirectory,
  [string]$PackageVersion = 'v01',
  [string]$PackageDate = '2026-09-02'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$RepoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$OutputDirectory = [System.IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $OutputDirectory) { throw "输出目录已存在，拒绝覆盖：$OutputDirectory" }

$installer = Join-Path $RepoRoot 'release\PRISM-H3-Console-Setup-0.4.47.exe'
$resources = Join-Path $RepoRoot 'release\win-unpacked\resources'
$manualSource = Join-Path $RepoRoot 'docs\manual\PRISM-H3-控制台操作手册-v0.4.47.pdf'
$ffmpegSource = Join-Path $RepoRoot 'tools\ffmpeg'
$templateRoot = Join-Path $RepoRoot 'packaging\latest-client-update'
$legacyResolver = Join-Path $RepoRoot 'release-candidates\PRISM-H3_Story-Studio桥接兼容更新_2026-09-01_v04_交付候选\Resolve-H3InstallRoot.ps1'
$teSource = 'E:\AI\ComfyUI-H3\ComfyUI\custom_nodes\TE-Speed-MiniMaxH3-OSS'
$queueSource = 'E:\AI\ComfyUI-H3\ComfyUI\custom_nodes\PRISM-H3-Queue-Control'
$herrgottsSource = 'E:\AI\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite'
$expectedHerrgottsNodesHash = '8EDBB06D84C5FB3784B372F29849FFD891BF84412FDA4C3BAB9C16C3AD068EE7'
$corePatched = 'E:\AI\ComfyUI-H3\ComfyUI\comfy\ldm\minimax\model.py'
$coreOriginal = 'E:\AI\ComfyUI-H3\ComfyUI\comfy\ldm\minimax\model.py.te_speed.bak'
foreach ($required in @($installer, (Join-Path $resources 'app.asar'), (Join-Path $resources 'app-dist'), $manualSource, (Join-Path $ffmpegSource 'bin\ffmpeg.exe'), (Join-Path $ffmpegSource 'bin\ffprobe.exe'), (Join-Path $ffmpegSource 'LICENSE.txt'), (Join-Path $ffmpegSource 'README.txt'), $legacyResolver, $teSource, $queueSource, $herrgottsSource, (Join-Path $herrgottsSource 'LICENSE'), $corePatched, $coreOriginal)) {
  if (-not (Test-Path -LiteralPath $required)) { throw "缺少构建输入：$required" }
}
if ((Get-FileHash -LiteralPath (Join-Path $herrgottsSource 'nodes.py') -Algorithm SHA256).Hash -ne $expectedHerrgottsNodesHash) {
  throw 'Herrgotts nodes.py 与已验收的可选首尾帧版本不一致，停止构建。'
}

$deliveryName = "PRISM-H3_客户端完整安装包与增量更新包_${PackageDate}_${PackageVersion}_交付候选"
$installerName = "PRISM-H3_客户端完整安装包_${PackageDate}_${PackageVersion}_交付候选.exe"
$updateName = "PRISM-H3_老用户一键更新包_${PackageDate}_${PackageVersion}_交付候选"
$workRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("prism-h3-delivery-" + [guid]::NewGuid().ToString('N'))
$updateRoot = Join-Path $workRoot $updateName
$supportRoot = Join-Path $updateRoot 'update_files'
$payloadRoot = Join-Path $workRoot 'payload'
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
New-Item -ItemType Directory -Path $supportRoot -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $payloadRoot 'frontend') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $payloadRoot 'backend') -Force | Out-Null

Copy-Item -LiteralPath $installer -Destination (Join-Path $OutputDirectory $installerName)
Copy-Item -LiteralPath (Join-Path $resources 'app.asar') -Destination (Join-Path $payloadRoot 'frontend\app.asar')
Copy-Item -LiteralPath (Join-Path $resources 'app-dist') -Destination (Join-Path $payloadRoot 'frontend\app-dist') -Recurse
New-Item -ItemType Directory -Path (Join-Path $payloadRoot 'frontend\docs') -Force | Out-Null
Copy-Item -LiteralPath $manualSource -Destination (Join-Path $payloadRoot 'frontend\docs\PRISM-H3-控制台操作手册.pdf')
Copy-Item -LiteralPath $ffmpegSource -Destination (Join-Path $payloadRoot 'frontend\ffmpeg') -Recurse
Copy-Item -LiteralPath $teSource -Destination (Join-Path $payloadRoot 'backend\TE-Speed-MiniMaxH3-OSS') -Recurse
Copy-Item -LiteralPath $queueSource -Destination (Join-Path $payloadRoot 'backend\PRISM-H3-Queue-Control') -Recurse
Copy-Item -LiteralPath $herrgottsSource -Destination (Join-Path $payloadRoot 'backend\Herrgotts-H3-Infinite-Continuation-Suite') -Recurse
foreach ($noise in @(Get-ChildItem -LiteralPath (Join-Path $payloadRoot 'backend') -Directory -Recurse -Force | Where-Object { $_.Name -in @('.git', '.github', '.pytest_cache', '__pycache__', 'tests', 'examples') } | Sort-Object { $_.FullName.Length } -Descending)) {
  foreach ($file in @(Get-ChildItem -LiteralPath $noise.FullName -File -Recurse -Force -ErrorAction SilentlyContinue)) {
    if ($file.IsReadOnly) { $file.IsReadOnly = $false }
  }
  [System.IO.Directory]::Delete($noise.FullName, $true)
}

$manifestFiles = New-Object System.Collections.Generic.List[object]
$scopeRoots = @(
  @{ scope = 'frontend'; root = Join-Path $payloadRoot 'frontend' },
  @{ scope = 'te'; root = Join-Path $payloadRoot 'backend\TE-Speed-MiniMaxH3-OSS' },
  @{ scope = 'queue'; root = Join-Path $payloadRoot 'backend\PRISM-H3-Queue-Control' },
  @{ scope = 'herrgotts'; root = Join-Path $payloadRoot 'backend\Herrgotts-H3-Infinite-Continuation-Suite' }
)
foreach ($scopeRoot in $scopeRoots) {
  foreach ($file in @(Get-ChildItem -LiteralPath $scopeRoot.root -File -Recurse | Sort-Object FullName)) {
    $relative = $file.FullName.Substring(([string]$scopeRoot.root).Length).TrimStart('\').Replace('\', '/')
    $payloadPrefix = if ($scopeRoot.scope -eq 'frontend') { 'frontend' } elseif ($scopeRoot.scope -eq 'te') { 'backend/TE-Speed-MiniMaxH3-OSS' } elseif ($scopeRoot.scope -eq 'queue') { 'backend/PRISM-H3-Queue-Control' } else { 'backend/Herrgotts-H3-Infinite-Continuation-Suite' }
    $manifestFiles.Add([ordered]@{
      scope = $scopeRoot.scope
      payloadPath = "$payloadPrefix/$relative"
      relativePath = $relative
      size = $file.Length
      sha256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
    })
  }
}
$payloadManifest = [ordered]@{
  schemaVersion = 1
  packageId = "PRISM-H3-LATEST-${PackageDate}-${PackageVersion}"
  sourceVersion = '0.4.47'
  files = $manifestFiles
}
$payloadManifestJson = ($payloadManifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine
[System.IO.File]::WriteAllText((Join-Path $supportRoot 'payload-manifest.json'), $payloadManifestJson, (New-Object System.Text.UTF8Encoding($true)))

$payloadZip = Join-Path $supportRoot 'payload.zip'
Compress-Archive -Path (Join-Path $payloadRoot '*') -DestinationPath $payloadZip -CompressionLevel Optimal
$payloadHash = (Get-FileHash -LiteralPath $payloadZip -Algorithm SHA256).Hash
$replacements = @{
  '__PAYLOAD_SHA256__' = $payloadHash
  '__FRONTEND_ASAR_SHA256__' = (Get-FileHash -LiteralPath (Join-Path $resources 'app.asar') -Algorithm SHA256).Hash
  '__PATCHED_CORE_SHA256__' = (Get-FileHash -LiteralPath $corePatched -Algorithm SHA256).Hash
  '__ORIGINAL_CORE_SHA256__' = (Get-FileHash -LiteralPath $coreOriginal -Algorithm SHA256).Hash
  '__UPDATE_ID__' = "PRISM-H3-LATEST-${PackageDate}-${PackageVersion}-FFMPEG-R3"
}
foreach ($name in @('Install-Update.ps1', 'Rollback-Update.ps1', 'Resolve-ComfyRoot.ps1', 'README.md', 'ROLLBACK.cmd')) {
  Copy-Item -LiteralPath (Join-Path $templateRoot $name) -Destination (Join-Path $supportRoot $name)
}
Copy-Item -LiteralPath $legacyResolver -Destination (Join-Path $supportRoot 'Resolve-H3InstallRoot.ps1')
$installScript = Join-Path $supportRoot 'Install-Update.ps1'
$content = Get-Content -LiteralPath $installScript -Raw
foreach ($key in $replacements.Keys) { $content = $content.Replace($key, [string]$replacements[$key]) }
[System.IO.File]::WriteAllText($installScript, $content, (New-Object System.Text.UTF8Encoding($true)))
foreach ($name in @('Rollback-Update.ps1', 'Resolve-ComfyRoot.ps1', 'Resolve-H3InstallRoot.ps1')) {
  $path = Join-Path $supportRoot $name
  $value = Get-Content -LiteralPath $path -Raw
  [System.IO.File]::WriteAllText($path, $value, (New-Object System.Text.UTF8Encoding($true)))
}
foreach ($name in @('ROLLBACK.cmd')) {
  $path = Join-Path $supportRoot $name
  $value = (Get-Content -LiteralPath $path -Raw).Replace("`r`n", "`n").Replace("`n", "`r`n")
  [System.IO.File]::WriteAllText($path, $value, [System.Text.Encoding]::ASCII)
}
New-Item -ItemType Directory -Path (Join-Path $supportRoot 'THIRD-PARTY-LICENSES') -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $teSource 'LICENSE') -Destination (Join-Path $supportRoot 'THIRD-PARTY-LICENSES\TE-Speed-MiniMaxH3-OSS-LGPL-3.0.txt')
Copy-Item -LiteralPath (Join-Path $herrgottsSource 'LICENSE') -Destination (Join-Path $supportRoot 'THIRD-PARTY-LICENSES\Herrgotts-H3-Infinite-Continuation-Suite-GPL-3.0.txt')

$updateHashes = @(Get-ChildItem -LiteralPath $supportRoot -File -Recurse | Sort-Object FullName | ForEach-Object {
  $relative = $_.FullName.Substring($supportRoot.Length).TrimStart('\').Replace('\', '/')
  "{0} *{1}" -f (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash, $relative
})
$updateHashes | Set-Content -LiteralPath (Join-Path $supportRoot 'SHA256SUMS.txt') -Encoding UTF8
$launcherSource = Join-Path $templateRoot 'OneClick-Update.cmd'
$launcherTarget = Join-Path $updateRoot '一键更新PRISM-H3.cmd'
$launcherValue = (Get-Content -LiteralPath $launcherSource -Raw).Replace("`r`n", "`n").Replace("`n", "`r`n")
[System.IO.File]::WriteAllText($launcherTarget, $launcherValue, [System.Text.Encoding]::ASCII)

$updateZip = Join-Path $OutputDirectory ($updateName + '.zip')
Compress-Archive -Path (Join-Path $updateRoot '*') -DestinationPath $updateZip -CompressionLevel Optimal
$outerManifest = [ordered]@{
  schemaVersion = 1
  packageId = "PRISM-H3-LATEST-${PackageDate}-${PackageVersion}"
  deliveryName = $deliveryName
  clientVersion = '0.4.47'
  createdAt = (Get-Date).ToString('o')
  artifacts = @(
    [ordered]@{ type = 'full-client-installer'; file = $installerName; size = (Get-Item (Join-Path $OutputDirectory $installerName)).Length; sha256 = (Get-FileHash (Join-Path $OutputDirectory $installerName) -Algorithm SHA256).Hash },
    [ordered]@{ type = 'incremental-client-backend-update'; file = [System.IO.Path]::GetFileName($updateZip); size = (Get-Item $updateZip).Length; sha256 = (Get-FileHash $updateZip -Algorithm SHA256).Hash }
  )
  backendComponents = @(
    [ordered]@{ name = 'TE-Speed-MiniMaxH3-OSS'; commit = 'c1dacf47bc02cb9326f7b93c69280529b93d391b'; license = 'LGPL-3.0' },
    [ordered]@{ name = 'PRISM-H3-Queue-Control'; source = 'PRISM H3 project' },
    [ordered]@{ name = 'Herrgotts-H3-Infinite-Continuation-Suite'; upstreamCommit = 'ae20f95b1765eed1d024e459a4b0a75b87a2a1f7'; nodesSha256 = '8EDBB06D84C5FB3784B372F29849FFD891BF84412FDA4C3BAB9C16C3AD068EE7'; anchors = 'optional'; license = 'GPL-3.0' }
  )
  runtimeComponents = @(
    [ordered]@{ name = 'FFmpeg essentials build'; version = '8.1.1'; distributor = 'gyan.dev'; license = 'GPL-3.0-or-later'; purpose = 'long-video bidirectional reference-frame extraction' }
  )
  generationSubmitted = $false
}
$outerManifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'PACKAGE_MANIFEST.json') -Encoding UTF8
$updateFileName = [System.IO.Path]::GetFileName($updateZip)
@"
# PRISM H3 最新客户端交付候选

- 新装或需要完整覆盖客户端：运行“$installerName”。
- 已安装 0.4.47 且需要同步后端组件：解压“$updateFileName”，关闭 PRISM H3 与 ComfyUI 后运行“一键更新PRISM-H3.cmd”。
- 增量包包含新版图文操作手册、FFmpeg/FFprobe、一键回滚、完整哈希清单和第三方许可证。
- 本交付不包含 MiniMax H3 模型，也不会自动启动或提交视频生成。
"@ | Set-Content -LiteralPath (Join-Path $OutputDirectory 'README.md') -Encoding UTF8
$outerHashes = @(Get-ChildItem -LiteralPath $OutputDirectory -File | Where-Object { $_.Name -ne 'SHA256SUMS.txt' } | Sort-Object Name | ForEach-Object {
  "{0} *{1}" -f (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash, $_.Name
})
$outerHashes | Set-Content -LiteralPath (Join-Path $OutputDirectory 'SHA256SUMS.txt') -Encoding UTF8

[System.IO.Directory]::Delete($workRoot, $true)
Write-Host "DELIVERY_READY=$OutputDirectory"
Write-Host "INSTALLER=$installerName"
Write-Host "UPDATE_ZIP=$([System.IO.Path]::GetFileName($updateZip))"
