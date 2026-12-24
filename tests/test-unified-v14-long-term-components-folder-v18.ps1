param([string]$InstallerPath = "")

$ErrorActionPreference = "Stop"

$installer = if ([string]::IsNullOrWhiteSpace($InstallerPath)) {
    Join-Path $PSScriptRoot "..\packaging\unified-v14\PRISM-H3-Unified-Install.ps1"
} else {
    [IO.Path]::GetFullPath($InstallerPath)
}
if (-not (Test-Path -LiteralPath $installer -PathType Leaf)) { throw "Unified v14 installer source was not found." }

$tokens = $null
$parseErrors = $null
$installerAst = [Management.Automation.Language.Parser]::ParseFile($installer, [ref]$tokens, [ref]$parseErrors)
if (@($parseErrors).Count -ne 0) { throw "Unified v18 installer AST parse failed." }

foreach ($functionName in @("Get-ComponentFileNameVariants", "Resolve-ComponentFileSet", "Get-ComponentPreferredFileNames", "Test-ComponentInstalled", "Resolve-ComponentDirectory")) {
    $functionAst = $installerAst.FindAll({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $functionName }, $true) | Select-Object -First 1
    if ($null -eq $functionAst) { throw "Unified v18 helper function is missing: $functionName" }
    . ([scriptblock]::Create($functionAst.Extent.Text))
}

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$allowedParent = Join-Path $workspace "staging-tests"
$fixture = Join-Path $allowedParent "unified-v14-v18-long-term-components-autodiscovery"
if (-not $fixture.StartsWith($allowedParent + "\", [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe v18 fixture path." }
if (Test-Path -LiteralPath $fixture) { [IO.Directory]::Delete($fixture, $true) }

try {
    $entryRoot = Join-Path $fixture "current-entry\zero-volume"
    $longTermName = -join @([char]0x957F, [char]0x671F, [char]0x590D, [char]0x7528, [char]0x7EC4, [char]0x4EF6)
    $longTermRoot = Join-Path $fixture $longTermName
    $componentFolder = Join-Path $longTermRoot "01_component"
    [IO.Directory]::CreateDirectory($entryRoot) | Out-Null
    [IO.Directory]::CreateDirectory($componentFolder) | Out-Null
    [IO.File]::WriteAllText((Join-Path $componentFolder "Synthetic.7z"), "fixture", [Text.Encoding]::ASCII)

    $script:Root = [IO.Path]::GetFullPath($entryRoot).TrimEnd("\")
    $script:Ui = [pscustomobject]@{ component_incomplete_console = "missing {missing}" }
    $ComponentRoot = ""
    $NoUi = $true
    $component = [pscustomobject]@{
        id = "synthetic"
        display_name = "synthetic"
        files = @([pscustomobject]@{ name = "Synthetic.7z" })
    }

    $resolved = Resolve-ComponentDirectory -SelectedComponents @($component) -Target (Join-Path $fixture "installed")
    if ([IO.Path]::GetFullPath($resolved) -ne [IO.Path]::GetFullPath($longTermRoot)) {
        throw "Unified v18 did not auto-discover the sibling long-term reusable-components directory."
    }
} finally {
    if (Test-Path -LiteralPath $fixture) { [IO.Directory]::Delete($fixture, $true) }
}

Write-Output "PRISM_H3_UNIFIED_V14_LONG_TERM_COMPONENTS_FOLDER_V18_OK"
