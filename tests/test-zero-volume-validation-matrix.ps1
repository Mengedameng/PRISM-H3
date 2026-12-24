[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$DeliveryRoot,
    [string]$TestBaseRoot = ""
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$delivery = [IO.Path]::GetFullPath($DeliveryRoot).TrimEnd("\")
$allowedTestParent = if ([string]::IsNullOrWhiteSpace($TestBaseRoot)) {
    [IO.Path]::GetFullPath((Join-Path $workspace "staging-tests")).TrimEnd("\")
} else {
    [IO.Path]::GetFullPath($TestBaseRoot).TrimEnd("\")
}
$testRoot = Join-Path $allowedTestParent "zero-volume-validation-matrix"
if (-not $testRoot.StartsWith($allowedTestParent + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unsafe test root: $testRoot"
}
if (Test-Path -LiteralPath $testRoot -PathType Container) {
    [IO.Directory]::Delete($testRoot, $true)
}
[IO.Directory]::CreateDirectory($testRoot) | Out-Null

$installerSource = Join-Path $delivery "PRISM-H3-ZeroVolume-Install.ps1"
$sevenZipSource = Join-Path $delivery "tools\7za.exe"
$updateSource = Join-Path $delivery "update\PRISM-H3-Apply-Frontend-0.4.13.ps1"
foreach ($required in @($installerSource, $sevenZipSource, $updateSource)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Missing fixture source: $required" }
}

function Invoke-ValidationCase {
    param(
        [Parameter(Mandatory = $true)] [string]$Name,
        [Parameter(Mandatory = $true)] [AllowEmptyCollection()] [object[]]$Sets,
        [Parameter(Mandatory = $true)] [int]$ExpectedVolumes,
        [Parameter(Mandatory = $true)] [int]$ExpectedExit,
        [int]$ExpectedCount = -1,
        [int]$Depth = 1,
        [switch]$UnicodeZero,
        [string]$ExpectedToken = ""
    )

    $caseRoot = Join-Path $testRoot $Name
    $packageRoot = Join-Path $caseRoot "package"
    $zeroRoot = $packageRoot
    if ($Depth -eq 1) {
        $zeroName = if ($UnicodeZero) {
            (-join @([char]0x6A21, [char]0x62DF, [char]0x4E2D, [char]0x6587)) + " zero folder"
        } else { "zero folder" }
        $zeroRoot = Join-Path $packageRoot $zeroName
    } elseif ($Depth -eq 2) {
        $zeroRoot = Join-Path (Join-Path $packageRoot "level with spaces") "zero folder"
    }
    [IO.Directory]::CreateDirectory((Join-Path $zeroRoot "tools")) | Out-Null
    [IO.Directory]::CreateDirectory((Join-Path $zeroRoot "update")) | Out-Null
    Copy-Item -LiteralPath $installerSource -Destination $zeroRoot
    Copy-Item -LiteralPath $sevenZipSource -Destination (Join-Path $zeroRoot "tools\7za.exe")
    Copy-Item -LiteralPath $updateSource -Destination (Join-Path $zeroRoot "update\PRISM-H3-Apply-Frontend-0.4.13.ps1")

    foreach ($set in $Sets) {
        foreach ($number in @($set.Numbers)) {
            $namePart = "{0}.{1:D3}" -f [string]$set.Base, [int]$number
            $path = Join-Path $packageRoot $namePart
            $emptyNumbers = @($set.Empty)
            [byte[]]$bytes = [byte[]](1, 2, 3, 4)
            if ($number -in $emptyNumbers) { $bytes = New-Object byte[] 0 }
            [IO.File]::WriteAllBytes($path, $bytes)
        }
    }

    $installer = Join-Path $zeroRoot "PRISM-H3-ZeroVolume-Install.ps1"
    $arguments = @(
        "-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $installer,
        "-NoUi", "-ValidateArchiveOnly", "-ExpectedVolumes", [string]$ExpectedVolumes
    )
    $previousErrorAction = $ErrorActionPreference
    try {
        $ErrorActionPreference = "Continue"
        $output = @(& powershell.exe @arguments 2>&1 | ForEach-Object { [string]$_ })
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousErrorAction
    }
    $joined = $output -join [Environment]::NewLine
    if ($exitCode -ne $ExpectedExit) {
        throw "Case $Name returned $exitCode, expected $ExpectedExit. Output: $joined"
    }
    if (-not [string]::IsNullOrWhiteSpace($ExpectedToken) -and
        $joined.IndexOf($ExpectedToken, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
        throw "Case $Name did not include expected token '$ExpectedToken'. Output: $joined"
    }
    $actualCount = -1
    if ($ExpectedExit -eq 0) {
        $jsonLine = @($output | Where-Object { $_.StartsWith('{"status":"PASS"', [StringComparison]::Ordinal) })
        if ($jsonLine.Count -ne 1) { throw "Case $Name did not return one validation JSON result. Output: $joined" }
        $report = $jsonLine[0] | ConvertFrom-Json
        $actualCount = [int]$report.volume_count
        if ($actualCount -ne $ExpectedCount) {
            throw "Case $Name found $actualCount volumes, expected $ExpectedCount."
        }
    }
    return [pscustomobject][ordered]@{
        case = $Name
        status = "PASS"
        exit_code = $exitCode
        volume_count = $actualCount
        depth = $Depth
        unicode_zero_path = [bool]$UnicodeZero
    }
}

$preferredBase = "PRISM-H3_12GBPlus-Full-17GB-fixture.7z"
$results = New-Object System.Collections.Generic.List[object]
try {
    $results.Add((Invoke-ValidationCase -Name "one-preferred-four" -Sets @(
        @{ Base = $preferredBase; Numbers = @(1, 2, 3, 4); Empty = @() }
    ) -ExpectedVolumes 4 -ExpectedExit 0 -ExpectedCount 4))
    $results.Add((Invoke-ValidationCase -Name "one-fallback-three" -Sets @(
        @{ Base = "fallback.7z"; Numbers = @(1, 2, 3); Empty = @() }
    ) -ExpectedVolumes 0 -ExpectedExit 0 -ExpectedCount 3))
    $results.Add((Invoke-ValidationCase -Name "preferred-wins" -Sets @(
        @{ Base = $preferredBase; Numbers = @(1, 2, 3, 4); Empty = @() },
        @{ Base = "fallback.7z"; Numbers = @(1, 2); Empty = @() }
    ) -ExpectedVolumes 4 -ExpectedExit 0 -ExpectedCount 4))
    $results.Add((Invoke-ValidationCase -Name "missing-middle" -Sets @(
        @{ Base = $preferredBase; Numbers = @(1, 3); Empty = @() }
    ) -ExpectedVolumes 0 -ExpectedExit 2 -ExpectedToken ".002"))
    $results.Add((Invoke-ValidationCase -Name "empty-volume" -Sets @(
        @{ Base = "empty.7z"; Numbers = @(1, 2, 3); Empty = @(2) }
    ) -ExpectedVolumes 0 -ExpectedExit 2 -ExpectedToken "empty.7z.002"))
    $results.Add((Invoke-ValidationCase -Name "wrong-count" -Sets @(
        @{ Base = $preferredBase; Numbers = @(1, 2, 3); Empty = @() }
    ) -ExpectedVolumes 4 -ExpectedExit 2))
    $results.Add((Invoke-ValidationCase -Name "no-first-volume" -Sets @() -ExpectedVolumes 4 -ExpectedExit 2 -ExpectedToken ".7z.001"))
    $results.Add((Invoke-ValidationCase -Name "multiple-fallback" -Sets @(
        @{ Base = "fallback-a.7z"; Numbers = @(1, 2); Empty = @() },
        @{ Base = "fallback-b.7z"; Numbers = @(1, 2); Empty = @() }
    ) -ExpectedVolumes 0 -ExpectedExit 2 -ExpectedToken ".7z.001"))
    $results.Add((Invoke-ValidationCase -Name "two-parent-levels" -Sets @(
        @{ Base = $preferredBase; Numbers = @(1, 2, 3, 4); Empty = @() }
    ) -ExpectedVolumes 4 -ExpectedExit 0 -ExpectedCount 4 -Depth 2))
    $results.Add((Invoke-ValidationCase -Name "unicode-spaced-zero" -Sets @(
        @{ Base = $preferredBase; Numbers = @(1, 2, 3, 4); Empty = @() }
    ) -ExpectedVolumes 4 -ExpectedExit 0 -ExpectedCount 4 -Depth 1 -UnicodeZero))

    [pscustomobject][ordered]@{
        status = "PASS"
        case_count = $results.Count
        passed = @($results | Where-Object status -eq "PASS").Count
        cases = @($results | ForEach-Object { $_ })
    } | ConvertTo-Json -Depth 6
} finally {
    if (Test-Path -LiteralPath $testRoot -PathType Container) {
        [IO.Directory]::Delete($testRoot, $true)
    }
}
