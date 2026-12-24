[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$BackendRoot,
  [Parameter(Mandatory=$true)][string]$ClientRoot,
  [ValidateSet('Check','Apply','Rollback')][string]$Mode='Check',
  [string]$BackupRoot
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$env:PSModulePath=(Join-Path $PSHOME 'Modules')+[IO.Path]::PathSeparator+$env:PSModulePath
$BackendRoot=[IO.Path]::GetFullPath($BackendRoot).TrimEnd('\','/')
$ClientRoot=[IO.Path]::GetFullPath($ClientRoot).TrimEnd('\','/')
$bundle=[IO.Path]::GetFullPath($PSScriptRoot)
$manifest=Get-Content -LiteralPath (Join-Path $bundle 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.schema -ne 1) { throw 'Unsupported manifest' }
if ($Mode -eq 'Apply') {
  $validation=Get-Content -LiteralPath (Join-Path $bundle 'validation.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($validation.state -ne 'approved' -or $validation.manifest_sha256 -ne (Get-FileHash -LiteralPath (Join-Path $bundle 'manifest.json')).Hash) { throw 'Candidate validation has not approved this manifest' }
}
$roots=@{core=(Join-Path $BackendRoot 'ComfyUI');runtime=(Join-Path $BackendRoot 'python_embeded');frontend=(Join-Path $ClientRoot 'resources/app-dist');manual=(Join-Path $ClientRoot 'resources/docs')}
function Resolve-Contained([string]$Root,[string]$Relative) {
  $base=[IO.Path]::GetFullPath($Root).TrimEnd('\','/')
  $resolved=[IO.Path]::GetFullPath((Join-Path $base $Relative))
  if (-not $resolved.StartsWith($base+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw "Path outside root: $Relative" }
  return $resolved
}
function Hash-OrNull([string]$Path) {
  if (Test-Path -LiteralPath $Path -PathType Leaf) { return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash }
  return $null
}
function Write-Json([string]$Path,$Object) {
  [IO.File]::WriteAllText($Path,($Object | ConvertTo-Json -Depth 15),(New-Object Text.UTF8Encoding($true)))
}
function Prune-EmptyParents([string]$Root,[string]$FilePath) {
  $base=[IO.Path]::GetFullPath($Root).TrimEnd('\','/')+'\'
  $parent=Split-Path $FilePath -Parent
  while ($parent -and $parent.StartsWith($base,[StringComparison]::OrdinalIgnoreCase)) {
    if (-not (Test-Path -LiteralPath $parent -PathType Container)) { break }
    if (@(Get-ChildItem -LiteralPath $parent -Force).Count -ne 0) { break }
    Remove-Item -LiteralPath $parent
    $parent=Split-Path $parent -Parent
  }
}
foreach($root in $roots.Values) { if (-not (Test-Path -LiteralPath $root -PathType Container)) { throw "Missing installation directory: $root" } }
if ($Mode -ne 'Check') {
  foreach($process in @(Get-CimInstance Win32_Process)) {
    $exe=[string]$process.ExecutablePath
    if ($exe -and ($exe.StartsWith($BackendRoot+'\',[StringComparison]::OrdinalIgnoreCase) -or $exe.StartsWith($ClientRoot+'\',[StringComparison]::OrdinalIgnoreCase))) {
      throw "Close the client and backend before updating. Active PID: $($process.ProcessId)"
    }
  }
}
if ($Mode -eq 'Rollback') {
  if (-not $BackupRoot) { throw 'BackupRoot is required for rollback' }
  $BackupRoot=[IO.Path]::GetFullPath($BackupRoot)
  $receipt=Get-Content -LiteralPath (Join-Path $BackupRoot 'receipt.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($receipt.backend -ne $BackendRoot -or $receipt.client -ne $ClientRoot -or $receipt.id -ne $manifest.id) { throw 'Rollback target does not match receipt' }
  foreach($file in $manifest.files) {
    $target=Resolve-Contained $roots[$file.scope] $file.path
    if ((Hash-OrNull $target) -ne $file.sha256) { throw "File changed after upgrade: $($file.scope)/$($file.path)" }
    if ($file.old_sha256) {
      $saved=Resolve-Contained $BackupRoot ('files/'+$file.scope+'/'+$file.path)
      if ((Hash-OrNull $saved) -ne $file.old_sha256) { throw 'Rollback backup is corrupt' }
    }
  }
  foreach($file in $manifest.files) {
    $target=Resolve-Contained $roots[$file.scope] $file.path
    if ($file.old_sha256) {
      New-Item -ItemType Directory -Path (Split-Path $target -Parent) -Force | Out-Null
      Copy-Item -LiteralPath (Resolve-Contained $BackupRoot ('files/'+$file.scope+'/'+$file.path)) -Destination $target -Force
    } elseif (Test-Path -LiteralPath $target -PathType Leaf) { Remove-Item -LiteralPath $target }
  }
  foreach($file in $manifest.files) {
    if (-not $file.old_sha256) { Prune-EmptyParents $roots[$file.scope] (Resolve-Contained $roots[$file.scope] $file.path) }
  }
  $teBackup=Resolve-Contained $BackupRoot 'TE-Speed-MiniMaxH3-OSS'
  $teTarget=Resolve-Contained $roots.core 'custom_nodes/TE-Speed-MiniMaxH3-OSS'
  if (Test-Path -LiteralPath $teBackup) {
    if (Test-Path -LiteralPath $teTarget) { throw 'TE restore destination already exists' }
    Move-Item -LiteralPath $teBackup -Destination $teTarget
  }
  $userBackup=Resolve-Contained $BackupRoot 'user-before'
  $userTarget=Resolve-Contained $roots.core 'user'
  if (Test-Path -LiteralPath $userBackup) {
    $postUpgradeUser=Resolve-Contained $BackupRoot 'user-after-upgrade'
    if (Test-Path -LiteralPath $postUpgradeUser) { throw 'Post-upgrade user archive already exists' }
    if (Test-Path -LiteralPath $userTarget) { Move-Item -LiteralPath $userTarget -Destination $postUpgradeUser }
    Copy-Item -LiteralPath $userBackup -Destination $userTarget -Recurse
  }
  $receipt.state='rolled_back'; Write-Json (Join-Path $BackupRoot 'receipt.json') $receipt
  Write-Output 'Rollback complete'; exit 0
}
foreach($file in $manifest.files) {
  if (-not $roots.ContainsKey([string]$file.scope)) { throw 'Unknown scope' }
  $target=Resolve-Contained $roots[$file.scope] $file.path
  if ((Hash-OrNull $target) -ne $file.old_sha256) { throw "Baseline mismatch: $($file.scope)/$($file.path)" }
  if ($file.sha256) {
    $source=Resolve-Contained $bundle ('payload/'+$file.scope+'/'+$file.path)
    if ((Hash-OrNull $source) -ne $file.sha256) { throw "Payload checksum mismatch: $($file.path)" }
  }
}
if ($Mode -eq 'Check') { Write-Output "Preflight passed: $(@($manifest.files).Count) files"; exit 0 }
if (-not $BackupRoot) { $BackupRoot=Join-Path $BackendRoot ('backups/'+$manifest.id+'-'+(Get-Date -Format 'yyyyMMdd-HHmmss')) }
$BackupRoot=[IO.Path]::GetFullPath($BackupRoot)
if (Test-Path -LiteralPath $BackupRoot) { throw 'Backup directory already exists' }
foreach($installationRoot in $roots.Values) {
  $prefix=[IO.Path]::GetFullPath($installationRoot).TrimEnd('\','/')+'\'
  if ($BackupRoot.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { throw 'Backup cannot be inside a modified tree' }
}
if ((New-Object IO.DriveInfo([IO.Path]::GetPathRoot($BackupRoot))).AvailableFreeSpace -lt 5GB) { throw 'At least 5 GiB free space is required for rollback' }
New-Item -ItemType Directory -Path $BackupRoot | Out-Null
$receipt=[ordered]@{id=$manifest.id;backend=$BackendRoot;client=$ClientRoot;state='backing_up';created=(Get-Date -Format o);files=@($manifest.files).Count}
Write-Json (Join-Path $BackupRoot 'receipt.json') $receipt
$userSource=Resolve-Contained $roots.core 'user'
if (Test-Path -LiteralPath $userSource) { Copy-Item -LiteralPath $userSource -Destination (Resolve-Contained $BackupRoot 'user-before') -Recurse }
foreach($file in $manifest.files) {
  if ($file.old_sha256) {
    $saved=Resolve-Contained $BackupRoot ('files/'+$file.scope+'/'+$file.path)
    New-Item -ItemType Directory -Path (Split-Path $saved -Parent) -Force | Out-Null
    Copy-Item -LiteralPath (Resolve-Contained $roots[$file.scope] $file.path) -Destination $saved
    if ((Hash-OrNull $saved) -ne $file.old_sha256) { throw 'Backup checksum mismatch; installation unchanged' }
  }
}
$applied=New-Object Collections.Generic.List[object]
$teTarget=Resolve-Contained $roots.core 'custom_nodes/TE-Speed-MiniMaxH3-OSS'
$teBackup=Resolve-Contained $BackupRoot 'TE-Speed-MiniMaxH3-OSS'
try {
  $receipt.state='applying';Write-Json (Join-Path $BackupRoot 'receipt.json') $receipt
  foreach($file in $manifest.files) {
    $target=Resolve-Contained $roots[$file.scope] $file.path
    $applied.Add($file)
    if ($file.sha256) {
      New-Item -ItemType Directory -Path (Split-Path $target -Parent) -Force | Out-Null
      Copy-Item -LiteralPath (Resolve-Contained $bundle ('payload/'+$file.scope+'/'+$file.path)) -Destination $target -Force
    } elseif (Test-Path -LiteralPath $target -PathType Leaf) { Remove-Item -LiteralPath $target }
    if ((Hash-OrNull $target) -ne $file.sha256) { throw "Installed checksum mismatch: $($file.path)" }
  }
  foreach($file in $manifest.files) {
    if (-not $file.sha256) { Prune-EmptyParents $roots[$file.scope] (Resolve-Contained $roots[$file.scope] $file.path) }
  }
  if (Test-Path -LiteralPath $teTarget) { Move-Item -LiteralPath $teTarget -Destination $teBackup }
  $receipt.state='applied';Write-Json (Join-Path $BackupRoot 'receipt.json') $receipt
  Write-Output "Upgrade applied; rollback directory: $BackupRoot"
} catch {
  $failure=$_
  foreach($file in $applied) {
    $target=Resolve-Contained $roots[$file.scope] $file.path
    if ($file.old_sha256) {
      New-Item -ItemType Directory -Path (Split-Path $target -Parent) -Force | Out-Null
      Copy-Item -LiteralPath (Resolve-Contained $BackupRoot ('files/'+$file.scope+'/'+$file.path)) -Destination $target -Force
    }
    elseif (Test-Path -LiteralPath $target -PathType Leaf) { Remove-Item -LiteralPath $target }
  }
  if ((Test-Path -LiteralPath $teBackup) -and -not (Test-Path -LiteralPath $teTarget)) { Move-Item -LiteralPath $teBackup -Destination $teTarget }
  $receipt.state='automatic_rollback';Write-Json (Join-Path $BackupRoot 'receipt.json') $receipt
  throw $failure
}
