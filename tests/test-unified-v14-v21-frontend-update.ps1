param(
    [switch]$KeepFixture,
    [string]$StageNamePattern = "*v21_*"
)

$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$stage = Get-ChildItem -LiteralPath (Join-Path $workspace "packaging\unified-v14-zero-stage") -Directory |
    Where-Object { $_.Name -like $StageNamePattern } | Select-Object -First 1 -ExpandProperty FullName
if (-not $stage) { throw "Unified frontend-update stage is missing for pattern $StageNamePattern." }

$installer = Join-Path $stage "PRISM-H3-Unified-Install.ps1"
$catalog = Get-Content -LiteralPath (Join-Path $stage "COMPONENT_CATALOG.json") -Raw | ConvertFrom-Json
$frontendArchive = Join-Path $stage "frontend\PRISM-H3-Console-Portable-0.4.47.zip"
if (-not (Test-Path -LiteralPath $frontendArchive -PathType Leaf)) { throw "0.4.47 frontend archive is missing." }
if ([string]$catalog.frontend_version -ne "0.4.47") { throw "Catalog frontend version is stale." }
if ((Get-Content -LiteralPath $installer -Raw) -notmatch 'frontend_version = \$script:FrontendVersion') {
    throw "Installed package metadata does not use the resolved frontend version."
}

$allowedParent = Join-Path $workspace "staging-tests"
$runId = [guid]::NewGuid().ToString("N")
$fixture = Join-Path $allowedParent ("unified-v21-frontend-update-" + $runId)
$shortcutRoot = Join-Path $allowedParent ("unified-v21-shortcuts-" + $runId)
$componentRoot = Join-Path $fixture "components"

try {
    foreach ($path in @($fixture, $shortcutRoot, $componentRoot)) { [IO.Directory]::CreateDirectory($path) | Out-Null }
    $backendRoot = Join-Path $fixture "payload\backend\ComfyUI-H3"
    [IO.Directory]::CreateDirectory((Join-Path $backendRoot "python_embeded")) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $backendRoot "ComfyUI")) | Out-Null
    [IO.File]::WriteAllText((Join-Path $backendRoot "python_embeded\python.exe"), "python", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $backendRoot "ComfyUI\main.py"), "main", [Text.Encoding]::ASCII)

    $oldFrontend = Join-Path $fixture "payload\PRISM-H3-Console"
    [IO.Directory]::CreateDirectory((Join-Path $oldFrontend "resources")) | Out-Null
    [IO.File]::WriteAllText((Join-Path $oldFrontend "PRISM H3 Console.exe"), "old-frontend", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $oldFrontend "resources\old-marker.txt"), "0.4.39", [Text.Encoding]::ASCII)

    $stateRoot = Join-Path $fixture ".prism-h3-components"
    [IO.Directory]::CreateDirectory($stateRoot) | Out-Null
    foreach ($component in @($catalog.components | Where-Object { [bool]$_.required })) {
        $signatureParts = @($component.files | ForEach-Object { ([string]$_.name) + ":" + ([string]$_.sha256) })
        $receipt = [pscustomobject][ordered]@{
            schema_version = 1; catalog_id = [string]$catalog.catalog_id
            component_id = [string]$component.id; payload_id = [string]$component.payload_id
            component_signature = [string]::Join([char]124, [string[]]$signatureParts)
            installed_at = [DateTimeOffset]::Now.ToString("o"); archive_files = @($component.files)
        }
        $manifest = [pscustomobject][ordered]@{ schema_version = 1; component_id = [string]$component.payload_id; files = @() }
        [IO.File]::WriteAllText((Join-Path $stateRoot (([string]$component.id) + ".receipt.json")), ($receipt | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding($false)))
        [IO.File]::WriteAllText((Join-Path $stateRoot (([string]$component.id) + ".manifest.json")), ($manifest | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding($false)))
    }

    $output = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -SkipHardwareCheck -Preset 8gb -Acceleration no -RtxSuperResolution no -Ref2VA no -InstallRoot $fixture -ShortcutRoot $shortcutRoot -ComponentRoot $componentRoot 2>&1 | ForEach-Object { [string]$_ })
    if ($LASTEXITCODE -ne 0) { throw "v21 in-place frontend update failed: $($output -join ' | ')" }

    $newExe = Get-ChildItem -LiteralPath (Join-Path $fixture "payload\PRISM-H3-Console") -File -Filter "*.exe" |
        Where-Object { $_.Name.StartsWith("PRISM H3", [StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1 -ExpandProperty FullName
    if (-not $newExe -or -not (Test-Path -LiteralPath $newExe -PathType Leaf)) { throw "Updated frontend executable is missing." }
    if (-not ([string](Get-Item -LiteralPath $newExe).VersionInfo.FileVersion).StartsWith("0.4.47")) { throw "Updated frontend is not 0.4.47." }
    $profile = Get-Content -LiteralPath (Join-Path $fixture "payload\package.profile.json") -Raw | ConvertFrom-Json
    if ([string]$profile.frontend_version -ne "0.4.47") { throw "Installed profile frontend version is incorrect." }
    $backupMarker = Get-ChildItem -LiteralPath (Join-Path $fixture ".prism-h3-update-backup") -Recurse -File -Filter "old-marker.txt" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $backupMarker) { throw "Previous frontend was not preserved in the update backup." }
    Write-Output "PRISM_H3_UNIFIED_V21_FRONTEND_UPDATE_OK"
} finally {
    if (-not $KeepFixture) {
        foreach ($path in @($fixture, $shortcutRoot)) {
            if (Test-Path -LiteralPath $path -PathType Container) { Remove-Item -LiteralPath $path -Recurse -Force }
        }
    }
}
