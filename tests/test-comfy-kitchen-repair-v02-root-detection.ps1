[CmdletBinding()]
param(
    [string]$RepairScript = "E:\ChatGPT\minimax\scripts\PRISM-H3-Repair-ComfyKitchen.ps1"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $RepairScript -PathType Leaf)) {
    throw "Repair script is missing: $RepairScript"
}

$tokens = $null
$parseErrors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($RepairScript, [ref]$tokens, [ref]$parseErrors)
if (@($parseErrors).Count -ne 0) {
    throw "Repair script parse failed: $($parseErrors -join ' | ')"
}

$functionAst = $ast.Find({
    param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq "Resolve-PrismInstallRoot"
}, $true)
if ($null -eq $functionAst) {
    throw "Resolve-PrismInstallRoot was not found."
}

$functionText = $functionAst.Extent.Text

function Invoke-RootDetectionCase {
    param(
        [Parameter(Mandatory = $true)] [ValidateSet("zero", "single", "multiple")] [string]$Mode
    )

    & {
        Set-StrictMode -Version 2.0
        $NoUi = $true
        $mockMode = $Mode
        Invoke-Expression $functionText

        function Test-Path {
            param(
                [string]$LiteralPath,
                [string]$PathType
            )
            $null = $PathType
            switch ($mockMode) {
                "zero" { return $false }
                "single" { return $LiteralPath.StartsWith("E:\PRISM\", [StringComparison]::OrdinalIgnoreCase) }
                "multiple" {
                    return $LiteralPath.StartsWith("E:\PRISM\", [StringComparison]::OrdinalIgnoreCase) -or
                        $LiteralPath.StartsWith("D:\PRISM\", [StringComparison]::OrdinalIgnoreCase)
                }
            }
        }

        if ($mockMode -eq "single") {
            $resolved = Resolve-PrismInstallRoot -RequestedRoot ""
            if ($resolved -ne "E:\PRISM") {
                throw "Single-match detection returned an unexpected root: $resolved"
            }
            return
        }

        try {
            Resolve-PrismInstallRoot -RequestedRoot ""
            throw "The $mockMode case should have stopped with a controlled no-UI message."
        } catch {
            $message = [string]$_.Exception.Message
            if ($message -match "property 'Count'|PropertyNotFoundException") {
                throw "The $mockMode case still triggers the PowerShell 5.1 Count failure: $message"
            }
            if (-not $message.Contains("InstallRoot")) {
                throw "The $mockMode case returned an unexpected error: $message"
            }
        }
    }
}

Invoke-RootDetectionCase -Mode zero
Invoke-RootDetectionCase -Mode single
Invoke-RootDetectionCase -Mode multiple

[pscustomobject][ordered]@{
    status = "passed"
    powershell = $PSVersionTable.PSVersion.ToString()
    zero_match = "controlled"
    single_match = "resolved"
    multiple_match = "controlled"
} | ConvertTo-Json -Depth 4
