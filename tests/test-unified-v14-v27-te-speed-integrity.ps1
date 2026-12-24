[CmdletBinding()]
param([string]$InstallerPath = "")

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$stage = Get-ChildItem -LiteralPath (Join-Path $workspace "packaging\unified-v14-zero-stage") -Directory |
    Where-Object { $_.Name -like "*v27_*" } | Select-Object -First 1
if ($null -eq $stage) { throw "Unified v27 stage is missing." }
$installer = if ([string]::IsNullOrWhiteSpace($InstallerPath)) { Join-Path $stage.FullName "PRISM-H3-Unified-Install.ps1" } else { [IO.Path]::GetFullPath($InstallerPath) }
$catalogPath = Join-Path (Split-Path -Parent $installer) "COMPONENT_CATALOG.json"
$engine = Join-Path (Split-Path -Parent $installer) "installer\PRISM-H3-InstallEngine.ps1"

$tokens = $null
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($installer, [ref]$tokens, [ref]$errors)
if (@($errors).Count -gt 0) { throw "Unified v27 installer has PowerShell parse errors." }
foreach ($name in @(
    "Get-FileSha256", "Read-Json", "Write-Json", "New-IntegrityEntry",
    "Get-ApprovedLocalIntegrityOverrides", "Get-ComponentManifestIntegrityEntries",
    "Get-SelectedComponentSupersededRoots", "Test-IsSupersededBySelectedComponent",
    "Test-IsMutableIntegrityPath", "Test-IsSupersededIntegrityPath",
    "Merge-IntegrityEntries", "Write-PackageMetadata"
)) {
    $functionAst = $ast.Find({
        param($node)
        $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name
    }, $true)
    if ($null -eq $functionAst) { throw "Production function is missing: $name" }
    Invoke-Expression $functionAst.Extent.Text
}

$script:Catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding UTF8 | ConvertFrom-Json
$script:FrontendVersion = [string]$script:Catalog.frontend_version
$allowedParent = [IO.Path]::GetFullPath((Join-Path $workspace "staging-tests")).TrimEnd("\")
$testRoot = Join-Path $allowedParent ("unified-v27-te-integrity-" + [guid]::NewGuid().ToString("N"))
$fixtures = Join-Path $workspace "tests\fixtures\unified-v27"
$relativeModel = "payload\backend\ComfyUI-H3\ComfyUI\comfy\ldm\minimax\model.py"
$originalSha = "1CC079A02BADFCF359DDAD8CB585E99C75F76D08A5AEAC683628FF24E455F0A6"
$teSha = "3708A9333E74175CF7B9D7E18AF52AD37B765A7729F0B78C564ADC8DEA092057"
$selected = @([pscustomobject]@{ id = "h3-current-update-20260814" })

function New-CaseFixture {
    param([Parameter(Mandatory = $true)] [string]$Name, [Parameter(Mandatory = $true)] [string]$ModelSource)
    $root = Join-Path $testRoot $Name
    $frontendRoot = Join-Path $root "payload\PRISM-H3-Console"
    $backendRoot = Join-Path $root "payload\backend\ComfyUI-H3"
    $stateRoot = Join-Path $root ".prism-h3-components"
    [IO.Directory]::CreateDirectory($frontendRoot) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $backendRoot "ComfyUI\comfy\ldm\minimax")) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $backendRoot "python_embeded")) | Out-Null
    [IO.Directory]::CreateDirectory($stateRoot) | Out-Null
    [IO.File]::WriteAllText((Join-Path $frontendRoot "PRISM H3 Fixture.exe"), "frontend", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $backendRoot "python_embeded\python.exe"), "python", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $backendRoot "ComfyUI\main.py"), "main", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $backendRoot "run_h3_conservative.bat"), "@echo off", [Text.Encoding]::ASCII)
    Copy-Item -LiteralPath $ModelSource -Destination (Join-Path $root $relativeModel)
    Write-Json -Path (Join-Path $stateRoot "h3-current-update-20260814.manifest.json") -Value ([pscustomobject][ordered]@{
        files = @([pscustomobject][ordered]@{ relative_path = $relativeModel; size_bytes = [int64]34198; sha256 = $originalSha })
    })
    return $root
}

function Write-And-TestPackage {
    param([Parameter(Mandatory = $true)] [string]$Root, [Parameter(Mandatory = $true)] [string]$ExpectedHash, [Parameter(Mandatory = $true)] [int]$ExpectedExit)
    Write-PackageMetadata -Target $Root -Bundle "12gb_plus_full" -RuntimeProfile "12gb_stable" -SelectedComponents $selected -Facts ([pscustomobject]@{ ram_gib = 32; vram_gib = 12 })
    $integrity = Read-Json (Join-Path $Root "package.integrity.json")
    $entry = @($integrity.files | Where-Object { [string]$_.relative_path -eq $relativeModel })
    if ($entry.Count -ne 1 -or [string]$entry[0].sha256 -ne $ExpectedHash) {
        throw "Unexpected final integrity entry for $Root"
    }
    $report = Join-Path $testRoot ((Split-Path -Leaf $Root) + "-engine-report.json")
    $caseShortcutRoot = Join-Path $testRoot ((Split-Path -Leaf $Root) + "-shortcuts")
    & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $engine -PackageRoot $Root -InstallRoot (Join-Path $Root "payload") -Mode Apply -IntegrityMode Fast -DeploymentMode InPlace -ShortcutMode User -ShortcutRoot $caseShortcutRoot -ReportPath $report | Out-Null
    $engineExit = $LASTEXITCODE
    $engineReport = Read-Json $report
    if ($engineExit -ne $ExpectedExit) { throw "Unexpected engine exit for ${Root}: $engineExit / report=$([int]$engineReport.exit_code) status=$([string]$engineReport.status)" }
    return $engineReport
}

try {
    [IO.Directory]::CreateDirectory($testRoot) | Out-Null
    $originalRoot = New-CaseFixture -Name "original" -ModelSource (Join-Path $fixtures "model.original.py")
    $originalReport = Write-And-TestPackage -Root $originalRoot -ExpectedHash $originalSha -ExpectedExit 0

    $teRoot = New-CaseFixture -Name "te-speed" -ModelSource (Join-Path $fixtures "model.te-speed.py")
    Write-PackageMetadata -Target $teRoot -Bundle "12gb_plus_full" -RuntimeProfile "12gb_stable" -SelectedComponents $selected -Facts ([pscustomobject]@{ ram_gib = 32; vram_gib = 12 })
    $teReportFirst = Write-And-TestPackage -Root $teRoot -ExpectedHash $teSha -ExpectedExit 0

    $unknownRoot = New-CaseFixture -Name "unknown" -ModelSource (Join-Path $fixtures "model.te-speed.py")
    $unknownPath = Join-Path $unknownRoot $relativeModel
    $bytes = [IO.File]::ReadAllBytes($unknownPath)
    $bytes[0] = $bytes[0] -bxor 1
    [IO.File]::WriteAllBytes($unknownPath, $bytes)
    $unknownReport = Write-And-TestPackage -Root $unknownRoot -ExpectedHash $originalSha -ExpectedExit 23
    if ([string]$unknownReport.error.id -ne "SIZE_MISMATCH") { throw "Unknown core mutation was not blocked as SIZE_MISMATCH." }

    $resumeRoot = Join-Path $testRoot "full-resume"
    $resumeBackend = Join-Path $resumeRoot "payload\backend\ComfyUI-H3"
    $resumeFrontend = Join-Path $resumeRoot "payload\PRISM-H3-Console"
    $resumeState = Join-Path $resumeRoot ".prism-h3-components"
    $resumeComponents = Join-Path $testRoot "empty-components"
    $resumeShortcuts = Join-Path $testRoot "full-resume-shortcuts"
    [IO.Directory]::CreateDirectory((Join-Path $resumeBackend "python_embeded")) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $resumeBackend "ComfyUI\comfy\ldm\minimax")) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $resumeFrontend "resources")) | Out-Null
    [IO.Directory]::CreateDirectory($resumeState) | Out-Null
    [IO.Directory]::CreateDirectory($resumeComponents) | Out-Null
    [IO.File]::WriteAllText((Join-Path $resumeBackend "python_embeded\python.exe"), "python", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $resumeBackend "ComfyUI\main.py"), "main", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText((Join-Path $resumeFrontend "PRISM H3 Console.exe"), "old-frontend", [Text.Encoding]::ASCII)
    Copy-Item -LiteralPath (Join-Path $fixtures "model.te-speed.py") -Destination (Join-Path $resumeRoot $relativeModel)
    foreach ($component in @($script:Catalog.components)) {
        $signatureParts = @($component.files | ForEach-Object { ([string]$_.name) + ":" + ([string]$_.sha256) })
        $receipt = [pscustomobject][ordered]@{
            schema_version = 1
            catalog_id = [string]$script:Catalog.catalog_id
            component_id = [string]$component.id
            payload_id = [string]$component.payload_id
            component_signature = [string]::Join([char]124, [string[]]$signatureParts)
            installed_at = [DateTimeOffset]::Now.ToString("o")
            archive_files = @($component.files)
        }
        $dummyRelative = "payload\fixture-components\" + [string]$component.id + ".txt"
        $dummyPath = Join-Path $resumeRoot $dummyRelative
        [IO.Directory]::CreateDirectory((Split-Path -Parent $dummyPath)) | Out-Null
        [IO.File]::WriteAllText($dummyPath, [string]$component.id, [Text.Encoding]::ASCII)
        $dummyEntry = New-IntegrityEntry -FilePath $dummyPath -RelativePath $dummyRelative
        $manifestFiles = if ([string]$component.id -eq "h3-current-update-20260814") {
            @([pscustomobject][ordered]@{ relative_path = $relativeModel; size_bytes = [int64]34198; sha256 = $originalSha }, $dummyEntry)
        } else { @($dummyEntry) }
        $manifest = [pscustomobject][ordered]@{ schema_version = 1; component_id = [string]$component.payload_id; files = $manifestFiles }
        Write-Json -Path (Join-Path $resumeState (([string]$component.id) + ".receipt.json")) -Value $receipt
        Write-Json -Path (Join-Path $resumeState (([string]$component.id) + ".manifest.json")) -Value $manifest
    }
    $previousErrorAction = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $resumeOutput = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer -NoUi -SkipHardwareCheck -Preset 12gb -Acceleration yes -RtxSuperResolution yes -Ref2VA yes -InstallRoot $resumeRoot -ShortcutRoot $resumeShortcuts -ComponentRoot $resumeComponents 2>&1 | ForEach-Object { [string]$_ })
    $resumeExit = $LASTEXITCODE
    $ErrorActionPreference = $previousErrorAction
    if ($resumeExit -ne 0) { throw "Full all-components-skipped resume failed: $resumeExit / $($resumeOutput -join ' | ')" }
    $resumeIntegrity = Read-Json (Join-Path $resumeRoot "package.integrity.json")
    $resumeModel = @($resumeIntegrity.files | Where-Object { [string]$_.relative_path -eq $relativeModel })
    if ($resumeModel.Count -ne 1 -or [string]$resumeModel[0].sha256 -ne $teSha) { throw "Full resume did not preserve the approved TE-Speed core integrity entry." }
    if (-not (Test-Path -LiteralPath (Join-Path $resumeRoot "UNIFIED_INSTALL_RECEIPT_v14.json") -PathType Leaf)) { throw "Full resume receipt is missing." }

    [pscustomobject][ordered]@{
        status = "PASS"
        original_core = [string]$originalReport.status
        te_speed_core = [string]$teReportFirst.status
        te_speed_metadata_repeat = "passed"
        unknown_core = [string]$unknownReport.status
        unknown_exit_code = [int]$unknownReport.exit_code
        full_all_components_skipped_resume = "installed"
        approved_te_sha256 = $teSha
    } | ConvertTo-Json -Depth 4
} finally {
    if (Test-Path -LiteralPath $testRoot -PathType Container) {
        [IO.Directory]::Delete($testRoot, $true)
    }
}
