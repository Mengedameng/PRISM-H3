[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)] [string]$DeliveryRoot,
    [string]$TestBaseRoot = ""
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$testParent = if ([string]::IsNullOrWhiteSpace($TestBaseRoot)) {
    Join-Path $workspace "staging-tests"
} else {
    [IO.Path]::GetFullPath($TestBaseRoot).TrimEnd("\")
}
$testRoot = Join-Path $testParent "zero-volume-8gb-pagefile-block"
if (-not $testRoot.StartsWith($testParent + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unsafe test root: $testRoot"
}
if (Test-Path -LiteralPath $testRoot -PathType Container) {
    [IO.Directory]::Delete($testRoot, $true)
}
$zeroRoot = Join-Path $testRoot "zero"
[IO.Directory]::CreateDirectory($zeroRoot) | Out-Null
Get-ChildItem -LiteralPath ([IO.Path]::GetFullPath($DeliveryRoot)) -Force | Copy-Item -Destination $zeroRoot -Recurse

$base = Join-Path $testRoot "PRISM-H3-fixture.7z"
foreach ($number in 1..3) {
    [IO.File]::WriteAllBytes(("{0}.{1:D3}" -f $base, $number), [byte[]](1, 2, 3, 4))
}
$installRoot = Join-Path $testRoot "must-not-be-created"
$facts = Join-Path $workspace "packaging\installer\fixtures\blocked-no-pagefile.json"
$installer = Join-Path $zeroRoot "PRISM-H3-ZeroVolume-Install.ps1"
$previousErrorAction = $ErrorActionPreference
try {
    $ErrorActionPreference = "Continue"
    $output = @(& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $installer `
        -NoUi -ArchivePart ($base + ".001") -InstallRoot $installRoot -HardwareFactsPath $facts 2>&1 | ForEach-Object { [string]$_ })
    $exitCode = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $previousErrorAction
}
$joined = $output -join [Environment]::NewLine
if ($exitCode -ne 2) { throw "Expected pagefile block exit 2, got $exitCode. Output: $joined" }
if ($joined -notmatch "32768MB" -or $joined -notmatch "65536MB") {
    throw "Pagefile instructions were not returned. Output: $joined"
}
if (Test-Path -LiteralPath $installRoot) {
    throw "Installer created the target before blocking the missing pagefile."
}

[pscustomobject][ordered]@{
    status = "PASS"
    exit_code = $exitCode
    blocked_before_extraction = $true
    install_root_created = $false
} | ConvertTo-Json
