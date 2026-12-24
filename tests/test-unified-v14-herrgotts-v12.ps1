$ErrorActionPreference = "Stop"
$stageParent = Join-Path $PSScriptRoot "..\packaging\unified-v14-zero-stage"
$root = Get-ChildItem -LiteralPath $stageParent -Directory | Where-Object { $_.Name -like "*2026-08-17_v12*" } | Select-Object -First 1 -ExpandProperty FullName
if ([string]::IsNullOrWhiteSpace($root)) { throw "Unified v12 stage was not found." }
$installer = Join-Path $root "PRISM-H3-Unified-Install.ps1"
$catalog = Get-Content -LiteralPath (Join-Path $root "COMPONENT_CATALOG.json") -Raw | ConvertFrom-Json
$entry = @($catalog.components | Where-Object id -eq "herrgotts-h3-infinite-v121")
if ($catalog.frontend_version -ne "0.4.37") { throw "Unified v12 catalog frontend mismatch." }
if ($entry.Count -ne 1 -or $entry[0].default_8gb -or -not $entry[0].default_12gb) { throw "Herrgotts profile routing is invalid." }
$source = Get-Content -LiteralPath $installer -Raw
foreach ($required in @("Get-ComponentManifestIntegrityEntries", "Get-SelectedComponentSupersededRoots", "Test-IsSupersededBySelectedComponent", "files list nor a safe payload target", "Get-ChildItem -LiteralPath `$installedTarget -Recurse -File -Force")) {
    if (-not $source.Contains($required)) { throw "Unified v12 manifest recovery is incomplete: $required" }
}
[void][ScriptBlock]::Create($source)
& (Join-Path $PSScriptRoot "test-unified-v14-overlay-manifest.ps1") -InstallerPath $installer
if ($LASTEXITCODE -ne 0) { throw "Unified v12 manifest regression failed." }

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$allowedParent = Join-Path $workspace "staging-tests"
$fixture = Join-Path $allowedParent "unified-v14-v12-resume"
$shortcutRoot = Join-Path $allowedParent "unified-v14-v12-resume-shortcuts"
foreach ($path in @($fixture, $shortcutRoot)) {
    if (-not $path.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe fixture path." }
    if (Test-Path -LiteralPath $path) { [IO.Directory]::Delete($path, $true) }
}
$stateRoot = Join-Path $fixture ".prism-h3-components"
$backendRoot = Join-Path $fixture "payload\backend\ComfyUI-H3"
$herrgottsRelative = "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite"
$staleMotionRoot = "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-H3-Motion-Context"
$staleMotionRelative = $staleMotionRoot + "\nodes.py"
[IO.Directory]::CreateDirectory($stateRoot) | Out-Null
[IO.Directory]::CreateDirectory((Join-Path $backendRoot "python_embeded")) | Out-Null
[IO.Directory]::CreateDirectory((Join-Path $backendRoot "ComfyUI")) | Out-Null
[IO.Directory]::CreateDirectory((Join-Path $fixture $herrgottsRelative)) | Out-Null
[IO.File]::WriteAllText((Join-Path $backendRoot "python_embeded\python.exe"), "python", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $backendRoot "ComfyUI\main.py"), "main", [Text.Encoding]::ASCII)
$herrgottsNodePath = Join-Path $fixture ($herrgottsRelative + "\nodes.py")
[IO.File]::WriteAllText($herrgottsNodePath, "installed-by-v10", [Text.Encoding]::ASCII)

$selected = @($catalog.components | Where-Object {
    [bool]$_.required -or [string]$_.id -in @("acceleration-h3", "rtx-super-resolution", "ref2va-native", "herrgotts-h3-infinite-v121")
})
foreach ($component in $selected) {
    $signature = (@($component.files | ForEach-Object { ([string]$_.name) + ":" + ([string]$_.sha256) }) -join "|")
    $receipt = [pscustomobject][ordered]@{
        schema_version = 1
        catalog_id = [string]$catalog.catalog_id
        component_id = [string]$component.id
        payload_id = [string]$component.payload_id
        component_signature = $signature
        installed_at = [DateTimeOffset]::Now.ToString("o")
        archive_files = @($component.files)
    }
    [IO.File]::WriteAllText((Join-Path $stateRoot (([string]$component.id) + ".receipt.json")), ($receipt | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
    $manifest = if ([string]$component.id -eq "herrgotts-h3-infinite-v121") {
        [pscustomobject][ordered]@{ schema_version = 1; component_id = [string]$component.payload_id; target = $herrgottsRelative.Replace("\", "/"); supersedes = @($staleMotionRoot.Replace("\", "/")) }
    } elseif ([string]$component.id -eq "h3-current-update-20260814") {
        [pscustomobject][ordered]@{ schema_version = 1; component_id = [string]$component.payload_id; files = @([pscustomobject][ordered]@{ relative_path = $staleMotionRelative; size_bytes = 123; sha256 = ("E" * 64) }) }
    } else {
        [pscustomobject][ordered]@{ schema_version = 1; component_id = [string]$component.payload_id; files = @() }
    }
    [IO.File]::WriteAllText((Join-Path $stateRoot (([string]$component.id) + ".manifest.json")), ($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
}

$resumeOutput = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -SkipHardwareCheck -Preset 12gb -Acceleration yes -RtxSuperResolution yes -Ref2VA yes -InstallRoot $fixture -ShortcutRoot $shortcutRoot 2>&1 | ForEach-Object { [string]$_ })
if ($LASTEXITCODE -ne 0) { throw "Unified v12 simulated v10 resume failed: $($resumeOutput -join ' | ')" }
$integrity = Get-Content -LiteralPath (Join-Path $fixture "package.integrity.json") -Raw | ConvertFrom-Json
$expectedHerrgottsPath = $herrgottsRelative + "\nodes.py"
$recovered = @($integrity.files | Where-Object { [string]$_.relative_path -eq $expectedHerrgottsPath })
if ($recovered.Count -ne 1 -or [string]$recovered[0].sha256 -ne (Get-FileHash -LiteralPath $herrgottsNodePath -Algorithm SHA256).Hash) {
    throw "Unified v12 resume did not preserve and index the already installed Herrgotts component."
}
if (@($integrity.files | Where-Object { ([string]$_.relative_path).StartsWith($staleMotionRoot, [StringComparison]::OrdinalIgnoreCase) }).Count -ne 0) {
    throw "Unified v12 resume retained the Herrgotts-superseded Motion Context path."
}
if (-not (Test-Path -LiteralPath (Join-Path $fixture "payload\PRISM-H3-Console") -PathType Container)) {
    throw "Unified v12 resume did not finish frontend installation."
}
Write-Output "PRISM_H3_UNIFIED_V14_HERRGOTTS_V12_OK"
