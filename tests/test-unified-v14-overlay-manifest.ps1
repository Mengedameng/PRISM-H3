[CmdletBinding()]
param([string]$InstallerPath = "")

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$installer = if ([string]::IsNullOrWhiteSpace($InstallerPath)) { Join-Path $workspace "packaging\unified-v14\PRISM-H3-Unified-Install.ps1" } else { [IO.Path]::GetFullPath($InstallerPath) }
$installerRoot = Split-Path -Parent $installer
$catalogPath = Join-Path $installerRoot "COMPONENT_CATALOG.json"

$tokens = $null
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($installer, [ref]$tokens, [ref]$errors)
if (@($errors).Count -gt 0) { throw "Unified v14 installer has PowerShell parse errors." }
foreach ($name in @("Test-IsMutableIntegrityPath", "Test-IsSupersededIntegrityPath", "Test-IsSupersededBySelectedComponent", "Merge-IntegrityEntries")) {
    $functionAst = $ast.Find({
        param($node)
        $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name
    }, $true)
    if ($null -eq $functionAst) { throw "Production function is missing: $name" }
    Invoke-Expression $functionAst.Extent.Text
}

$catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding UTF8 | ConvertFrom-Json
$script:FrontendVersion = [string]$catalog.frontend_version
$ids = @($catalog.components | ForEach-Object { [string]$_.id })
$runtimeIndex = [Array]::IndexOf($ids, "runtime-win-cuda13")
$accelerationIndex = [Array]::IndexOf($ids, "acceleration-h3")
$updateIndex = [Array]::IndexOf($ids, "h3-current-update-20260814")
$pythonDepsIndex = [Array]::IndexOf($ids, "runtime-python-deps-comfy-kitchen-028")
if ($runtimeIndex -lt 0 -or $accelerationIndex -lt 0 -or $updateIndex -lt 0 -or $pythonDepsIndex -lt 0 -or $updateIndex -le $runtimeIndex -or $updateIndex -le $accelerationIndex -or $pythonDepsIndex -le $updateIndex) {
    throw "H3 current update must remain after runtime and acceleration components in catalog order."
}
$pythonDeps = @($catalog.components | Where-Object { [string]$_.id -eq "runtime-python-deps-comfy-kitchen-028" })
if ($pythonDeps.Count -ne 1 -or -not [bool]$pythonDeps[0].required -or [string]$pythonDeps[0].payload_id -ne "unified-runtime-python-deps-comfy-kitchen-028") {
    throw "Comfy Kitchen repair component must remain required and keep its payload identity."
}

$observed = [ordered]@{
    "payload\backend\ComfyUI-H3\ComfyUI\.coderabbit.yaml" = @([int64]4746, [int64]4970)
    "payload\backend\ComfyUI-H3\ComfyUI\comfy\ldm\minimax\audio_vae.py" = @([int64]16361, [int64]16393)
    "payload\backend\ComfyUI-H3\ComfyUI\comfy\ldm\minimax\model.py" = @([int64]33905, [int64]34198)
    "payload\backend\ComfyUI-H3\ComfyUI\comfy\model_sampling.py" = @([int64]15394, [int64]16349)
    "payload\backend\ComfyUI-H3\ComfyUI\comfy\ops.py" = @([int64]79025, [int64]80350)
    "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-KJNodes\__init__.py" = @([int64]30784, [int64]31418)
}

$entries = New-Object System.Collections.Generic.List[object]
foreach ($path in $observed.Keys) {
    $sizes = @($observed[$path])
    $entries.Add([pscustomobject][ordered]@{ relative_path = $path; size_bytes = $sizes[0]; sha256 = ("A" * 64) })
}
foreach ($path in $observed.Keys) {
    $sizes = @($observed[$path])
    $variant = if ($path.EndsWith(".coderabbit.yaml", [StringComparison]::OrdinalIgnoreCase)) { $path.ToUpperInvariant().Replace("\", "/") } else { $path }
    $entries.Add([pscustomobject][ordered]@{ relative_path = $variant; size_bytes = $sizes[1]; sha256 = ("B" * 64) })
}
$mutablePyc = "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-Spectrum-MiniMax-H3\comfyui_spectrum_h3\__pycache__\__init__.cpython-313.pyc"
$entries.Add([pscustomobject][ordered]@{ relative_path = $mutablePyc; size_bytes = [int64]3113; sha256 = ("C" * 64) })

$merged = @(Merge-IntegrityEntries -Entries ($entries.ToArray()))
if ($merged.Count -ne $observed.Count) { throw "Overlay merge did not deduplicate paths: $($merged.Count)" }
if (@($merged | Where-Object { [string]$_.relative_path -match '(?i)__pycache__|\.(pyc|pyo)$' }).Count -ne 0) {
    throw "Mutable Python bytecode cache must not enter final package integrity."
}
foreach ($path in $observed.Keys) {
    $expected = [int64](@($observed[$path])[1])
    $entry = @($merged | Where-Object { ([string]$_.relative_path).Replace("/", "\").Equals($path, [StringComparison]::OrdinalIgnoreCase) })
    if ($entry.Count -ne 1 -or [int64]$entry[0].size_bytes -ne $expected -or [string]$entry[0].sha256 -ne ("B" * 64)) {
        throw "Later overlay did not win for $path"
    }
}

$writeMetadata = $ast.Find({
    param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq "Write-PackageMetadata"
}, $true)
if ($null -eq $writeMetadata -or -not $writeMetadata.Extent.Text.Contains("Merge-IntegrityEntries")) {
    throw "Write-PackageMetadata is not wired to the tested merge function."
}

foreach ($name in @("Get-FileSha256", "Read-Json", "Write-Json", "New-IntegrityEntry", "Get-ApprovedLocalIntegrityOverrides", "Get-ComponentManifestIntegrityEntries", "Get-SelectedComponentSupersededRoots", "Test-IsSupersededBySelectedComponent", "Write-PackageMetadata")) {
    $functionAst = $ast.Find({
        param($node)
        $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name
    }, $true)
    if ($null -eq $functionAst) { throw "Production function is missing: $name" }
    Invoke-Expression $functionAst.Extent.Text
}

$allowedParent = Join-Path $workspace "staging-tests"
$fixture = Join-Path $allowedParent "unified-v14-overlay-manifest"
$shortcutRoot = Join-Path $allowedParent "unified-v14-overlay-manifest-shortcuts"
$report = Join-Path $allowedParent "unified-v14-overlay-manifest-report.json"
foreach ($path in @($fixture, $shortcutRoot)) {
    if (-not $path.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe fixture path." }
    if (Test-Path -LiteralPath $path) { [IO.Directory]::Delete($path, $true) }
}
if (Test-Path -LiteralPath $report) { [IO.File]::Delete($report) }
$frontendRoot = Join-Path $fixture "payload\PRISM-H3-Console"
$backendRoot = Join-Path $fixture "payload\backend\ComfyUI-H3"
$stateRoot = Join-Path $fixture ".prism-h3-components"
[IO.Directory]::CreateDirectory($frontendRoot) | Out-Null
[IO.Directory]::CreateDirectory((Join-Path $backendRoot "ComfyUI\comfy\ldm\minimax")) | Out-Null
[IO.Directory]::CreateDirectory((Join-Path $backendRoot "python_embeded")) | Out-Null
[IO.Directory]::CreateDirectory($stateRoot) | Out-Null
[IO.File]::WriteAllText((Join-Path $frontendRoot "PRISM H3 Fixture.exe"), "frontend", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $backendRoot "python_embeded\python.exe"), "python", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $backendRoot "ComfyUI\main.py"), "main", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $backendRoot "run_h3_conservative.bat"), "@echo off", [Text.Encoding]::ASCII)
$overlayRelative = "payload\backend\ComfyUI-H3\ComfyUI\comfy\ldm\minimax\model.py"
$overlayPath = Join-Path $fixture $overlayRelative
[IO.File]::WriteAllText($overlayPath, "new-overlay-model", [Text.Encoding]::ASCII)
$overlayItem = Get-Item -LiteralPath $overlayPath
$overlayHash = (Get-FileHash -LiteralPath $overlayPath -Algorithm SHA256).Hash
$mutableRelative = "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-Spectrum-MiniMax-H3\comfyui_spectrum_h3\__pycache__\__init__.cpython-313.pyc"
$mutablePath = Join-Path $fixture $mutableRelative
[IO.Directory]::CreateDirectory((Split-Path -Parent $mutablePath)) | Out-Null
[IO.File]::WriteAllText($mutablePath, "regenerated-python-cache-with-a-different-size", [Text.Encoding]::ASCII)
$oldKitchenDistRelative = "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\comfy_kitchen-0.2.26.dist-info\METADATA"
$newKitchenDistRelative = "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages\comfy_kitchen-0.2.28.dist-info\METADATA"
$newKitchenDistPath = Join-Path $fixture $newKitchenDistRelative
[IO.Directory]::CreateDirectory((Split-Path -Parent $newKitchenDistPath)) | Out-Null
[IO.File]::WriteAllText($newKitchenDistPath, "Version: 0.2.28", [Text.Encoding]::ASCII)
$newKitchenDistItem = Get-Item -LiteralPath $newKitchenDistPath
$newKitchenDistHash = (Get-FileHash -LiteralPath $newKitchenDistPath -Algorithm SHA256).Hash
$herrgottsRelative = "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Herrgotts-H3-Infinite-Continuation-Suite"
$herrgottsRoot = Join-Path $fixture $herrgottsRelative
[IO.Directory]::CreateDirectory($herrgottsRoot) | Out-Null
$herrgottsNodePath = Join-Path $herrgottsRoot "nodes.py"
[IO.File]::WriteAllText($herrgottsNodePath, "herrgotts-fixture", [Text.Encoding]::ASCII)
$herrgottsNodeItem = Get-Item -LiteralPath $herrgottsNodePath
$herrgottsNodeHash = (Get-FileHash -LiteralPath $herrgottsNodePath -Algorithm SHA256).Hash
$staleMotionRoot = "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-H3-Motion-Context"
$staleMotionRelative = $staleMotionRoot + "\nodes.py"
Write-Json -Path (Join-Path $stateRoot "runtime-win-cuda13.manifest.json") -Value ([pscustomobject][ordered]@{
    files = @(
        [pscustomobject][ordered]@{ relative_path = $overlayRelative; size_bytes = 3; sha256 = ("A" * 64) },
        [pscustomobject][ordered]@{ relative_path = $oldKitchenDistRelative; size_bytes = 17; sha256 = ("D" * 64) }
    )
})
Write-Json -Path (Join-Path $stateRoot "acceleration-h3.manifest.json") -Value ([pscustomobject][ordered]@{
    files = @([pscustomobject][ordered]@{ relative_path = $mutableRelative; size_bytes = 3113; sha256 = ("C" * 64) })
})
Write-Json -Path (Join-Path $stateRoot "h3-current-update-20260814.manifest.json") -Value ([pscustomobject][ordered]@{
    files = @(
        [pscustomobject][ordered]@{ relative_path = $overlayRelative; size_bytes = [int64]$overlayItem.Length; sha256 = $overlayHash },
        [pscustomobject][ordered]@{ relative_path = $staleMotionRelative; size_bytes = 123; sha256 = ("E" * 64) }
    )
})
Write-Json -Path (Join-Path $stateRoot "runtime-python-deps-comfy-kitchen-028.manifest.json") -Value ([pscustomobject][ordered]@{
    files = @([pscustomobject][ordered]@{ relative_path = $newKitchenDistRelative; size_bytes = [int64]$newKitchenDistItem.Length; sha256 = $newKitchenDistHash })
})
Write-Json -Path (Join-Path $stateRoot "herrgotts-h3-infinite-v121.manifest.json") -Value ([pscustomobject][ordered]@{
    schema_version = 1
    component_id = "unified-herrgotts-h3-infinite-v121"
    target = $herrgottsRelative.Replace("\", "/")
    supersedes = @($staleMotionRoot.Replace("\", "/"))
})
$selected = @(
    [pscustomobject]@{ id = "runtime-win-cuda13" },
    [pscustomobject]@{ id = "acceleration-h3" },
    [pscustomobject]@{ id = "h3-current-update-20260814" },
    [pscustomobject]@{ id = "herrgotts-h3-infinite-v121" },
    [pscustomobject]@{ id = "runtime-python-deps-comfy-kitchen-028" }
)
Write-PackageMetadata -Target $fixture -Bundle "12gb_plus_full" -RuntimeProfile "12gb_stable" -SelectedComponents $selected -Facts ([pscustomobject]@{ ram_gib = 32; vram_gib = 12 })
$generated = Read-Json (Join-Path $fixture "package.integrity.json")
$generatedOverlay = @($generated.files | Where-Object { [string]$_.relative_path -eq $overlayRelative })
if ($generatedOverlay.Count -ne 1 -or [int64]$generatedOverlay[0].size_bytes -ne [int64]$overlayItem.Length -or [string]$generatedOverlay[0].sha256 -ne $overlayHash) {
    throw "Generated package integrity manifest did not keep the installed overlay version."
}
if (@($generated.files | Where-Object { [string]$_.relative_path -eq $mutableRelative }).Count -ne 0) {
    throw "Generated package integrity manifest retained regenerated Python bytecode."
}
if (@($generated.files | Where-Object { [string]$_.relative_path -eq $oldKitchenDistRelative }).Count -ne 0) {
    throw "Generated package integrity manifest retained superseded comfy-kitchen dist-info."
}
$generatedCurrentKitchen = @($generated.files | Where-Object { [string]$_.relative_path -eq $newKitchenDistRelative })
if ($generatedCurrentKitchen.Count -ne 1 -or [string]$generatedCurrentKitchen[0].sha256 -ne $newKitchenDistHash) {
    throw "Generated package integrity manifest did not keep current comfy-kitchen dist-info."
}
$generatedHerrgotts = @($generated.files | Where-Object { [string]$_.relative_path -eq ($herrgottsRelative + "\nodes.py") })
if ($generatedHerrgotts.Count -ne 1 -or [int64]$generatedHerrgotts[0].size_bytes -ne [int64]$herrgottsNodeItem.Length -or [string]$generatedHerrgotts[0].sha256 -ne $herrgottsNodeHash) {
    throw "Files-less Herrgotts manifest was not rebuilt from its installed target."
}
if (@($generated.files | Where-Object { ([string]$_.relative_path).StartsWith($staleMotionRoot, [StringComparison]::OrdinalIgnoreCase) }).Count -ne 0) {
    throw "Herrgotts supersedes metadata did not remove the retired Motion Context path."
}

$engine = Join-Path $installerRoot "installer\PRISM-H3-InstallEngine.ps1"
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $engine -PackageRoot $fixture -InstallRoot (Join-Path $fixture "payload") -Mode Apply -IntegrityMode Fast -DeploymentMode InPlace -ShortcutMode User -ShortcutRoot $shortcutRoot -ReportPath $report
if ($LASTEXITCODE -ne 0) { throw "Final in-place validation still failed after overlay merge fix: $LASTEXITCODE" }
$engineReport = Read-Json $report
if ([string]$engineReport.status -ne "installed" -or [int]$engineReport.exit_code -ne 0) {
    throw "Final in-place validation report was not successful."
}

[pscustomobject][ordered]@{
    status = "PASS"
    production_function_loaded = $true
    catalog_overlay_order = "passed"
    python_dependency_overlay_order = "passed"
    mutable_python_bytecode_excluded = "passed"
    superseded_python_dist_info_excluded = "passed"
    files_less_component_manifest_rebuilt = "passed"
    selected_component_supersedes_applied = "passed"
    target_machine_mismatch_paths = $observed.Count
    later_overlay_wins = "passed"
    case_and_separator_normalization = "passed"
    package_metadata_integration = "passed"
    final_inplace_engine_validation = "passed"
} | ConvertTo-Json -Depth 4
