[CmdletBinding()]
param(
    [string]$Launcher = ""
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if ([string]::IsNullOrWhiteSpace($Launcher)) {
    $launcherCandidates = @(Get-ChildItem -LiteralPath (Join-Path $workspace "packaging\zero-volume") -Filter "*12GB.cmd" -File)
    if ($launcherCandidates.Count -ne 1) { throw "Expected exactly one 12GB CMD launcher." }
    $Launcher = $launcherCandidates[0].FullName
}
$launcherFull = [IO.Path]::GetFullPath($Launcher)
$bytes = [IO.File]::ReadAllBytes($launcherFull)
if ($bytes.Length -eq 0) { throw "Launcher is empty." }
if (@($bytes | Where-Object { $_ -gt 127 }).Count -ne 0) {
    throw "Launcher must contain ASCII bytes only."
}
$text = [Text.Encoding]::ASCII.GetString($bytes)
if ($text -match "(?<!`r)`n") {
    throw "Launcher contains LF-only line endings; Windows CMD requires CRLF."
}
if (-not $text.Contains("PRISM-H3-ZeroVolume-Install.ps1")) {
    throw "Launcher does not invoke the zero-volume installer."
}

$tempBase = [IO.Path]::GetFullPath($env:TEMP).TrimEnd("\")
$fixtureRoot = Join-Path $tempBase ("prism-h3-launcher-test-" + [guid]::NewGuid().ToString("N"))
$unicodeSegment = -join @([char]0x6A21, [char]0x62DF, [char]0x4E2D, [char]0x6587, [char]0x76EE, [char]0x5F55)
$fixture = Join-Path $fixtureRoot $unicodeSegment
[IO.Directory]::CreateDirectory($fixture) | Out-Null
try {
    $fixtureLauncher = Join-Path $fixture "launcher.cmd"
    Copy-Item -LiteralPath $launcherFull -Destination $fixtureLauncher
    $stub = "exit [int]`$env:PRISM_H3_TEST_EXIT`r`n"
    [IO.File]::WriteAllText((Join-Path $fixture "PRISM-H3-ZeroVolume-Install.ps1"), $stub, [Text.Encoding]::ASCII)

    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = $env:ComSpec
    $start.Arguments = '/d /s /c ""{0}""' -f $fixtureLauncher
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.EnvironmentVariables["PRISM_H3_NO_PAUSE"] = "1"
    $start.EnvironmentVariables["PRISM_H3_TEST_EXIT"] = "0"
    $process = [Diagnostics.Process]::Start($start)
    $stdout = $process.StandardOutput.ReadToEnd()
    $stderr = $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) {
        throw "CMD launcher failed with exit code $($process.ExitCode). Output: $stdout $stderr"
    }
    if (($stdout + $stderr) -match "not recognized") {
        throw "CMD launcher produced a command parsing error: $stdout $stderr"
    }

    $start.EnvironmentVariables["PRISM_H3_TEST_EXIT"] = "123"
    $failureProcess = [Diagnostics.Process]::Start($start)
    $failureStdout = $failureProcess.StandardOutput.ReadToEnd()
    $failureStderr = $failureProcess.StandardError.ReadToEnd()
    $failureProcess.WaitForExit()
    if ($failureProcess.ExitCode -ne 123) {
        throw "CMD launcher did not preserve failure exit code 123. Actual: $($failureProcess.ExitCode)"
    }
    if (($failureStdout + $failureStderr) -notmatch "Exit code: 123") {
        throw "CMD launcher did not report the failure exit code."
    }

    [pscustomobject][ordered]@{
        status = "PASS"
        ascii_only = $true
        crlf_only = $true
        unicode_parent_path = $true
        cmd_exit_code = $process.ExitCode
        failure_exit_code = $failureProcess.ExitCode
    } | ConvertTo-Json
} finally {
    $resolvedFixture = [IO.Path]::GetFullPath($fixtureRoot)
    if ($resolvedFixture.StartsWith($tempBase + "\prism-h3-launcher-test-", [StringComparison]::OrdinalIgnoreCase) -and
        (Test-Path -LiteralPath $resolvedFixture -PathType Container)) {
        [IO.Directory]::Delete($resolvedFixture, $true)
    }
}
