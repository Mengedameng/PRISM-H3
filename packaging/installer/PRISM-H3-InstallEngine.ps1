[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$PackageRoot,

    [Parameter(Mandatory = $true)]
    [string]$InstallRoot,

    [ValidateSet("Plan", "Apply")]
    [string]$Mode = "Plan",

    [ValidateSet("Full", "Fast")]
    [string]$IntegrityMode = "Full",

    [ValidateSet("Copy", "InPlace")]
    [string]$DeploymentMode = "Copy",

    [ValidateSet("User", "None")]
    [string]$ShortcutMode = "User",

    [string]$ShortcutRoot = "",

    [string]$ProgressPath = "",

    [string]$ReportPath = "",

    [int]$TestFailAfterOperation = 0
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$script:ExitCode = 0
$script:TargetCreated = $false
$script:NormalizedPackageRoot = ""
$script:NormalizedInstallRoot = ""
$script:NormalizedReportPath = ""
$script:NormalizedProgressPath = ""
$script:NoReparseCache = @{}
$script:Report = [ordered]@{
    schema_version = 1
    engine = "PRISM-H3 controlled install engine"
    mode = $Mode.ToLowerInvariant()
    integrity_mode = $IntegrityMode.ToLowerInvariant()
    deployment_mode = $DeploymentMode.ToLowerInvariant()
    status = "initializing"
    exit_code = 0
    package_root = ""
    install_root = ""
    bundle_key = ""
    runtime_root = ""
    integrity = "not_run"
    rollback = "not_needed"
    shortcuts = @()
    operations = @()
    summary = [ordered]@{
        manifest_files = 0
        install_operations = 0
        copied_files = 0
        expanded_files = 0
    }
    error = $null
}

function Write-ProgressSnapshot {
    param(
        [Parameter(Mandatory = $true)] [ValidateRange(0, 100)] [int]$Percent,
        [Parameter(Mandatory = $true)] [string]$Phase,
        [Parameter(Mandatory = $true)] [string]$Message,
        [int64]$Completed = 0,
        [int64]$Total = 0
    )
    if ([string]::IsNullOrWhiteSpace($script:NormalizedProgressPath)) {
        return
    }
    $progress = [ordered]@{
        schema_version = 1
        percent = $Percent
        phase = $Phase
        message = $Message
        completed = $Completed
        total = $Total
    }
    $json = $progress | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($script:NormalizedProgressPath, $json, (New-Object Text.UTF8Encoding($false)))
}

function New-ControlledException {
    param(
        [Parameter(Mandatory = $true)] [int]$Code,
        [Parameter(Mandatory = $true)] [string]$Id,
        [Parameter(Mandatory = $true)] [string]$Message
    )
    $exception = New-Object System.InvalidOperationException($Message)
    $exception.Data["PrismExitCode"] = $Code
    $exception.Data["PrismErrorId"] = $Id
    return $exception
}

function Throw-Controlled {
    param(
        [Parameter(Mandatory = $true)] [int]$Code,
        [Parameter(Mandatory = $true)] [string]$Id,
        [Parameter(Mandatory = $true)] [string]$Message
    )
    throw (New-ControlledException -Code $Code -Id $Id -Message $Message)
}

function Get-PropertyValue {
    param(
        [Parameter(Mandatory = $true)] [object]$Object,
        [Parameter(Mandatory = $true)] [string]$Name,
        $DefaultValue = $null
    )
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) {
        return $DefaultValue
    }
    return $property.Value
}

function Test-PathInsideRoot {
    param(
        [Parameter(Mandatory = $true)] [string]$Candidate,
        [Parameter(Mandatory = $true)] [string]$Root
    )
    $rootWithSeparator = $Root.TrimEnd("\") + "\"
    return $Candidate.StartsWith($rootWithSeparator, [System.StringComparison]::OrdinalIgnoreCase)
}

function Assert-SafeRelativePath {
    param(
        [Parameter(Mandatory = $true)] [string]$RelativePath,
        [Parameter(Mandatory = $true)] [string]$Context,
        [switch]$AllowDot
    )
    if ([string]::IsNullOrWhiteSpace($RelativePath)) {
        Throw-Controlled 21 "UNSAFE_PATH" "$Context path is empty."
    }
    if ($AllowDot -and $RelativePath -eq ".") {
        return "."
    }
    if ([IO.Path]::IsPathRooted($RelativePath) -or $RelativePath.StartsWith("\\") -or $RelativePath.Contains(":")) {
        Throw-Controlled 21 "UNSAFE_PATH" "$Context path must be relative: $RelativePath"
    }
    if ($RelativePath.Contains([char]0)) {
        Throw-Controlled 21 "UNSAFE_PATH" "$Context path contains a null character."
    }
    $normalized = $RelativePath.Replace("/", "\")
    $segments = @($normalized.Split("\"))
    if ($segments.Count -eq 0) {
        Throw-Controlled 21 "UNSAFE_PATH" "$Context path is invalid: $RelativePath"
    }
    foreach ($segment in $segments) {
        if ([string]::IsNullOrWhiteSpace($segment) -or $segment -eq "." -or $segment -eq "..") {
            Throw-Controlled 21 "UNSAFE_PATH" "$Context path contains an unsafe segment: $RelativePath"
        }
        if ($segment.EndsWith(" ") -or $segment.EndsWith(".")) {
            Throw-Controlled 21 "UNSAFE_PATH" "$Context path contains a trailing space or dot: $RelativePath"
        }
        $baseName = $segment.Split(".")[0]
        if ($baseName -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$') {
            Throw-Controlled 21 "UNSAFE_PATH" "$Context path uses a reserved Windows name: $RelativePath"
        }
    }
    return $normalized
}

function Resolve-SafeChildPath {
    param(
        [Parameter(Mandatory = $true)] [string]$Root,
        [Parameter(Mandatory = $true)] [string]$RelativePath,
        [Parameter(Mandatory = $true)] [string]$Context,
        [switch]$AllowDot
    )
    $safeRelative = Assert-SafeRelativePath -RelativePath $RelativePath -Context $Context -AllowDot:$AllowDot
    if ($safeRelative -eq ".") {
        return $Root
    }
    $fullPath = [IO.Path]::GetFullPath((Join-Path $Root $safeRelative))
    if (-not (Test-PathInsideRoot -Candidate $fullPath -Root $Root)) {
        Throw-Controlled 21 "PATH_ESCAPE" "$Context path escapes its root: $RelativePath"
    }
    return $fullPath
}

function Assert-NoReparsePoints {
    param(
        [Parameter(Mandatory = $true)] [string]$Root,
        [Parameter(Mandatory = $true)] [string]$Path,
        [Parameter(Mandatory = $true)] [string]$Context,
        [switch]$AllowMissingLeaf
    )
    $current = $Root
    $relative = $Path.Substring($Root.Length).TrimStart("\")
    $segments = if ([string]::IsNullOrEmpty($relative)) { @() } else { @($relative.Split("\")) }
    foreach ($segment in @(".") + $segments) {
        if ($segment -ne ".") {
            $current = [IO.Path]::Combine($current, $segment)
        }
        if ($script:NoReparseCache.ContainsKey($current)) {
            continue
        }
        try {
            $attributes = [IO.File]::GetAttributes($current)
        } catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException] {
            if ($AllowMissingLeaf) { return }
            Throw-Controlled 20 "PACKAGE_FILE_MISSING" "$Context path does not exist: $current"
        }
        if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            Throw-Controlled 21 "REPARSE_POINT" "$Context path contains a reparse point: $current"
        }
        $script:NoReparseCache[$current] = $true
    }
}

function Get-InstallDestination {
    param(
        [Parameter(Mandatory = $true)] [object]$Entry,
        [Parameter(Mandatory = $true)] [string]$SourceRelative,
        [Parameter(Mandatory = $true)] [string]$InstallMode
    )
    $configured = [string](Get-PropertyValue -Object $Entry -Name "install_path" -DefaultValue "")
    if (-not [string]::IsNullOrWhiteSpace($configured)) {
        return Assert-SafeRelativePath -RelativePath $configured -Context "install" -AllowDot
    }
    $payloadPrefix = "payload\"
    if (-not $SourceRelative.StartsWith($payloadPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        Throw-Controlled 21 "SOURCE_NOT_PAYLOAD" "Manifest source must be below payload: $SourceRelative"
    }
    $payloadRelative = $SourceRelative.Substring($payloadPrefix.Length)
    if ($InstallMode -eq "copy") {
        return Assert-SafeRelativePath -RelativePath $payloadRelative -Context "install"
    }
    return "."
}

function Assert-ManifestEntry {
    param(
        [Parameter(Mandatory = $true)] [object]$Entry,
        [Parameter(Mandatory = $true)] [hashtable]$SeenSources
    )
    $relativePath = [string](Get-PropertyValue -Object $Entry -Name "relative_path" -DefaultValue "")
    $relativePath = Assert-SafeRelativePath -RelativePath $relativePath -Context "manifest source"
    if (-not $relativePath.StartsWith("payload\", [System.StringComparison]::OrdinalIgnoreCase)) {
        Throw-Controlled 21 "SOURCE_NOT_PAYLOAD" "Manifest source must be below payload: $relativePath"
    }
    if ($SeenSources.ContainsKey($relativePath)) {
        Throw-Controlled 20 "DUPLICATE_SOURCE" "Manifest contains a duplicate source: $relativePath"
    }
    $SeenSources[$relativePath] = $true

    $sizeValue = Get-PropertyValue -Object $Entry -Name "size_bytes" -DefaultValue $null
    $size = 0L
    if ($null -eq $sizeValue -or -not [long]::TryParse([string]$sizeValue, [ref]$size) -or $size -lt 0) {
        Throw-Controlled 20 "INVALID_SIZE" "Manifest size_bytes is invalid for $relativePath"
    }
    $sha256 = [string](Get-PropertyValue -Object $Entry -Name "sha256" -DefaultValue "")
    if ($sha256 -notmatch '^[A-Fa-f0-9]{64}$') {
        Throw-Controlled 20 "INVALID_SHA256" "Manifest sha256 is invalid for $relativePath"
    }
    $mode = ([string](Get-PropertyValue -Object $Entry -Name "install_mode" -DefaultValue "copy")).ToLowerInvariant()
    if ($mode -notin @("copy", "expand_zip")) {
        Throw-Controlled 20 "UNSUPPORTED_INSTALL_MODE" "Unsupported install_mode '$mode' for $relativePath"
    }
    return [pscustomobject]@{
        RelativePath = $relativePath
        SizeBytes = $size
        Sha256 = $sha256.ToUpperInvariant()
        InstallMode = $mode
        InstallPath = Get-InstallDestination -Entry $Entry -SourceRelative $relativePath -InstallMode $mode
    }
}

function Assert-ZipEntrySafe {
    param(
        [Parameter(Mandatory = $true)] [object]$ZipEntry,
        [Parameter(Mandatory = $true)] [string]$DestinationRelative
    )
    $entryName = [string]$ZipEntry.FullName
    if ([string]::IsNullOrEmpty($entryName)) {
        Throw-Controlled 21 "UNSAFE_ARCHIVE_ENTRY" "ZIP contains an empty entry name."
    }
    $isDirectory = $entryName.EndsWith("/") -or $entryName.EndsWith("\")
    $trimmed = $entryName.TrimEnd("/", "\")
    if ([string]::IsNullOrEmpty($trimmed)) {
        Throw-Controlled 21 "UNSAFE_ARCHIVE_ENTRY" "ZIP contains an invalid root entry."
    }
    $safeEntry = Assert-SafeRelativePath -RelativePath $trimmed -Context "ZIP entry"
    $unixType = (([int64]$ZipEntry.ExternalAttributes -shr 16) -band 61440)
    if ($unixType -eq 40960) {
        Throw-Controlled 21 "ARCHIVE_LINK" "ZIP symbolic links are not allowed: $entryName"
    }
    $combined = if ($DestinationRelative -eq ".") { $safeEntry } else { $DestinationRelative.TrimEnd("\") + "\" + $safeEntry }
    return [pscustomobject]@{
        RelativePath = $combined
        IsDirectory = $isDirectory
        Entry = $ZipEntry
    }
}

function Get-ZipInventory {
    param(
        [Parameter(Mandatory = $true)] [string]$ArchivePath,
        [Parameter(Mandatory = $true)] [string]$DestinationRelative
    )
    Add-Type -AssemblyName System.IO.Compression | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem | Out-Null
    $archive = [IO.Compression.ZipFile]::OpenRead($ArchivePath)
    try {
        $items = New-Object System.Collections.ArrayList
        foreach ($entry in $archive.Entries) {
            [void]$items.Add((Assert-ZipEntrySafe -ZipEntry $entry -DestinationRelative $DestinationRelative))
        }
        return ,$items.ToArray()
    } finally {
        $archive.Dispose()
    }
}

function Add-DestinationClaim {
    param(
        [Parameter(Mandatory = $true)] [hashtable]$Claims,
        [Parameter(Mandatory = $true)] [hashtable]$DescendantParents,
        [Parameter(Mandatory = $true)] [string]$RelativePath,
        [Parameter(Mandatory = $true)] [bool]$IsDirectory,
        [Parameter(Mandatory = $true)] [string]$Source
    )
    $safePath = Assert-SafeRelativePath -RelativePath $RelativePath -Context "destination"
    if ($Claims.ContainsKey($safePath)) {
        $existing = $Claims[$safePath]
        if (-not ($IsDirectory -and $existing.IsDirectory)) {
            Throw-Controlled 21 "DESTINATION_COLLISION" "Multiple sources claim destination $safePath"
        }
        return
    }
    $segments = $safePath.Split("\")
    $parents = New-Object System.Collections.ArrayList
    if ($segments.Count -gt 1) {
        $parent = ""
        for ($index = 0; $index -lt ($segments.Count - 1); $index++) {
            $parent = if ($parent.Length -eq 0) { $segments[$index] } else { $parent + "\" + $segments[$index] }
            [void]$parents.Add($parent)
            if ($Claims.ContainsKey($parent) -and -not $Claims[$parent].IsDirectory) {
                Throw-Controlled 21 "DESTINATION_COLLISION" "A file blocks destination parent $parent"
            }
        }
    }
    if (-not $IsDirectory -and $DescendantParents.ContainsKey($safePath)) {
        Throw-Controlled 21 "DESTINATION_COLLISION" "Destination file conflicts with an existing child path below $safePath"
    }
    $Claims[$safePath] = [pscustomobject]@{ IsDirectory = $IsDirectory; Source = $Source }
    foreach ($parentPath in @($parents.ToArray())) {
        $DescendantParents[$parentPath] = $true
    }
}

function Read-InstallPlan {
    param([Parameter(Mandatory = $true)] [string]$ManifestPath)
    try {
        $manifest = Get-Content -LiteralPath $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    } catch {
        Throw-Controlled 20 "MANIFEST_INVALID" "package.integrity.json is not valid JSON: $($_.Exception.Message)"
    }
    if ([int](Get-PropertyValue -Object $manifest -Name "schema_version" -DefaultValue 0) -ne 1) {
        Throw-Controlled 20 "SCHEMA_UNSUPPORTED" "Only package.integrity.json schema_version 1 is supported."
    }
    $bundleKey = [string](Get-PropertyValue -Object $manifest -Name "bundle_key" -DefaultValue "")
    $bundleId = [string](Get-PropertyValue -Object $manifest -Name "bundle_id" -DefaultValue "")
    $expectedBundleId = switch ($bundleKey) {
        "8gb_lite" { "H3-8GB-LITE" }
        "12gb_plus_full" { "H3-12GBPLUS-FULL" }
        default { "" }
    }
    if ([string]::IsNullOrEmpty($expectedBundleId) -or $bundleId -ne $expectedBundleId) {
        Throw-Controlled 20 "BUNDLE_IDENTITY_INVALID" "Manifest bundle_key and bundle_id do not identify a supported PRISM H3 package."
    }
    $filesProperty = $manifest.PSObject.Properties["files"]
    if ($null -eq $filesProperty -or $null -eq $filesProperty.Value) {
        Throw-Controlled 20 "FILES_MISSING" "Manifest files list is missing."
    }
    $entries = @($filesProperty.Value)
    if ($entries.Count -eq 0) {
        Throw-Controlled 20 "FILES_EMPTY" "Manifest files list is empty."
    }

    $payloadTotal = @($entries | Where-Object {
        ([string](Get-PropertyValue -Object $_ -Name "relative_path" -DefaultValue "")).StartsWith("payload\", [System.StringComparison]::OrdinalIgnoreCase)
    }).Count
    if ($payloadTotal -eq 0) {
        Throw-Controlled 20 "PAYLOAD_EMPTY" "Manifest contains no installable payload files."
    }
    Write-ProgressSnapshot -Percent 8 -Phase "scan" -Message "正在读取安装文件清单…" -Completed 0 -Total $payloadTotal

    $seenSources = @{}
    $claims = @{}
    $descendantParents = @{}
    $operations = New-Object System.Collections.ArrayList
    $payloadProcessed = 0
    foreach ($entry in $entries) {
        $candidateRelative = [string](Get-PropertyValue -Object $entry -Name "relative_path" -DefaultValue "")
        if (-not $candidateRelative.StartsWith("payload\", [System.StringComparison]::OrdinalIgnoreCase)) {
            continue
        }
        $validated = Assert-ManifestEntry -Entry $entry -SeenSources $seenSources
        $sourceFull = Resolve-SafeChildPath -Root $script:NormalizedPackageRoot -RelativePath $validated.RelativePath -Context "package source"
        Assert-NoReparsePoints -Root $script:NormalizedPackageRoot -Path $sourceFull -Context "package source"
        if (-not (Test-Path -LiteralPath $sourceFull -PathType Leaf)) {
            Throw-Controlled 20 "PACKAGE_FILE_MISSING" "Manifest file does not exist: $($validated.RelativePath)"
        }
        $actualLength = (Get-Item -LiteralPath $sourceFull -Force).Length
        if ($actualLength -ne $validated.SizeBytes) {
            Throw-Controlled 23 "SIZE_MISMATCH" "File size mismatch: $($validated.RelativePath)"
        }

        $inventory = @()
        if ($validated.InstallMode -eq "copy") {
            Add-DestinationClaim -Claims $claims -DescendantParents $descendantParents -RelativePath $validated.InstallPath -IsDirectory $false -Source $validated.RelativePath
        } elseif ($validated.InstallMode -eq "expand_zip") {
            try {
                $inventory = @(Get-ZipInventory -ArchivePath $sourceFull -DestinationRelative $validated.InstallPath)
            } catch {
                if ($_.Exception.Data.Contains("PrismExitCode")) { throw }
                Throw-Controlled 20 "ARCHIVE_INVALID" "Cannot read ZIP $($validated.RelativePath): $($_.Exception.Message)"
            }
            if ($inventory.Count -eq 0) {
                Throw-Controlled 20 "ARCHIVE_EMPTY" "ZIP has no entries: $($validated.RelativePath)"
            }
            foreach ($item in $inventory) {
                Add-DestinationClaim -Claims $claims -DescendantParents $descendantParents -RelativePath $item.RelativePath -IsDirectory ([bool]$item.IsDirectory) -Source $validated.RelativePath
            }
        }

        [void]$operations.Add([pscustomobject]@{
            SourceRelative = $validated.RelativePath
            SourceFull = $sourceFull
            SizeBytes = $validated.SizeBytes
            Sha256 = $validated.Sha256
            InstallMode = $validated.InstallMode
            InstallPath = $validated.InstallPath
            Inventory = $inventory
        })
        $payloadProcessed++
        if (($payloadProcessed % 200) -eq 0 -or $payloadProcessed -eq $payloadTotal) {
            $percent = 8 + [int][math]::Floor((([double]$payloadProcessed / [double]$payloadTotal) * 67.0))
            Write-ProgressSnapshot -Percent $percent -Phase "scan" -Message "正在检查安装文件：$payloadProcessed / $payloadTotal" -Completed $payloadProcessed -Total $payloadTotal
        }
    }
    if ($operations.Count -eq 0) {
        Throw-Controlled 20 "PAYLOAD_EMPTY" "Manifest contains no installable payload files."
    }
    return [pscustomobject]@{
        Manifest = $manifest
        Operations = @($operations.ToArray())
        Claims = $claims
    }
}

function Assert-TargetSafe {
    if (Test-Path -LiteralPath $script:NormalizedInstallRoot) {
        if (-not (Test-Path -LiteralPath $script:NormalizedInstallRoot -PathType Container)) {
            Throw-Controlled 22 "TARGET_NOT_DIRECTORY" "InstallRoot exists and is not a directory."
        }
        $children = @(Get-ChildItem -LiteralPath $script:NormalizedInstallRoot -Force)
        if ($children.Count -gt 0) {
            Throw-Controlled 22 "TARGET_NOT_EMPTY" "InstallRoot already exists and is not empty."
        }
        Throw-Controlled 22 "TARGET_ALREADY_EXISTS" "Apply requires an absent InstallRoot so rollback cannot touch a pre-existing directory."
    }
    $parent = [IO.Path]::GetDirectoryName($script:NormalizedInstallRoot)
    if ([string]::IsNullOrWhiteSpace($parent) -or -not (Test-Path -LiteralPath $parent -PathType Container)) {
        Throw-Controlled 22 "TARGET_PARENT_MISSING" "InstallRoot parent directory must already exist."
    }
    Assert-NoReparsePoints -Root ([IO.Path]::GetPathRoot($parent)) -Path $parent -Context "target parent" -AllowMissingLeaf
    if (Test-PathInsideRoot -Candidate $script:NormalizedInstallRoot -Root $script:NormalizedPackageRoot) {
        Throw-Controlled 22 "TARGET_IN_PACKAGE" "InstallRoot cannot be inside PackageRoot."
    }
    if (Test-PathInsideRoot -Candidate $script:NormalizedPackageRoot -Root $script:NormalizedInstallRoot) {
        Throw-Controlled 22 "PACKAGE_IN_TARGET" "PackageRoot cannot be inside InstallRoot."
    }
}

function Assert-InPlaceTarget {
    $expectedRuntimeRoot = [IO.Path]::GetFullPath((Join-Path $script:NormalizedPackageRoot "payload")).TrimEnd("\")
    if (-not $script:NormalizedInstallRoot.Equals($expectedRuntimeRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        Throw-Controlled 22 "INPLACE_TARGET_INVALID" "In-place mode requires InstallRoot to be the package payload directory: $expectedRuntimeRoot"
    }
    if (-not (Test-Path -LiteralPath $script:NormalizedInstallRoot -PathType Container)) {
        Throw-Controlled 22 "INPLACE_RUNTIME_MISSING" "The package payload directory does not exist. Extract the complete package before installing."
    }
    Assert-NoReparsePoints -Root $script:NormalizedPackageRoot -Path $script:NormalizedInstallRoot -Context "in-place runtime"

    $profilePath = Join-Path $script:NormalizedInstallRoot "package.profile.json"
    if (-not (Test-Path -LiteralPath $profilePath -PathType Leaf)) {
        Throw-Controlled 20 "RUNTIME_PROFILE_MISSING" "The in-place runtime is missing package.profile.json."
    }
    try {
        $profile = Get-Content -LiteralPath $profilePath -Raw -Encoding UTF8 | ConvertFrom-Json
    } catch {
        Throw-Controlled 20 "RUNTIME_PROFILE_INVALID" "package.profile.json is not valid JSON: $($_.Exception.Message)"
    }
    $frontendRelative = [string](Get-PropertyValue -Object $profile -Name "frontend_executable" -DefaultValue "")
    $backendRelative = [string](Get-PropertyValue -Object $profile -Name "backend_launcher" -DefaultValue "")
    $frontendPath = Resolve-SafeChildPath -Root $script:NormalizedInstallRoot -RelativePath $frontendRelative -Context "frontend executable"
    $backendPath = Resolve-SafeChildPath -Root $script:NormalizedInstallRoot -RelativePath $backendRelative -Context "backend launcher"
    if (-not (Test-Path -LiteralPath $frontendPath -PathType Leaf)) {
        Throw-Controlled 20 "FRONTEND_MISSING" "The PRISM H3 console executable is missing: $frontendRelative"
    }
    if (-not (Test-Path -LiteralPath $backendPath -PathType Leaf)) {
        Throw-Controlled 20 "BACKEND_LAUNCHER_MISSING" "The paired backend launcher is missing: $backendRelative"
    }
    return [pscustomobject]@{
        Profile = $profile
        FrontendPath = $frontendPath
        BackendPath = $backendPath
    }
}

function Install-UserShortcuts {
    param([Parameter(Mandatory = $true)] [string]$FrontendPath)
    if ($ShortcutMode -eq "None") {
        return @()
    }
    $shortcutTargets = New-Object System.Collections.ArrayList
    if ([string]::IsNullOrWhiteSpace($ShortcutRoot)) {
        $desktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
        $applicationData = [Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
        $startMenuFolder = if ([string]::IsNullOrWhiteSpace($applicationData)) { "" } else { Join-Path $applicationData "Microsoft\Windows\Start Menu\Programs\PRISM H3" }
        [void]$shortcutTargets.Add((Join-Path $script:NormalizedPackageRoot "PRISM H3 控制台.lnk"))
    } else {
        $isolatedShortcutRoot = [IO.Path]::GetFullPath($ShortcutRoot)
        if ($isolatedShortcutRoot -eq $script:NormalizedPackageRoot -or (Test-PathInsideRoot -Candidate $isolatedShortcutRoot -Root $script:NormalizedPackageRoot)) {
            Throw-Controlled 21 "SHORTCUT_ROOT_IN_PACKAGE" "ShortcutRoot cannot be inside PackageRoot."
        }
        $desktop = Join-Path $isolatedShortcutRoot "Desktop"
        $startMenuFolder = Join-Path $isolatedShortcutRoot "StartMenu"
        [IO.Directory]::CreateDirectory($desktop) | Out-Null
    }
    if (-not [string]::IsNullOrWhiteSpace($desktop)) {
        [void]$shortcutTargets.Add((Join-Path $desktop "PRISM H3 控制台.lnk"))
    }
    if (-not [string]::IsNullOrWhiteSpace($startMenuFolder)) {
        [IO.Directory]::CreateDirectory($startMenuFolder) | Out-Null
        [void]$shortcutTargets.Add((Join-Path $startMenuFolder "PRISM H3 控制台.lnk"))
    }
    if ($shortcutTargets.Count -eq 0) {
        Throw-Controlled 24 "SHORTCUT_LOCATION_MISSING" "Windows did not provide a Desktop or Start Menu shortcut location."
    }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($shortcutPath in @($shortcutTargets.ToArray())) {
        $shortcut = $shell.CreateShortcut($shortcutPath)
        $shortcut.TargetPath = $FrontendPath
        $shortcut.WorkingDirectory = [IO.Path]::GetDirectoryName($FrontendPath)
        $shortcut.IconLocation = $FrontendPath + ",0"
        $shortcut.Description = "启动 PRISM H3 控制台；后端由控制台统一启动和安全关闭。"
        $shortcut.Save()
    }
    return @($shortcutTargets.ToArray())
}

function Assert-Integrity {
    param([Parameter(Mandatory = $true)] [object[]]$Operations)
    $totalBytes = [int64]0
    foreach ($operation in $Operations) {
        $totalBytes += [int64]$operation.SizeBytes
    }
    $completedBytes = [int64]0
    $progressClock = [Diagnostics.Stopwatch]::StartNew()
    $lastProgressWrite = [int64]0
    $buffer = New-Object byte[] (1MB)
    Write-ProgressSnapshot -Percent 75 -Phase "hash" -Message "正在进行深度校验…" -Completed 0 -Total $totalBytes
    $operationIndex = 0
    foreach ($operation in $Operations) {
        $operationIndex++
        $fileCompleted = [int64]0
        $fileClock = [Diagnostics.Stopwatch]::StartNew()
        $item = Get-Item -LiteralPath $operation.SourceFull -Force
        if ($item.Length -ne $operation.SizeBytes) {
            Throw-Controlled 23 "SIZE_MISMATCH" "File changed after planning: $($operation.SourceRelative)"
        }
        $stream = New-Object IO.FileStream($operation.SourceFull, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read, $buffer.Length, [IO.FileOptions]::SequentialScan)
        $hasher = [Security.Cryptography.SHA256]::Create()
        try {
            while (($read = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
                [void]$hasher.TransformBlock($buffer, 0, $read, $buffer, 0)
                $completedBytes += $read
                $fileCompleted += $read
                if (($progressClock.ElapsedMilliseconds - $lastProgressWrite) -ge 500) {
                    $percent = 75 + [int][math]::Floor((([double]$completedBytes / [double]$totalBytes) * 20.0))
                    $doneGiB = [math]::Round($completedBytes / 1GB, 2)
                    $totalGiB = [math]::Round($totalBytes / 1GB, 2)
                    $filePercent = if ($operation.SizeBytes -gt 0) { [math]::Floor(([double]$fileCompleted / [double]$operation.SizeBytes) * 100) } else { 100 }
                    $speedMiB = if ($progressClock.Elapsed.TotalSeconds -gt 0) { [math]::Round(($completedBytes / 1MB) / $progressClock.Elapsed.TotalSeconds, 1) } else { 0 }
                    $elapsed = [math]::Round($progressClock.Elapsed.TotalSeconds, 1)
                    $fileElapsed = [math]::Round($fileClock.Elapsed.TotalSeconds, 1)
                    $message = "正在校验分卷 $operationIndex/$($Operations.Count)：$($operation.SourceRelative) · $filePercent% · 当前 ${fileElapsed}s · 总计 $doneGiB/$totalGiB GiB · $speedMiB MiB/s · ${elapsed}s"
                    Write-ProgressSnapshot -Percent ([math]::Min($percent, 95)) -Phase "hash" -Message $message -Completed $completedBytes -Total $totalBytes
                    $lastProgressWrite = $progressClock.ElapsedMilliseconds
                }
            }
            [void]$hasher.TransformFinalBlock($buffer, 0, 0)
            $hash = ([BitConverter]::ToString($hasher.Hash)).Replace("-", "").ToUpperInvariant()
        } finally {
            $hasher.Dispose()
            $stream.Dispose()
        }
        if ($hash -ne $operation.Sha256) {
            Throw-Controlled 23 "HASH_MISMATCH" "SHA-256 mismatch: $($operation.SourceRelative)"
        }
        $fileClock.Stop()
    }
    Write-ProgressSnapshot -Percent 95 -Phase "hash" -Message "深度校验完成。" -Completed $totalBytes -Total $totalBytes
}

function Copy-Operation {
    param([Parameter(Mandatory = $true)] [object]$Operation)
    $destination = Resolve-SafeChildPath -Root $script:NormalizedInstallRoot -RelativePath $Operation.InstallPath -Context "copy destination"
    $directory = [IO.Path]::GetDirectoryName($destination)
    if (-not (Test-Path -LiteralPath $directory -PathType Container)) {
        [IO.Directory]::CreateDirectory($directory) | Out-Null
    }
    [IO.File]::Copy($Operation.SourceFull, $destination, $false)
    $script:Report.summary.copied_files++
}

function Expand-ZipOperation {
    param([Parameter(Mandatory = $true)] [object]$Operation)
    Add-Type -AssemblyName System.IO.Compression | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem | Out-Null
    $archive = [IO.Compression.ZipFile]::OpenRead($Operation.SourceFull)
    try {
        foreach ($entry in $archive.Entries) {
            $item = Assert-ZipEntrySafe -ZipEntry $entry -DestinationRelative $Operation.InstallPath
            $destination = Resolve-SafeChildPath -Root $script:NormalizedInstallRoot -RelativePath $item.RelativePath -Context "ZIP destination"
            if ($item.IsDirectory) {
                [IO.Directory]::CreateDirectory($destination) | Out-Null
                continue
            }
            $directory = [IO.Path]::GetDirectoryName($destination)
            if (-not (Test-Path -LiteralPath $directory -PathType Container)) {
                [IO.Directory]::CreateDirectory($directory) | Out-Null
            }
            $inputStream = $entry.Open()
            try {
                $outputStream = New-Object IO.FileStream($destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
                try {
                    $inputStream.CopyTo($outputStream)
                } finally {
                    $outputStream.Dispose()
                }
            } finally {
                $inputStream.Dispose()
            }
            $script:Report.summary.expanded_files++
        }
    } finally {
        $archive.Dispose()
    }
}

function Write-Report {
    $script:Report.exit_code = $script:ExitCode
    $json = $script:Report | ConvertTo-Json -Depth 10
    if (-not [string]::IsNullOrWhiteSpace($script:NormalizedReportPath)) {
        $reportDirectory = [IO.Path]::GetDirectoryName($script:NormalizedReportPath)
        if (-not (Test-Path -LiteralPath $reportDirectory -PathType Container)) {
            [IO.Directory]::CreateDirectory($reportDirectory) | Out-Null
        }
        [IO.File]::WriteAllText($script:NormalizedReportPath, $json, (New-Object Text.UTF8Encoding($false)))
    }
    [Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
    [Console]::Out.WriteLine($json)
}

try {
    if ($TestFailAfterOperation -lt 0) {
        Throw-Controlled 4 "INVALID_TEST_OPTION" "TestFailAfterOperation cannot be negative."
    }
    if ($TestFailAfterOperation -gt 0 -and [Environment]::GetEnvironmentVariable("PRISM_H3_ENGINE_TEST_MODE") -ne "1") {
        Throw-Controlled 4 "TEST_OPTION_DISABLED" "TestFailAfterOperation is available only in the automated test environment."
    }

    $script:NormalizedPackageRoot = [IO.Path]::GetFullPath($PackageRoot).TrimEnd("\")
    $script:NormalizedInstallRoot = [IO.Path]::GetFullPath($InstallRoot).TrimEnd("\")
    $packageDriveRoot = [IO.Path]::GetPathRoot($script:NormalizedPackageRoot).TrimEnd("\")
    $installDriveRoot = [IO.Path]::GetPathRoot($script:NormalizedInstallRoot).TrimEnd("\")
    if ($script:NormalizedPackageRoot -eq $packageDriveRoot) {
        Throw-Controlled 21 "PACKAGE_IS_DRIVE_ROOT" "PackageRoot cannot be a drive root."
    }
    if ($script:NormalizedInstallRoot -eq $installDriveRoot) {
        Throw-Controlled 22 "TARGET_IS_DRIVE_ROOT" "InstallRoot cannot be a drive root."
    }
    if ($script:NormalizedInstallRoot -match '[^\x00-\x7F]') {
        Throw-Controlled 22 "NON_ASCII_RUNTIME_PATH" "PRISM H3 当前版本的完整运行路径不能包含中文或其他非英文字符。请把完整安装包移动到例如 E:\PRISM-H3-12GB 后再安装。"
    }
    if (-not [string]::IsNullOrWhiteSpace($ProgressPath)) {
        $candidateProgressPath = [IO.Path]::GetFullPath($ProgressPath)
        if ($candidateProgressPath -eq $script:NormalizedPackageRoot -or
            (Test-PathInsideRoot -Candidate $candidateProgressPath -Root $script:NormalizedPackageRoot)) {
            Throw-Controlled 21 "PROGRESS_IN_PACKAGE" "ProgressPath cannot be inside PackageRoot."
        }
        $progressDirectory = [IO.Path]::GetDirectoryName($candidateProgressPath)
        if ([string]::IsNullOrWhiteSpace($progressDirectory) -or -not (Test-Path -LiteralPath $progressDirectory -PathType Container)) {
            Throw-Controlled 21 "PROGRESS_PARENT_MISSING" "ProgressPath parent directory must already exist."
        }
        $script:NormalizedProgressPath = $candidateProgressPath
        Write-ProgressSnapshot -Percent 1 -Phase "initialize" -Message "正在初始化安装器…"
    }
    if (-not [string]::IsNullOrWhiteSpace($ReportPath)) {
        $candidateReportPath = [IO.Path]::GetFullPath($ReportPath)
        if ($candidateReportPath -eq $script:NormalizedPackageRoot -or
            (Test-PathInsideRoot -Candidate $candidateReportPath -Root $script:NormalizedPackageRoot)) {
            Throw-Controlled 21 "REPORT_IN_PACKAGE" "ReportPath cannot be inside PackageRoot."
        }
        if ($candidateReportPath -eq $script:NormalizedInstallRoot -or
            (Test-PathInsideRoot -Candidate $candidateReportPath -Root $script:NormalizedInstallRoot)) {
            Throw-Controlled 21 "REPORT_IN_TARGET" "ReportPath cannot be inside InstallRoot."
        }
        if (Test-Path -LiteralPath $candidateReportPath) {
            Throw-Controlled 21 "REPORT_ALREADY_EXISTS" "ReportPath already exists; reports are never overwritten."
        }
        $script:NormalizedReportPath = $candidateReportPath
    }
    $script:Report.package_root = $script:NormalizedPackageRoot
    $script:Report.install_root = $script:NormalizedInstallRoot

    if (-not (Test-Path -LiteralPath $script:NormalizedPackageRoot -PathType Container)) {
        Throw-Controlled 20 "PACKAGE_ROOT_MISSING" "PackageRoot does not exist."
    }
    Write-ProgressSnapshot -Percent 3 -Phase "initialize" -Message "正在确认安装包身份…"
    Assert-NoReparsePoints -Root $script:NormalizedPackageRoot -Path $script:NormalizedPackageRoot -Context "package"
    $manifestPath = Join-Path $script:NormalizedPackageRoot "package.integrity.json"
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
        Throw-Controlled 20 "MANIFEST_MISSING" "PackageRoot does not contain package.integrity.json."
    }
    Assert-NoReparsePoints -Root $script:NormalizedPackageRoot -Path $manifestPath -Context "manifest"

    $plan = Read-InstallPlan -ManifestPath $manifestPath
    $script:Report.bundle_key = [string](Get-PropertyValue -Object $plan.Manifest -Name "bundle_key" -DefaultValue "")
    $script:Report.summary.manifest_files = @($plan.Operations).Count
    $script:Report.summary.install_operations = @($plan.Operations).Count
    if ($DeploymentMode -eq "Copy") {
        $script:Report.operations = @($plan.Operations | ForEach-Object {
            [ordered]@{
                source = $_.SourceRelative
                mode = $_.InstallMode
                destination = $_.InstallPath
                size_bytes = $_.SizeBytes
                expanded_entries = @($_.Inventory).Count
            }
        })
        Assert-TargetSafe
    } else {
        $runtime = Assert-InPlaceTarget
        $script:Report.runtime_root = $script:NormalizedInstallRoot
        $script:Report.operations = @()
    }
    if ($Mode -eq "Plan") {
        $script:Report.status = "planned"
        $script:Report.integrity = if ($IntegrityMode -eq "Full") { "size_checked_hash_deferred_to_apply" } else { "size_checked_fast_mode" }
        Write-ProgressSnapshot -Percent 100 -Phase "complete" -Message "安装计划检查完成。"
        Write-Report
        exit 0
    }

    if ($IntegrityMode -eq "Full") {
        Assert-Integrity -Operations @($plan.Operations)
        $script:Report.integrity = "sha256_verified"
    } else {
        $script:Report.integrity = "size_verified_fast"
    }

    if ($DeploymentMode -eq "InPlace") {
        Write-ProgressSnapshot -Percent 96 -Phase "configure" -Message "正在创建控制台快捷方式…"
        $script:Report.shortcuts = @(Install-UserShortcuts -FrontendPath $runtime.FrontendPath)
        $script:Report.status = "installed"
        $script:Report.rollback = "not_applicable_in_place"
        Write-ProgressSnapshot -Percent 100 -Phase "complete" -Message "就地安装完成，可以启动 PRISM H3 控制台。"
        Write-Report
        exit 0
    }

    Write-ProgressSnapshot -Percent 76 -Phase "copy" -Message "正在复制安装文件…"
    [IO.Directory]::CreateDirectory($script:NormalizedInstallRoot) | Out-Null
    $script:TargetCreated = $true

    $completed = 0
    $copyTotal = @($plan.Operations).Count
    foreach ($operation in @($plan.Operations)) {
        if ($operation.InstallMode -eq "copy") {
            Copy-Operation -Operation $operation
        } elseif ($operation.InstallMode -eq "expand_zip") {
            Expand-ZipOperation -Operation $operation
        }
        $completed++
        if (($completed % 100) -eq 0 -or $completed -eq $copyTotal) {
            $copyPercent = 76 + [int][math]::Floor((([double]$completed / [double]$copyTotal) * 23.0))
            Write-ProgressSnapshot -Percent $copyPercent -Phase "copy" -Message "正在复制安装文件：$completed / $copyTotal" -Completed $completed -Total $copyTotal
        }
        if ($TestFailAfterOperation -gt 0 -and $completed -ge $TestFailAfterOperation) {
            Throw-Controlled 24 "SIMULATED_FAILURE" "Simulated failure for rollback verification."
        }
    }

    $script:Report.status = "installed"
    Write-ProgressSnapshot -Percent 100 -Phase "complete" -Message "安装完成。"
    Write-Report
    exit 0
} catch {
    $caught = $_.Exception
    if ($caught.Data.Contains("PrismExitCode")) {
        $script:ExitCode = [int]$caught.Data["PrismExitCode"]
        $errorId = [string]$caught.Data["PrismErrorId"]
    } elseif ($script:TargetCreated) {
        $script:ExitCode = 24
        $errorId = "APPLY_FAILED"
    } else {
        $script:ExitCode = 4
        $errorId = "INTERNAL_ERROR"
    }
    $script:Report.status = if ($script:ExitCode -in @(20, 21, 22, 23)) { "blocked" } else { "failed" }
    $script:Report.error = [ordered]@{
        id = $errorId
        message = $caught.Message
    }
    try { Write-ProgressSnapshot -Percent 100 -Phase "failed" -Message ("安装未完成：" + $caught.Message) } catch {}

    if ($script:TargetCreated) {
        try {
            if (Test-Path -LiteralPath $script:NormalizedInstallRoot -PathType Container) {
                $rollbackItem = Get-Item -LiteralPath $script:NormalizedInstallRoot -Force
                if (($rollbackItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
                    throw "Rollback refused because InstallRoot became a reparse point."
                }
                Remove-Item -LiteralPath $script:NormalizedInstallRoot -Recurse -Force
            }
            $script:Report.rollback = "completed"
        } catch {
            $script:Report.rollback = "failed"
            $script:Report.error["rollback_message"] = $_.Exception.Message
            $script:ExitCode = 25
        }
    }
    Write-Report
    exit $script:ExitCode
}
