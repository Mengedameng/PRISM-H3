$ErrorActionPreference = "Stop"
$stageParent = Join-Path $PSScriptRoot "..\packaging\unified-v14-zero-stage"
$root = Get-ChildItem -LiteralPath $stageParent -Directory | Where-Object { $_.Name -like "*2026-08-17_v17*" } | Select-Object -First 1 -ExpandProperty FullName
if ([string]::IsNullOrWhiteSpace($root)) { throw "Unified v14 stage was not found." }
$installer = Join-Path $root "PRISM-H3-Unified-Install.ps1"
$catalog = Get-Content -LiteralPath (Join-Path $root "COMPONENT_CATALOG.json") -Raw | ConvertFrom-Json
$entry = @($catalog.components | Where-Object id -eq "herrgotts-h3-infinite-v121")
if ($catalog.frontend_version -ne "0.4.39") { throw "Unified v14 catalog frontend mismatch." }
if ($entry.Count -ne 1 -or $entry[0].default_8gb -or -not $entry[0].default_12gb) { throw "Herrgotts profile routing is invalid." }
$catalogFiles = @($catalog.components | ForEach-Object { @($_.files) })
if ($catalogFiles.Count -ne 18 -or @($catalogFiles | Where-Object { $null -eq $_.PSObject.Properties["aliases"] -or @($_.aliases).Count -ne 1 }).Count -ne 0) {
    throw "Unified v17 catalog does not preserve exactly one numbered alias for every component file."
}
for ($componentIndex = 0; $componentIndex -lt @($catalog.components).Count; $componentIndex++) {
    $expectedPrefix = ($componentIndex + 1).ToString("00") + "_"
    if (@($catalog.components[$componentIndex].files | Where-Object { -not ([string]($_.aliases[0])).StartsWith($expectedPrefix, [StringComparison]::Ordinal) }).Count -ne 0) {
        throw "Unified v17 component numbering is not stable at index $componentIndex."
    }
}
$sevenZip = Join-Path $root "tools\7za.exe"
$portable = Join-Path $root "frontend\PRISM-H3-Console-Portable-0.4.39.zip"
$portableWork = Join-Path ([IO.Path]::GetTempPath()) ("prism-h3-unified-v14-portable-" + [guid]::NewGuid().ToString("N"))
try {
    [IO.Directory]::CreateDirectory($portableWork) | Out-Null
    & $sevenZip x $portable ("-o" + $portableWork) -y | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Unified v14 portable extraction failed." }
    $portableExe = Get-ChildItem -LiteralPath $portableWork -Recurse -Filter "*.exe" | Where-Object { $_.Name.StartsWith("PRISM H3", [StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1
    if ($null -eq $portableExe -or -not $portableExe.VersionInfo.FileVersion.StartsWith("0.4.39")) { throw "Unified v14 portable frontend is not 0.4.39." }
    $portableAsar = Join-Path $portableWork "PRISM-H3-Console\resources\app.asar"
    if (-not (Test-Path -LiteralPath $portableAsar -PathType Leaf)) { throw "Unified v14 portable app.asar is missing." }
    $portableAsarHash = (Get-FileHash -LiteralPath $portableAsar -Algorithm SHA256).Hash
    if ($portableAsarHash -ne "A1C5CC650B3CAE70AAF1C0912C300694073C08A6E6D9D8311C5AF8D28C77389B") { throw "Unified v14 portable app.asar does not match the tested 0.4.39 candidate." }
} finally {
    if (Test-Path -LiteralPath $portableWork) { Remove-Item -LiteralPath $portableWork -Recurse -Force }
}
$source = Get-Content -LiteralPath $installer -Raw
foreach ($required in @("Test-ReceiptMatchesComponent", "Get-ComponentFileNameVariants", "Resolve-ComponentFileSet", "Get-ComponentPreferredFileNames", "Get-ComponentManifestIntegrityEntries", "Get-SelectedComponentSupersededRoots", "Test-IsSupersededBySelectedComponent", "files list nor a safe payload target", "Get-ChildItem -LiteralPath `$installedTarget -Recurse -File -Force")) {
    if (-not $source.Contains($required)) { throw "Unified v14 manifest recovery is incomplete: $required" }
}
[void][ScriptBlock]::Create($source)
& (Join-Path $PSScriptRoot "test-unified-v14-overlay-manifest.ps1") -InstallerPath $installer
if ($LASTEXITCODE -ne 0) { throw "Unified v14 manifest regression failed." }

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$allowedParent = Join-Path $workspace "staging-tests"
$tokens = $null
$parseErrors = $null
$installerAst = [Management.Automation.Language.Parser]::ParseFile($installer, [ref]$tokens, [ref]$parseErrors)
if (@($parseErrors).Count -ne 0) { throw "Unified v17 installer AST parse failed." }
foreach ($functionName in @("Get-ComponentFileNameVariants", "Resolve-ComponentFileSet", "Get-ComponentPreferredFileNames", "Test-ComponentFiles")) {
    $functionAst = $installerAst.FindAll({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $functionName }, $true) | Select-Object -First 1
    if ($null -eq $functionAst) { throw "Unified v17 helper function is missing: $functionName" }
    . ([scriptblock]::Create($functionAst.Extent.Text))
}
$variantRoot = Join-Path $allowedParent "unified-v14-v17-folder-resolution"
if (-not $variantRoot.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe variant fixture path." }
if (Test-Path -LiteralPath $variantRoot) { [IO.Directory]::Delete($variantRoot, $true) }
$legacyVariantRoot = Join-Path $variantRoot "legacy"
$numberedVariantRoot = Join-Path $variantRoot "numbered"
$mixedVariantRoot = Join-Path $variantRoot "mixed"
$nestedVariantRoot = Join-Path $variantRoot "nested"
$nestedComponentRoot = Join-Path $nestedVariantRoot "01_FL2VA"
$splitNestedRoot = Join-Path $variantRoot "split-nested"
$splitNestedA = Join-Path $splitNestedRoot "01_part-a"
$splitNestedB = Join-Path $splitNestedRoot "02_part-b"
$ambiguousRoot = Join-Path $variantRoot "ambiguous"
$ambiguousA = Join-Path $ambiguousRoot "01_copy-a"
$ambiguousB = Join-Path $ambiguousRoot "02_copy-b"
foreach ($path in @($legacyVariantRoot, $numberedVariantRoot, $mixedVariantRoot, $nestedComponentRoot, $splitNestedA, $splitNestedB, $ambiguousA, $ambiguousB)) { [IO.Directory]::CreateDirectory($path) | Out-Null }
$syntheticFiles = New-Object System.Collections.Generic.List[object]
for ($partIndex = 1; $partIndex -le 3; $partIndex++) {
    $legacyName = "Synthetic.7z.00$partIndex"
    $numberedName = "01_Synthetic.7z.00$partIndex"
    $content = "part-$partIndex"
    [IO.File]::WriteAllText((Join-Path $legacyVariantRoot $legacyName), $content, [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $numberedVariantRoot $numberedName), $content, [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $nestedComponentRoot $legacyName), $content, [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $ambiguousA $legacyName), $content, [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $ambiguousB $legacyName), $content, [Text.Encoding]::ASCII)
    $splitRoot = if ($partIndex -eq 1) { $splitNestedA } else { $splitNestedB }
    [IO.File]::WriteAllText((Join-Path $splitRoot $legacyName), $content, [Text.Encoding]::ASCII)
    $mixedName = if ($partIndex -eq 1) { $legacyName } else { $numberedName }
    [IO.File]::WriteAllText((Join-Path $mixedVariantRoot $mixedName), $content, [Text.Encoding]::ASCII)
    $syntheticFiles.Add([pscustomobject][ordered]@{
        name = $legacyName
        aliases = @($numberedName)
        bytes = [Text.Encoding]::ASCII.GetByteCount($content)
        sha256 = (Get-FileHash -LiteralPath (Join-Path $legacyVariantRoot $legacyName) -Algorithm SHA256).Hash
    })
}
$syntheticComponent = [pscustomobject][ordered]@{ id = "synthetic-multipart"; display_name = "synthetic"; archive_first = "Synthetic.7z.001"; files = $syntheticFiles.ToArray() }
if ((Resolve-ComponentFileSet -Component $syntheticComponent -Root $legacyVariantRoot).id -ne "legacy") { throw "Legacy multipart component names are no longer accepted." }
if ((Resolve-ComponentFileSet -Component $syntheticComponent -Root $numberedVariantRoot).id -ne "alias-1") { throw "Numbered multipart component names are not accepted." }
if ($null -ne (Resolve-ComponentFileSet -Component $syntheticComponent -Root $mixedVariantRoot)) { throw "Mixed legacy and numbered multipart names must be rejected before extraction." }
$nestedSet = Resolve-ComponentFileSet -Component $syntheticComponent -Root $nestedVariantRoot
if ($nestedSet.id -ne "legacy" -or [IO.Path]::GetFullPath([string]$nestedSet.root) -ne [IO.Path]::GetFullPath($nestedComponentRoot)) { throw "Numbered component subfolder was not resolved as one complete set." }
if ($null -ne (Resolve-ComponentFileSet -Component $syntheticComponent -Root $splitNestedRoot)) { throw "Multipart files split across numbered folders must be rejected." }
$ambiguousRejected = $false
try { [void](Resolve-ComponentFileSet -Component $syntheticComponent -Root $ambiguousRoot) } catch { $ambiguousRejected = $_.Exception.Message -like "Ambiguous component file sets*" }
if (-not $ambiguousRejected) { throw "Duplicate complete component folders must be rejected as ambiguous." }
$script:Ui = [pscustomobject]@{ verify_component = "verify {name}" }
if ((Test-ComponentFiles -Component $syntheticComponent -Root $numberedVariantRoot).id -ne "alias-1") { throw "Numbered multipart hash verification failed." }
if ((Test-ComponentFiles -Component $syntheticComponent -Root $nestedVariantRoot).root -ne $nestedComponentRoot) { throw "Nested multipart hash verification failed." }
$fixture = Join-Path $allowedParent "unified-v14-v17-resume"
$shortcutRoot = Join-Path $allowedParent "unified-v14-v17-resume-shortcuts"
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
[IO.Directory]::CreateDirectory((Join-Path $fixture "payload\PRISM-H3-Console")) | Out-Null
[IO.File]::WriteAllText((Join-Path $backendRoot "python_embeded\python.exe"), "python", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $backendRoot "ComfyUI\main.py"), "main", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $fixture "payload\PRISM-H3-Console\PRISM H3 Console.exe"), "old-frontend", [Text.Encoding]::ASCII)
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
if ($LASTEXITCODE -ne 0) { throw "Unified v14 simulated v10 resume failed: $($resumeOutput -join ' | ')" }
$integrity = Get-Content -LiteralPath (Join-Path $fixture "package.integrity.json") -Raw | ConvertFrom-Json
$expectedHerrgottsPath = $herrgottsRelative + "\nodes.py"
$recovered = @($integrity.files | Where-Object { [string]$_.relative_path -eq $expectedHerrgottsPath })
if ($recovered.Count -ne 1 -or [string]$recovered[0].sha256 -ne (Get-FileHash -LiteralPath $herrgottsNodePath -Algorithm SHA256).Hash) {
    throw "Unified v14 resume did not preserve and index the already installed Herrgotts component."
}
if (@($integrity.files | Where-Object { ([string]$_.relative_path).StartsWith($staleMotionRoot, [StringComparison]::OrdinalIgnoreCase) }).Count -ne 0) {
    throw "Unified v14 resume retained the Herrgotts-superseded Motion Context path."
}
if (-not (Test-Path -LiteralPath (Join-Path $fixture "payload\PRISM-H3-Console") -PathType Container)) {
    throw "Unified v14 resume did not finish frontend installation."
}
$installedFrontendExe = Get-ChildItem -LiteralPath (Join-Path $fixture "payload\PRISM-H3-Console") -Filter "*.exe" -File | Where-Object { $_.Name.StartsWith("PRISM H3", [StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1
if ($null -eq $installedFrontendExe -or -not $installedFrontendExe.VersionInfo.FileVersion.StartsWith("0.4.39")) {
    throw "Unified v14 resume did not update the installed frontend to 0.4.39."
}
$installedAsar = Join-Path $fixture "payload\PRISM-H3-Console\resources\app.asar"
if (-not (Test-Path -LiteralPath $installedAsar -PathType Leaf)) { throw "Unified v14 installed app.asar is missing." }
if ((Get-FileHash -LiteralPath $installedAsar -Algorithm SHA256).Hash -ne "A1C5CC650B3CAE70AAF1C0912C300694073C08A6E6D9D8311C5AF8D28C77389B") {
    throw "Unified v14 installed app.asar does not match the tested 0.4.39 candidate."
}
$oldFrontendBackup = Get-ChildItem -LiteralPath (Join-Path $fixture ".prism-h3-update-backup") -Recurse -Filter "PRISM H3 Console.exe" -File -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $oldFrontendBackup) { throw "Unified v14 resume did not preserve the previous frontend backup." }

$herrgottsReceiptPath = Join-Path $stateRoot "herrgotts-h3-infinite-v121.receipt.json"
$legacyReceipt = Get-Content -LiteralPath $herrgottsReceiptPath -Raw | ConvertFrom-Json
$legacyReceipt.PSObject.Properties.Remove("component_signature")
[IO.File]::WriteAllText($herrgottsReceiptPath, ($legacyReceipt | ConvertTo-Json -Depth 8) + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
$herrgottsArchive = Get-ChildItem -LiteralPath (Join-Path $workspace "packaging") -Recurse -File -Filter "PRISM-H3_Unified-Herrgotts-H3-Infinite-v1.2.1_2026-08-16_v01_candidate.7z" | Select-Object -First 1
if ($null -eq $herrgottsArchive) { throw "Herrgotts component archive was not found for legacy receipt regression." }
$numberedComponentRoot = Join-Path $allowedParent "unified-v14-v17-numbered-folders"
if (-not $numberedComponentRoot.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe numbered component fixture path." }
if (Test-Path -LiteralPath $numberedComponentRoot) { [IO.Directory]::Delete($numberedComponentRoot, $true) }
[IO.Directory]::CreateDirectory($numberedComponentRoot) | Out-Null
$numberedHerrgottsRoot = Join-Path $numberedComponentRoot "10_Herrgotts长视频组件"
[IO.Directory]::CreateDirectory($numberedHerrgottsRoot) | Out-Null
$legacyHerrgottsName = [string]$entry[0].files[0].name
Copy-Item -LiteralPath $herrgottsArchive.FullName -Destination (Join-Path $numberedHerrgottsRoot $legacyHerrgottsName)
$legacyOutput = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -SkipHardwareCheck -Preset 12gb -Acceleration yes -RtxSuperResolution yes -Ref2VA yes -InstallRoot $fixture -ShortcutRoot $shortcutRoot -ComponentRoot $numberedComponentRoot 2>&1 | ForEach-Object { [string]$_ })
if ($LASTEXITCODE -ne 0) { throw "Unified v14 legacy receipt upgrade failed: $($legacyOutput -join ' | ')" }
$upgradedReceipt = Get-Content -LiteralPath $herrgottsReceiptPath -Raw | ConvertFrom-Json
$upgradedSignatureProperty = $upgradedReceipt.PSObject.Properties["component_signature"]
if ($null -eq $upgradedSignatureProperty -or [string]::IsNullOrWhiteSpace([string]$upgradedSignatureProperty.Value)) {
    throw "Unified v14 did not replace the legacy receipt with a signed receipt."
}
Write-Output "PRISM_H3_UNIFIED_V14_COMPONENT_FOLDERS_V17_OK"
