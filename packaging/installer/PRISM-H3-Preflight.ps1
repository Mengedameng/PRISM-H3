[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("8gb_lite", "12gb_plus_full")]
    [string]$Bundle,

    [string]$InstallRoot = "E:\PRISM-H3",
    [string]$PackageRoot = "",
    [string]$RulesPath = "",
    [string]$FactsPath = "",
    [string]$ReportPath = "",
    [switch]$HardwareOnly,
    [switch]$InPlace,
    [switch]$JsonOnly
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
$script:Checks = @()

function Get-TemplateText {
    param(
        [Parameter(Mandatory = $true)] [object]$Rules,
        [Parameter(Mandatory = $true)] [string]$Key,
        [hashtable]$Values = @{}
    )

    $text = [string]$Rules.messages.$Key
    foreach ($name in $Values.Keys) {
        $text = $text.Replace("{" + $name + "}", [string]$Values[$name])
    }
    return $text
}

function Add-PreflightCheck {
    param(
        [Parameter(Mandatory = $true)] [string]$Id,
        [Parameter(Mandatory = $true)] [ValidateSet("system", "package")] [string]$Category,
        [Parameter(Mandatory = $true)] [ValidateSet("block", "warning", "info")] [string]$Severity,
        [Parameter(Mandatory = $true)] [ValidateSet("pass", "warn", "fail", "skipped")] [string]$State,
        [Parameter(Mandatory = $true)] [string]$Title,
        [Parameter(Mandatory = $true)] [string]$Message,
        [object]$Evidence = $null
    )

    $script:Checks += [pscustomobject][ordered]@{
        id       = $Id
        category = $Category
        severity = $Severity
        state    = $State
        title    = $Title
        message  = $Message
        evidence = $Evidence
    }
}

function ConvertTo-ComparableVersion {
    param([string]$Value)
    if ([string]::IsNullOrWhiteSpace($Value)) {
        return [version]"0.0"
    }
    $match = [regex]::Match($Value, "\d+(?:\.\d+){0,3}")
    if (-not $match.Success) {
        return [version]"0.0"
    }
    return [version]$match.Value
}

function Get-LiveFacts {
    param([Parameter(Mandatory = $true)] [string]$TargetPath)

    $isWindows = [Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT
    $os64 = [Environment]::Is64BitOperatingSystem
    $osCaption = [Environment]::OSVersion.VersionString
    $osVersion = [Environment]::OSVersion.Version.ToString()
    $cpuArchitecture = "unknown"
    $cpuName = ""
    $cpuLogicalProcessors = 0
    $ramGiB = 0.0
    $pagefileGiB = 0.0
    $automaticManagedPagefile = $false

    if ($isWindows) {
        $osInfo = Get-CimInstance -ClassName Win32_OperatingSystem
        $osCaption = [string]$osInfo.Caption
        $osVersion = [string]$osInfo.Version
        $ramGiB = [math]::Round(([double]$osInfo.TotalVisibleMemorySize / 1MB), 2)
        $computerSystem = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction SilentlyContinue
        if ($null -ne $computerSystem) {
            $automaticManagedPagefile = [bool]$computerSystem.AutomaticManagedPagefile
        }
        $pageUsage = @(Get-CimInstance -ClassName Win32_PageFileUsage -ErrorAction SilentlyContinue)
        if ($pageUsage.Count -gt 0) {
            $pagefileGiB = [math]::Round((($pageUsage | Measure-Object -Property AllocatedBaseSize -Sum).Sum / 1024), 2)
        }
        $processors = @(Get-CimInstance -ClassName Win32_Processor -ErrorAction SilentlyContinue)
        if ($processors.Count -gt 0) {
            $cpuName = [string]$processors[0].Name
            $cpuLogicalProcessors = [int](($processors | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum)
            if ([int]$processors[0].Architecture -eq 9) {
                $cpuArchitecture = "x64"
            } elseif ([int]$processors[0].Architecture -eq 12) {
                $cpuArchitecture = "arm64"
            } elseif ([int]$processors[0].Architecture -eq 0) {
                $cpuArchitecture = "x86"
            }
        }
    }

    $gpuVendor = ""
    $gpuName = ""
    $vramGiB = 0.0
    $driverVersion = ""
    $smi = Get-Command "nvidia-smi.exe" -ErrorAction SilentlyContinue
    if ($null -eq $smi) {
        $smi = Get-Command "nvidia-smi" -ErrorAction SilentlyContinue
    }

    if ($null -ne $smi) {
        $smiLines = @(& $smi.Source --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits 2>$null)
        foreach ($line in $smiLines) {
            $parts = @($line -split ",\s*")
            if ($parts.Count -ge 3) {
                $candidateVram = [math]::Round(([double]$parts[1] / 1024), 2)
                if ($candidateVram -gt $vramGiB) {
                    $gpuVendor = "NVIDIA"
                    $gpuName = [string]$parts[0]
                    $vramGiB = $candidateVram
                    $driverVersion = [string]$parts[2]
                }
            }
        }
    }

    if ([string]::IsNullOrWhiteSpace($gpuName) -and $isWindows) {
        $controllers = @(Get-CimInstance -ClassName Win32_VideoController -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "NVIDIA" })
        if ($controllers.Count -gt 0) {
            $gpuVendor = "NVIDIA"
            $gpuName = [string]$controllers[0].Name
        }
    }

    $fullTarget = [IO.Path]::GetFullPath($TargetPath)
    $driveRoot = [IO.Path]::GetPathRoot($fullTarget)
    $driveId = $driveRoot.TrimEnd("\")
    $disk = $null
    if ($isWindows -and $driveId -match "^[A-Za-z]:$") {
        $disk = Get-CimInstance -ClassName Win32_LogicalDisk -Filter ("DeviceID='" + $driveId.Replace("'", "''") + "'")
    }

    $freeGiB = 0.0
    $filesystem = "unknown"
    $driveType = "unknown"
    if ($null -ne $disk) {
        $freeGiB = [math]::Round(([double]$disk.FreeSpace / 1GB), 2)
        $filesystem = [string]$disk.FileSystem
        if ([int]$disk.DriveType -eq 3) {
            $driveType = "fixed"
        } elseif ([int]$disk.DriveType -eq 2) {
            $driveType = "removable"
        } elseif ([int]$disk.DriveType -eq 4) {
            $driveType = "network"
        } else {
            $driveType = "other"
        }
    }

    $windowsFolder = [Environment]::GetFolderPath([Environment+SpecialFolder]::Windows)
    $systemDrive = [IO.Path]::GetPathRoot($windowsFolder).TrimEnd("\")
    $targetExists = Test-Path -LiteralPath $fullTarget -PathType Container
    $targetNonempty = $false
    if ($targetExists) {
        $targetNonempty = $null -ne (Get-ChildItem -LiteralPath $fullTarget -Force -ErrorAction Stop | Select-Object -First 1)
    }

    $portInUse = $false
    try {
        $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        $portInUse = $null -ne ($listeners | Where-Object { $_.Port -eq 8188 } | Select-Object -First 1)
    } catch {
        $portInUse = $false
    }

    return [pscustomobject][ordered]@{
        is_windows          = $isWindows
        is_64bit            = $os64
        os_caption          = $osCaption
        os_version          = $osVersion
        cpu_architecture    = $cpuArchitecture
        cpu_name            = $cpuName
        cpu_logical_processors = $cpuLogicalProcessors
        gpu_vendor          = $gpuVendor
        gpu_name            = $gpuName
        vram_gib            = $vramGiB
        driver_version      = $driverVersion
        ram_gib             = $ramGiB
        pagefile_gib        = $pagefileGiB
        automatic_managed_pagefile = $automaticManagedPagefile
        install_root        = $fullTarget
        install_drive       = $driveId
        install_free_gib    = $freeGiB
        filesystem          = $filesystem
        drive_type          = $driveType
        system_drive        = $systemDrive
        target_exists       = $targetExists
        target_nonempty     = $targetNonempty
        port_8188_in_use    = $portInUse
        facts_source        = "live"
    }
}

function Test-PackageIntegrity {
    param([Parameter(Mandatory = $true)] [string]$Root)

    $rootFull = [IO.Path]::GetFullPath($Root).TrimEnd("\")
    $manifestPath = Join-Path $rootFull "package.integrity.json"
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
        return [pscustomobject]@{
            manifest_found = $false
            total = 0
            failed = 1
            failures = @("missing: package.integrity.json")
        }
    }

    try {
        $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    } catch {
        return [pscustomobject]@{
            manifest_found = $true
            total = 0
            failed = 1
            failures = @("invalid-json: package.integrity.json")
        }
    }

    $filesProperty = $manifest.PSObject.Properties["files"]
    if ($null -eq $filesProperty) {
        return [pscustomobject]@{
            manifest_found = $true
            total = 0
            failed = 1
            failures = @("invalid-manifest: files is missing")
        }
    }

    $entries = @($filesProperty.Value)
    $failures = New-Object System.Collections.Generic.List[string]
    $rootPrefix = $rootFull + "\"
    $seenPaths = @{}

    if ($entries.Count -eq 0) {
        $failures.Add("invalid-manifest: files is empty")
    }

    foreach ($entry in $entries) {
        $relativeProperty = $entry.PSObject.Properties["relative_path"]
        $sizeProperty = $entry.PSObject.Properties["size_bytes"]
        $hashProperty = $entry.PSObject.Properties["sha256"]
        if ($null -eq $relativeProperty -or $null -eq $sizeProperty -or $null -eq $hashProperty) {
            $failures.Add("invalid-entry: required field missing")
            continue
        }
        $relativePath = [string]$relativeProperty.Value
        if ([string]::IsNullOrWhiteSpace($relativePath) -or [IO.Path]::IsPathRooted($relativePath)) {
            $failures.Add("unsafe-path: " + $relativePath)
            continue
        }
        $pathKey = $relativePath.ToLowerInvariant()
        if ($seenPaths.ContainsKey($pathKey)) {
            $failures.Add("duplicate-path: " + $relativePath)
            continue
        }
        $seenPaths[$pathKey] = $true
        $candidate = [IO.Path]::GetFullPath((Join-Path $rootFull $relativePath))
        if (-not $candidate.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
            $failures.Add("unsafe-path: " + $relativePath)
            continue
        }
        if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
            $failures.Add("missing: " + $relativePath)
            continue
        }
        $file = Get-Item -LiteralPath $candidate
        $expectedSize = 0L
        if (-not [int64]::TryParse([string]$sizeProperty.Value, [ref]$expectedSize) -or $expectedSize -lt 0) {
            $failures.Add("invalid-size: " + $relativePath)
            continue
        }
        if ([int64]$file.Length -ne $expectedSize) {
            $failures.Add("size: " + $relativePath)
            continue
        }
        $expectedHash = ([string]$hashProperty.Value).ToUpperInvariant()
        if ($expectedHash -notmatch "^[0-9A-F]{64}$") {
            $failures.Add("invalid-sha256: " + $relativePath)
            continue
        }
        $actualHash = (Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash
        if ($actualHash -ne $expectedHash) {
            $failures.Add("sha256: " + $relativePath)
        }
    }

    return [pscustomobject]@{
        manifest_found = $true
        total = $entries.Count
        failed = $failures.Count
        failures = @($failures | Select-Object -First 20)
    }
}

try {
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
    if ([string]::IsNullOrWhiteSpace($RulesPath)) {
        $RulesPath = Join-Path $PSScriptRoot "preflight-rules.v1.json"
    }
    if ([string]::IsNullOrWhiteSpace($PackageRoot)) {
        $PackageRoot = (Get-Location).Path
    }

    $rules = Get-Content -LiteralPath $RulesPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $bundleRule = $rules.bundles.$Bundle
    if ($null -eq $bundleRule) {
        throw "Bundle rule was not found: $Bundle"
    }

    if ([string]::IsNullOrWhiteSpace($FactsPath)) {
        $facts = Get-LiveFacts -TargetPath $InstallRoot
    } else {
        $facts = Get-Content -LiteralPath $FactsPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $facts | Add-Member -NotePropertyName "facts_source" -NotePropertyValue "fixture" -Force
    }

    $osOk = [bool]$facts.is_windows -and [bool]$facts.is_64bit -and ([string]$facts.cpu_architecture -eq "x64") -and ((ConvertTo-ComparableVersion ([string]$facts.os_version)) -ge [version]"10.0")
    Add-PreflightCheck -Id "os.windows_x64" -Category "system" -Severity "block" -State $(if ($osOk) { "pass" } else { "fail" }) -Title $rules.titles.os -Message $(if ($osOk) { Get-TemplateText $rules "os_pass" @{ os = $facts.os_caption } } else { Get-TemplateText $rules "os_fail" }) -Evidence @{ is_windows = $facts.is_windows; is_64bit = $facts.is_64bit; caption = $facts.os_caption }

    $gpuOk = ([string]$facts.gpu_vendor -eq "NVIDIA") -and -not [string]::IsNullOrWhiteSpace([string]$facts.gpu_name)
    Add-PreflightCheck -Id "gpu.nvidia" -Category "system" -Severity "block" -State $(if ($gpuOk) { "pass" } else { "fail" }) -Title $rules.titles.gpu -Message $(if ($gpuOk) { Get-TemplateText $rules "gpu_pass" @{ gpu = $facts.gpu_name } } else { Get-TemplateText $rules "gpu_fail" }) -Evidence @{ vendor = $facts.gpu_vendor; name = $facts.gpu_name }

    $vramOk = [double]$facts.vram_gib -ge [double]$bundleRule.minimum_vram_gib
    Add-PreflightCheck -Id "gpu.vram" -Category "system" -Severity "block" -State $(if ($vramOk) { "pass" } else { "fail" }) -Title $rules.titles.vram -Message $(if ($vramOk) { Get-TemplateText $rules "vram_pass" @{ actual = $facts.vram_gib; required = $bundleRule.minimum_vram_gib } } else { Get-TemplateText $rules "vram_fail" @{ actual = $facts.vram_gib; required = $bundleRule.minimum_vram_gib } }) -Evidence @{ actual_gib = $facts.vram_gib; minimum_gib = $bundleRule.minimum_vram_gib }

    $driverActual = ConvertTo-ComparableVersion ([string]$facts.driver_version)
    $driverMinimum = ConvertTo-ComparableVersion ([string]$rules.global.minimum_cuda13_driver_windows)
    $driverOk = $driverActual -ge $driverMinimum
    Add-PreflightCheck -Id "gpu.driver_cuda13" -Category "system" -Severity "block" -State $(if ($driverOk) { "pass" } else { "fail" }) -Title $rules.titles.driver -Message $(if ($driverOk) { Get-TemplateText $rules "driver_pass" @{ actual = $facts.driver_version } } else { Get-TemplateText $rules "driver_fail" @{ actual = $(if ([string]::IsNullOrWhiteSpace([string]$facts.driver_version)) { "未检测到" } else { $facts.driver_version }) } }) -Evidence @{ actual = $facts.driver_version; minimum = $rules.global.minimum_cuda13_driver_windows; basis = "CUDA 13.x minor-version compatibility" }

    $ramOk = [double]$facts.ram_gib -ge [double]$bundleRule.minimum_ram_gib
    Add-PreflightCheck -Id "memory.ram" -Category "system" -Severity "block" -State $(if ($ramOk) { "pass" } else { "fail" }) -Title $rules.titles.ram -Message $(if ($ramOk) { Get-TemplateText $rules "ram_pass" @{ actual = $facts.ram_gib; required = $bundleRule.minimum_ram_gib } } else { Get-TemplateText $rules "ram_fail" @{ actual = $facts.ram_gib; required = $bundleRule.minimum_ram_gib } }) -Evidence @{ actual_gib = $facts.ram_gib; minimum_gib = $bundleRule.minimum_ram_gib }

    $automaticManagedPagefile = $false
    if ($null -ne $facts.PSObject.Properties["automatic_managed_pagefile"]) {
        $automaticManagedPagefile = [bool]$facts.automatic_managed_pagefile
    }
    $minimumPagefileGiB = if ($null -ne $bundleRule.PSObject.Properties["minimum_pagefile_gib"]) { [double]$bundleRule.minimum_pagefile_gib } else { [double]$bundleRule.recommended_pagefile_gib }
    $pagefileOk = $automaticManagedPagefile -or [double]$facts.pagefile_gib -ge $minimumPagefileGiB
    $pagefileMessage = if ($automaticManagedPagefile) {
        Get-TemplateText $rules "pagefile_pass_auto" @{ actual = $facts.pagefile_gib }
    } elseif ($pagefileOk) {
        Get-TemplateText $rules "pagefile_pass" @{ actual = $facts.pagefile_gib; required = $minimumPagefileGiB }
    } else {
        Get-TemplateText $rules "pagefile_fail" @{ actual = $facts.pagefile_gib; required = $minimumPagefileGiB }
    }
    Add-PreflightCheck -Id "memory.pagefile" -Category "system" -Severity "block" -State $(if ($pagefileOk) { "pass" } else { "fail" }) -Title $rules.titles.pagefile -Message $pagefileMessage -Evidence @{ actual_gib = $facts.pagefile_gib; minimum_gib = $minimumPagefileGiB; automatic_managed = $automaticManagedPagefile }

    $minimumFreeGiB = if ($InPlace) { [double]$bundleRule.minimum_inplace_free_gib } else { [double]$bundleRule.minimum_free_gib }
    $diskOk = [double]$facts.install_free_gib -ge $minimumFreeGiB
    Add-PreflightCheck -Id "disk.free_space" -Category "system" -Severity "block" -State $(if ($diskOk) { "pass" } else { "fail" }) -Title $rules.titles.disk -Message $(if ($diskOk) { Get-TemplateText $rules "disk_pass" @{ actual = $facts.install_free_gib; required = $minimumFreeGiB } } else { Get-TemplateText $rules "disk_fail" @{ actual = $facts.install_free_gib; required = $minimumFreeGiB } }) -Evidence @{ drive = $facts.install_drive; actual_gib = $facts.install_free_gib; minimum_gib = $minimumFreeGiB; deployment_mode = $(if ($InPlace) { "in_place" } else { "copy" }) }

    $filesystemOk = [string]$facts.filesystem -eq [string]$rules.global.preferred_filesystem
    Add-PreflightCheck -Id "disk.filesystem" -Category "system" -Severity "warning" -State $(if ($filesystemOk) { "pass" } else { "warn" }) -Title $rules.titles.filesystem -Message $(if ($filesystemOk) { Get-TemplateText $rules "filesystem_pass" @{ actual = $facts.filesystem } } else { Get-TemplateText $rules "filesystem_warn" @{ actual = $facts.filesystem } }) -Evidence @{ actual = $facts.filesystem; preferred = $rules.global.preferred_filesystem }

    $driveTypeOk = [string]$facts.drive_type -eq "fixed"
    Add-PreflightCheck -Id "disk.fixed_local" -Category "system" -Severity "block" -State $(if ($driveTypeOk) { "pass" } else { "fail" }) -Title $rules.titles.drive_type -Message $(if ($driveTypeOk) { Get-TemplateText $rules "drive_type_pass" } else { Get-TemplateText $rules "drive_type_fail" }) -Evidence @{ actual = $facts.drive_type }

    $onSystemDrive = [string]$facts.install_drive -eq [string]$facts.system_drive
    Add-PreflightCheck -Id "disk.system_drive" -Category "system" -Severity "warning" -State $(if ($onSystemDrive) { "warn" } else { "pass" }) -Title $rules.titles.system_drive -Message $(if ($onSystemDrive) { Get-TemplateText $rules "system_drive_warn" @{ actual = $facts.system_drive } } else { Get-TemplateText $rules "system_drive_pass" }) -Evidence @{ install_drive = $facts.install_drive; system_drive = $facts.system_drive }

    $normalizedRuntimePath = [IO.Path]::GetFullPath($InstallRoot)
    $runtimePathOk = $normalizedRuntimePath -notmatch '[^\x00-\x7F]'
    Add-PreflightCheck -Id "target.ascii_runtime_path" -Category "system" -Severity "block" -State $(if ($runtimePathOk) { "pass" } else { "fail" }) -Title "Runtime path" -Message $(if ($runtimePathOk) { "The runtime path contains only ASCII characters." } else { "The complete runtime path cannot contain Chinese or other non-ASCII characters. Move the full package to E:\PRISM-H3-12GB before installing." }) -Evidence @{ path = $normalizedRuntimePath }

    if ($HardwareOnly) {
        Add-PreflightCheck -Id "target.hardware_probe" -Category "system" -Severity "info" -State "pass" -Title $rules.titles.target -Message "安装路径格式与所在磁盘已检查；正式文件状态将在解压后确认。" -Evidence @{ path = $facts.install_root; deployment_mode = "hardware_probe" }
    } elseif ($InPlace) {
        $expectedRuntimeRoot = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetFullPath($PackageRoot)) "payload")).TrimEnd("\")
        $actualRuntimeRoot = [IO.Path]::GetFullPath([string]$facts.install_root).TrimEnd("\")
        $targetOk = [bool]$facts.target_exists -and $actualRuntimeRoot.Equals($expectedRuntimeRoot, [System.StringComparison]::OrdinalIgnoreCase)
        Add-PreflightCheck -Id "target.in_place_runtime" -Category "system" -Severity "block" -State $(if ($targetOk) { "pass" } else { "fail" }) -Title $rules.titles.target -Message $(if ($targetOk) { Get-TemplateText $rules "target_inplace_pass" } else { Get-TemplateText $rules "target_inplace_fail" }) -Evidence @{ path = $facts.install_root; expected = $expectedRuntimeRoot; exists = $facts.target_exists; deployment_mode = "in_place" }
    } else {
        $targetOk = -not [bool]$facts.target_nonempty
        Add-PreflightCheck -Id "target.empty_or_new" -Category "system" -Severity "block" -State $(if ($targetOk) { "pass" } else { "fail" }) -Title $rules.titles.target -Message $(if ($targetOk) { Get-TemplateText $rules "target_pass" } else { Get-TemplateText $rules "target_fail" }) -Evidence @{ path = $facts.install_root; exists = $facts.target_exists; nonempty = $facts.target_nonempty; deployment_mode = "copy" }
    }

    $portFree = -not [bool]$facts.port_8188_in_use
    Add-PreflightCheck -Id "runtime.port_8188" -Category "system" -Severity "warning" -State $(if ($portFree) { "pass" } else { "warn" }) -Title $rules.titles.port -Message $(if ($portFree) { Get-TemplateText $rules "port_pass" @{ port = $rules.global.backend_port } } else { Get-TemplateText $rules "port_warn" @{ port = $rules.global.backend_port } }) -Evidence @{ port = $rules.global.backend_port; in_use = $facts.port_8188_in_use }

    if ($HardwareOnly) {
        Add-PreflightCheck -Id "package.integrity" -Category "package" -Severity "warning" -State "skipped" -Title $rules.titles.package -Message (Get-TemplateText $rules "package_skipped") -Evidence @{ package_root = [IO.Path]::GetFullPath($PackageRoot) }
    } else {
        $packageResult = Test-PackageIntegrity -Root $PackageRoot
        if (-not $packageResult.manifest_found) {
            Add-PreflightCheck -Id "package.integrity" -Category "package" -Severity "block" -State "fail" -Title $rules.titles.package -Message (Get-TemplateText $rules "package_manifest_missing") -Evidence $packageResult
        } elseif ([int]$packageResult.failed -eq 0) {
            Add-PreflightCheck -Id "package.integrity" -Category "package" -Severity "block" -State "pass" -Title $rules.titles.package -Message (Get-TemplateText $rules "package_pass" @{ count = $packageResult.total }) -Evidence $packageResult
        } else {
            Add-PreflightCheck -Id "package.integrity" -Category "package" -Severity "block" -State "fail" -Title $rules.titles.package -Message (Get-TemplateText $rules "package_fail" @{ failed = $packageResult.failed }) -Evidence $packageResult
        }
    }

    $runtimeProfile = [string]$bundleRule.runtime_profile
    if ($Bundle -eq "12gb_plus_full") {
        if ([double]$facts.vram_gib -ge 22 -and [double]$facts.ram_gib -ge 62) {
            $runtimeProfile = "24gb_quality"
        } elseif ([double]$facts.vram_gib -ge 14.5) {
            $runtimeProfile = "16gb_balanced"
        } elseif ([double]$facts.ram_gib -lt 48) {
            $runtimeProfile = "12gb_stable"
        } else {
            $runtimeProfile = "12gb_standard"
        }
    }

    $blockedChecks = @($script:Checks | Where-Object { $_.severity -eq "block" -and $_.state -eq "fail" })
    $warningChecks = @($script:Checks | Where-Object { $_.state -eq "warn" -or $_.state -eq "skipped" })
    $status = if ($blockedChecks.Count -gt 0) { "blocked" } elseif ($warningChecks.Count -gt 0) { "warning" } else { "pass" }
    $packageBlocked = $null -ne ($blockedChecks | Where-Object { $_.category -eq "package" } | Select-Object -First 1)
    $exitCode = if ($packageBlocked) { 3 } elseif ($blockedChecks.Count -gt 0) { 2 } else { 0 }

    $report = [pscustomobject][ordered]@{
        schema_version              = [int]$rules.report_version
        product                     = [string]$rules.product
        generated_at                = [DateTimeOffset]::Now.ToString("o")
        status                      = $status
        exit_code                   = $exitCode
        selected_bundle             = $Bundle
        selected_bundle_id          = [string]$bundleRule.bundle_id
        recommended_runtime_profile = $runtimeProfile
        hardware_only               = [bool]$HardwareOnly
        deployment_mode             = $(if ($InPlace) { "in_place" } else { "copy" })
        facts                       = $facts
        summary                     = [pscustomobject]@{
            checks = $script:Checks.Count
            blocked = $blockedChecks.Count
            warnings = $warningChecks.Count
        }
        checks                      = $script:Checks
    }

    $json = $report | ConvertTo-Json -Depth 12
    if (-not [string]::IsNullOrWhiteSpace($ReportPath)) {
        $reportFull = [IO.Path]::GetFullPath($ReportPath)
        $reportDirectory = [IO.Path]::GetDirectoryName($reportFull)
        if (-not [string]::IsNullOrWhiteSpace($reportDirectory) -and -not (Test-Path -LiteralPath $reportDirectory)) {
            [IO.Directory]::CreateDirectory($reportDirectory) | Out-Null
        }
        [IO.File]::WriteAllText($reportFull, $json, (New-Object System.Text.UTF8Encoding($false)))
    }
    Write-Output $json
    exit $exitCode
} catch {
    $errorReport = [pscustomobject][ordered]@{
        schema_version = 1
        product = "PRISM H3 Console"
        generated_at = [DateTimeOffset]::Now.ToString("o")
        status = "error"
        exit_code = 4
        selected_bundle = $Bundle
        error = $_.Exception.Message
    } | ConvertTo-Json -Depth 5
    Write-Output $errorReport
    exit 4
}
