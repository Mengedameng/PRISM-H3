[CmdletBinding()]
param(
    [ValidateSet("auto", "8gb", "12gb")]
    [string]$Preset = "auto",
    [ValidateSet("auto", "yes", "no")]
    [string]$Acceleration = "auto",
    [ValidateSet("auto", "yes", "no")]
    [string]$RtxSuperResolution = "auto",
    [ValidateSet("auto", "yes", "no")]
    [string]$Ref2VA = "auto",
    [string]$ComponentRoot = "",
    [string]$InstallRoot = "",
    [switch]$NoUi,
    [switch]$SkipHardwareCheck,
    [string]$HardwareFactsPath = "",
    [string]$ShortcutRoot = ""
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"
[Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding

$script:Root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd("\")
$script:SevenZip = Join-Path $script:Root "tools\7za.exe"
$script:CatalogPath = Join-Path $script:Root "COMPONENT_CATALOG.json"
$script:UiPath = Join-Path $script:Root "INSTALL_UI.zh-CN.json"
$script:FrontendRoot = Join-Path $script:Root "frontend"
$script:FrontendArchive = ""
$script:FrontendVersion = ""
$script:InstallerRoot = Join-Path $script:Root "installer"
$script:PowerShellExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"

function Read-Json {
    param([Parameter(Mandatory = $true)] [string]$Path)
    return Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Write-Json {
    param([Parameter(Mandatory = $true)] [string]$Path, [Parameter(Mandatory = $true)] [object]$Value, [int]$Depth = 10)
    $json = $Value | ConvertTo-Json -Depth $Depth
    [IO.File]::WriteAllText($Path, $json + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
}

function Resolve-FrontendArchive {
    $archives = @(Get-ChildItem -LiteralPath $script:FrontendRoot -Filter "PRISM-H3-Console-Portable-*.zip" -File -ErrorAction SilentlyContinue | Sort-Object Name)
    if ($archives.Count -ne 1) {
        throw "Installer frontend payload must contain exactly one PRISM-H3-Console-Portable-*.zip file; found $($archives.Count)."
    }
    $archive = $archives[0]
    $prefix = "PRISM-H3-Console-Portable-"
    $version = $archive.BaseName.Substring($prefix.Length)
    if ([string]::IsNullOrWhiteSpace($version)) { throw "Installer frontend payload has no version: $($archive.Name)" }
    return [pscustomobject]@{ path = $archive.FullName; version = $version }
}

function Show-Info {
    param([Parameter(Mandatory = $true)] [string]$Text, [switch]$ErrorMessage)
    if ($NoUi) {
        if ($ErrorMessage) { [Console]::Error.WriteLine($Text) } else { Write-Host $Text }
        return
    }
    $icon = if ($ErrorMessage) { [Windows.Forms.MessageBoxIcon]::Error } else { [Windows.Forms.MessageBoxIcon]::Information }
    [void][Windows.Forms.MessageBox]::Show($Text, [string]$script:Ui.title, [Windows.Forms.MessageBoxButtons]::OK, $icon)
}

function Convert-PreflightFailureSummary {
    param([Parameter(Mandatory = $true)] [object]$Report)
    $blocked = @($Report.checks | Where-Object { [string]$_.severity -eq "block" -and [string]$_.state -eq "fail" })
    if ($blocked.Count -eq 0) {
        return [string]$script:Ui.preflight_unknown
    }
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add([string]$script:Ui.preflight_summary_intro)
    foreach ($check in $blocked) {
        $lines.Add("")
        $lines.Add(([string]$script:Ui.preflight_summary_item).Replace("{title}", [string]$check.title).Replace("{message}", [string]$check.message))
    }
    $lines.Add("")
    $lines.Add([string]$script:Ui.preflight_summary_footer)
    return ($lines -join [Environment]::NewLine)
}

function Show-PreflightFailure {
    param(
        [Parameter(Mandatory = $true)] [string]$Summary,
        [Parameter(Mandatory = $true)] [string]$Diagnostics
    )
    if ($NoUi) {
        [Console]::Error.WriteLine($Summary)
        return
    }
    $form = New-Object Windows.Forms.Form
    $form.Text = [string]$script:Ui.preflight_title
    $form.Width = 720; $form.Height = 430; $form.StartPosition = "CenterScreen"
    $form.FormBorderStyle = "FixedDialog"; $form.MaximizeBox = $false; $form.MinimizeBox = $false

    $label = New-Object Windows.Forms.Label
    $label.Left = 24; $label.Top = 20; $label.Width = 650; $label.Height = 36
    $label.Text = [string]$script:Ui.preflight_heading
    $label.Font = New-Object Drawing.Font($label.Font, [Drawing.FontStyle]::Bold)
    $form.Controls.Add($label)

    $box = New-Object Windows.Forms.TextBox
    $box.Left = 24; $box.Top = 62; $box.Width = 650; $box.Height = 255
    $box.Multiline = $true; $box.ReadOnly = $true; $box.ScrollBars = "Vertical"
    $box.Text = $Summary
    $form.Controls.Add($box)

    $copy = New-Object Windows.Forms.Button
    $copy.Left = 390; $copy.Top = 335; $copy.Width = 150; $copy.Height = 34
    $copy.Text = [string]$script:Ui.copy_diagnostics
    $copy.Add_Click({
        [Windows.Forms.Clipboard]::SetText($Diagnostics)
        $copy.Text = [string]$script:Ui.diagnostics_copied
    })
    $form.Controls.Add($copy)

    $ok = New-Object Windows.Forms.Button
    $ok.Left = 554; $ok.Top = 335; $ok.Width = 120; $ok.Height = 34
    $ok.Text = [string]$script:Ui.ok
    $ok.DialogResult = [Windows.Forms.DialogResult]::OK
    $form.AcceptButton = $ok; $form.Controls.Add($ok)
    [void]$form.ShowDialog()
}

function Get-HardwareFacts {
    if (-not [string]::IsNullOrWhiteSpace($HardwareFactsPath)) {
        return Read-Json ([IO.Path]::GetFullPath($HardwareFactsPath))
    }
    $ramGiB = 0.0
    try { $ramGiB = [math]::Round(([double](Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB), 2) } catch {}
    $vramGiB = 0.0
    try {
        $nvidiaSmi = Get-Command nvidia-smi.exe -ErrorAction Stop
        $values = @(& $nvidiaSmi.Source --query-gpu=memory.total --format=csv,noheader,nounits 2>$null | ForEach-Object {
            $number = 0.0
            if ([double]::TryParse(([string]$_).Trim(), [ref]$number)) { $number }
        })
        if ($values.Count -gt 0) { $vramGiB = [math]::Round((($values | Measure-Object -Maximum).Maximum / 1024), 2) }
    } catch {}
    return [pscustomobject]@{ ram_gib = $ramGiB; vram_gib = $vramGiB }
}

function Show-Options {
    param([Parameter(Mandatory = $true)] [string]$RecommendedPreset)
    if ($NoUi) {
        return [pscustomobject]@{
            preset = $Preset
            acceleration = $(if ($Acceleration -eq "no") { $false } else { $true })
            rtx_super_resolution = $(if ($RtxSuperResolution -eq "no") { $false } else { $true })
            ref2va = $(if ($Ref2VA -eq "yes") { $true } elseif ($Ref2VA -eq "no") { $false } else { $RecommendedPreset -eq "12gb" })
        }
    }

    $form = New-Object Windows.Forms.Form
    $form.Text = [string]$script:Ui.options_title
    $form.Width = 700
    $form.Height = 375
    $form.StartPosition = "CenterScreen"
    $form.FormBorderStyle = "FixedDialog"
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false

    $label = New-Object Windows.Forms.Label
    $label.Left = 24; $label.Top = 24; $label.Width = 620; $label.Height = 24
    $label.Text = [string]$script:Ui.preset_label
    $form.Controls.Add($label)

    $combo = New-Object Windows.Forms.ComboBox
    $combo.Left = 24; $combo.Top = 52; $combo.Width = 630; $combo.DropDownStyle = "DropDownList"
    $recommendedLabel = if ($RecommendedPreset -eq "12gb") { "12GB Full" } else { "8GB Lite" }
    [void]$combo.Items.Add(([string]$script:Ui.preset_auto).Replace("{preset}", $recommendedLabel))
    [void]$combo.Items.Add([string]$script:Ui.preset_8gb)
    [void]$combo.Items.Add([string]$script:Ui.preset_12gb)
    $combo.SelectedIndex = if ($Preset -eq "8gb") { 1 } elseif ($Preset -eq "12gb") { 2 } else { 0 }
    $form.Controls.Add($combo)

    $accel = New-Object Windows.Forms.CheckBox
    $accel.Left = 24; $accel.Top = 105; $accel.Width = 630; $accel.Height = 36
    $accel.Text = [string]$script:Ui.acceleration
    $accel.Checked = $Acceleration -ne "no"
    $form.Controls.Add($accel)

    $rtx = New-Object Windows.Forms.CheckBox
    $rtx.Left = 24; $rtx.Top = 150; $rtx.Width = 630; $rtx.Height = 36
    $rtx.Text = [string]$script:Ui.rtx_super_resolution
    $rtx.Checked = $RtxSuperResolution -ne "no"
    $form.Controls.Add($rtx)

    $ref = New-Object Windows.Forms.CheckBox
    $ref.Left = 24; $ref.Top = 195; $ref.Width = 630; $ref.Height = 36
    $ref.Text = [string]$script:Ui.ref2va
    $ref.Checked = if ($Ref2VA -eq "yes") { $true } elseif ($Ref2VA -eq "no") { $false } else { $RecommendedPreset -eq "12gb" }
    $form.Controls.Add($ref)

    $ok = New-Object Windows.Forms.Button
    $ok.Left = 430; $ok.Top = 265; $ok.Width = 105; $ok.Height = 34; $ok.Text = [string]$script:Ui.ok
    $ok.DialogResult = [Windows.Forms.DialogResult]::OK
    $form.AcceptButton = $ok; $form.Controls.Add($ok)
    $cancel = New-Object Windows.Forms.Button
    $cancel.Left = 548; $cancel.Top = 265; $cancel.Width = 105; $cancel.Height = 34; $cancel.Text = [string]$script:Ui.cancel
    $cancel.DialogResult = [Windows.Forms.DialogResult]::Cancel
    $form.CancelButton = $cancel; $form.Controls.Add($cancel)

    if ($form.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { throw "INSTALL_CANCELLED" }
    return [pscustomobject]@{
        preset = $(if ($combo.SelectedIndex -eq 1) { "8gb" } elseif ($combo.SelectedIndex -eq 2) { "12gb" } else { "auto" })
        acceleration = [bool]$accel.Checked
        rtx_super_resolution = [bool]$rtx.Checked
        ref2va = [bool]$ref.Checked
    }
}

function Get-ComponentSignature {
    param([Parameter(Mandatory = $true)] [object]$Component)
    return (@($Component.files | ForEach-Object { ([string]$_.name) + ":" + ([string]$_.sha256) }) -join "|")
}

function Test-ReceiptMatchesComponent {
    param([object]$Receipt, [Parameter(Mandatory = $true)] [object]$Component)
    if ($null -eq $Receipt) { return $false }
    $signatureProperty = $Receipt.PSObject.Properties["component_signature"]
    if ($null -eq $signatureProperty) { return $false }
    return [string]$signatureProperty.Value -eq (Get-ComponentSignature -Component $Component)
}

function Test-ComponentInstalled {
    param([Parameter(Mandatory = $true)] [object]$Component, [Parameter(Mandatory = $true)] [string]$Target)
    $receiptPath = Join-Path $Target (".prism-h3-components\" + [string]$Component.id + ".receipt.json")
    if (-not (Test-Path -LiteralPath $receiptPath -PathType Leaf)) { return $false }
    try {
        $receipt = Read-Json $receiptPath
        return Test-ReceiptMatchesComponent -Receipt $receipt -Component $Component
    } catch {
        return $false
    }
}

function Get-ComponentFileNameVariants {
    param([Parameter(Mandatory = $true)] [object]$Component)
    $variants = New-Object System.Collections.Generic.List[object]
    $legacyNames = @($Component.files | ForEach-Object { [string]$_.name })
    $variants.Add([pscustomobject]@{ id = "legacy"; names = $legacyNames })

    $maximumAliasCount = 0
    foreach ($file in @($Component.files)) {
        $aliasesProperty = $file.PSObject.Properties["aliases"]
        if ($null -ne $aliasesProperty -and $null -ne $aliasesProperty.Value) {
            $aliasCount = @($aliasesProperty.Value).Count
            if ($aliasCount -gt $maximumAliasCount) { $maximumAliasCount = $aliasCount }
        }
    }
    for ($aliasIndex = 0; $aliasIndex -lt $maximumAliasCount; $aliasIndex++) {
        $aliasNames = New-Object System.Collections.Generic.List[string]
        $completeAliasSet = $true
        foreach ($file in @($Component.files)) {
            $aliasesProperty = $file.PSObject.Properties["aliases"]
            $aliases = @()
            if ($null -ne $aliasesProperty -and $null -ne $aliasesProperty.Value) { $aliases = @($aliasesProperty.Value) }
            if ($aliasIndex -ge $aliases.Count -or [string]::IsNullOrWhiteSpace([string]($aliases[$aliasIndex]))) {
                $completeAliasSet = $false
                break
            }
            $aliasNames.Add([string]($aliases[$aliasIndex]))
        }
        if ($completeAliasSet) {
            $variants.Add([pscustomobject]@{ id = ("alias-" + ($aliasIndex + 1)); names = $aliasNames.ToArray() })
        }
    }
    return $variants.ToArray()
}

function Resolve-ComponentFileSet {
    param([Parameter(Mandatory = $true)] [object]$Component, [Parameter(Mandatory = $true)] [string]$Root)
    if (-not (Test-Path -LiteralPath $Root -PathType Container)) { return $null }

    $candidateRoots = New-Object System.Collections.Generic.List[string]
    $candidateRoots.Add([IO.Path]::GetFullPath($Root))
    foreach ($directory in @(Get-ChildItem -LiteralPath $Root -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\d{2}_' } | Sort-Object Name)) {
        $candidateRoots.Add($directory.FullName)
    }

    $matches = New-Object System.Collections.Generic.List[object]
    foreach ($candidateRoot in @($candidateRoots | Select-Object -Unique)) {
        foreach ($variant in @(Get-ComponentFileNameVariants -Component $Component)) {
            $complete = $true
            foreach ($name in @($variant.names)) {
                if (-not (Test-Path -LiteralPath (Join-Path $candidateRoot ([string]$name)) -PathType Leaf)) {
                    $complete = $false
                    break
                }
            }
            if ($complete) {
                $matches.Add([pscustomobject]@{
                    id = [string]$variant.id
                    names = @($variant.names)
                    root = [string]$candidateRoot
                })
            }
        }
    }

    if ($matches.Count -eq 0) { return $null }
    if ($matches.Count -gt 1) {
        $locations = @($matches | ForEach-Object { [string]$_.root } | Select-Object -Unique)
        throw "Ambiguous component file sets for $($Component.id): $($locations -join ', ')"
    }
    return $matches[0]
}

function Get-ComponentPreferredFileNames {
    param([Parameter(Mandatory = $true)] [object]$Component)
    $variants = @(Get-ComponentFileNameVariants -Component $Component)
    if ($variants.Count -gt 1) { return @($variants[1].names) }
    return @($variants[0].names)
}

function Resolve-ComponentDirectory {
    param([Parameter(Mandatory = $true)] [object[]]$SelectedComponents, [Parameter(Mandatory = $true)] [string]$Target)
    $pendingComponents = @($SelectedComponents | Where-Object { -not (Test-ComponentInstalled -Component $_ -Target $Target) })
    $requiredNames = @($pendingComponents | ForEach-Object { @(Get-ComponentPreferredFileNames -Component $_) })
    if ($requiredNames.Count -eq 0) { return $script:Root }
    $candidates = New-Object System.Collections.Generic.List[string]
    if (-not [string]::IsNullOrWhiteSpace($ComponentRoot)) {
        $candidates.Add([IO.Path]::GetFullPath($ComponentRoot))
    } else {
        $reusableDirectoryNames = @(
            (-join @([char]0x590D, [char]0x7528, [char]0x7EC4, [char]0x4EF6)),
            (-join @([char]0x957F, [char]0x671F, [char]0x590D, [char]0x7528, [char]0x7EC4, [char]0x4EF6)),
            ("01_" + (-join @([char]0x957F, [char]0x671F, [char]0x590D, [char]0x7528, [char]0x7EC4, [char]0x4EF6)) + "_" + (-join @([char]0x4E00, [char]0x822C, [char]0x4E0D, [char]0x7528, [char]0x66F4, [char]0x65B0)))
        )
        $current = $script:Root
        for ($i = 0; $i -lt 3; $i++) {
            if (-not [string]::IsNullOrWhiteSpace($current)) {
                # Support the current netdisk directory name and both historical names.
                foreach ($directoryName in $reusableDirectoryNames) {
                    $candidates.Add((Join-Path $current $directoryName))
                }
                $candidates.Add($current)
            }
            $current = Split-Path -Parent $current
        }
    }
    foreach ($candidate in @($candidates | Select-Object -Unique)) {
        if (-not (Test-Path -LiteralPath $candidate -PathType Container)) { continue }
        $complete = $true
        foreach ($component in $pendingComponents) {
            if ($null -eq (Resolve-ComponentFileSet -Component $component -Root $candidate)) { $complete = $false; break }
        }
        if ($complete) { return $candidate }
    }
    if ($NoUi) {
        $missing = if ([string]::IsNullOrWhiteSpace($ComponentRoot)) {
            @($requiredNames)
        } else {
            $explicitRoot = [IO.Path]::GetFullPath($ComponentRoot)
            @($pendingComponents | Where-Object { $null -eq (Resolve-ComponentFileSet -Component $_ -Root $explicitRoot) } | ForEach-Object { @(Get-ComponentPreferredFileNames -Component $_) })
        }
        throw ([string]$script:Ui.component_incomplete_console).Replace("{missing}", ($missing -join ', '))
    }
    while ($true) {
        $picker = New-Object Windows.Forms.FolderBrowserDialog
        $preview = @($requiredNames | Select-Object -First 3) -join [Environment]::NewLine
        $picker.Description = ([string]$script:Ui.choose_components).Replace("{missing}", $preview)
        if ($picker.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { throw "INSTALL_CANCELLED" }
        $picked = [IO.Path]::GetFullPath($picker.SelectedPath)
        $missing = @($pendingComponents | Where-Object { $null -eq (Resolve-ComponentFileSet -Component $_ -Root $picked) } | ForEach-Object { @(Get-ComponentPreferredFileNames -Component $_) })
        if ($missing.Count -eq 0) { return $picked }
        $errorText = ([string]$script:Ui.component_incomplete).Replace("{missing}", ($missing -join [Environment]::NewLine))
        [void][Windows.Forms.MessageBox]::Show($errorText, [string]$script:Ui.title, [Windows.Forms.MessageBoxButtons]::OK, [Windows.Forms.MessageBoxIcon]::Warning)
    }
}

function Resolve-InstallDirectory {
    if (-not [string]::IsNullOrWhiteSpace($InstallRoot)) { return [IO.Path]::GetFullPath($InstallRoot).TrimEnd("\") }
    if ($NoUi) { throw "InstallRoot is required in NoUi mode." }
    $picker = New-Object Windows.Forms.FolderBrowserDialog
    $picker.Description = [string]$script:Ui.choose_install
    $picker.ShowNewFolderButton = $true
    if ($picker.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { throw "INSTALL_CANCELLED" }
    return [IO.Path]::GetFullPath($picker.SelectedPath).TrimEnd("\")
}

function Test-ComponentFiles {
    param([Parameter(Mandatory = $true)] [object]$Component, [Parameter(Mandatory = $true)] [string]$Root)
    Write-Host (([string]$script:Ui.verify_component).Replace("{name}", [string]$Component.display_name)) -ForegroundColor Cyan
    $resolvedSet = Resolve-ComponentFileSet -Component $Component -Root $Root
    if ($null -eq $resolvedSet) { throw "Missing component file set: $($Component.id)" }
    $componentFiles = @($Component.files)
    $resolvedNames = @($resolvedSet.names)
    for ($fileIndex = 0; $fileIndex -lt $componentFiles.Count; $fileIndex++) {
        $file = $componentFiles[$fileIndex]
        $resolvedName = [string]($resolvedNames[$fileIndex])
        $path = Join-Path ([string]$resolvedSet.root) $resolvedName
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing component file: $($file.name)" }
        $item = Get-Item -LiteralPath $path
        if ([int64]$item.Length -ne [int64]$file.bytes) { throw "Component size mismatch: $resolvedName" }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne [string]$file.sha256) { throw "Component SHA-256 mismatch: $resolvedName" }
    }
    return $resolvedSet
}

function Install-Component {
    param([Parameter(Mandatory = $true)] [object]$Component, [Parameter(Mandatory = $true)] [string]$Root, [Parameter(Mandatory = $true)] [string]$Target)
    $stateRoot = Join-Path $Target ".prism-h3-components"
    [IO.Directory]::CreateDirectory($stateRoot) | Out-Null
    $receiptPath = Join-Path $stateRoot (([string]$Component.id) + ".receipt.json")
    $componentSignature = Get-ComponentSignature -Component $Component
    if (Test-Path -LiteralPath $receiptPath -PathType Leaf) {
        $receipt = Read-Json $receiptPath
        if (Test-ReceiptMatchesComponent -Receipt $receipt -Component $Component) {
            Write-Host (([string]$script:Ui.skip_component).Replace("{name}", [string]$Component.display_name)) -ForegroundColor Yellow
            return
        }
    }
    $resolvedFileSet = Test-ComponentFiles -Component $Component -Root $Root
    $isPythonDepsRepair = [string]$Component.id -eq "runtime-python-deps-comfy-kitchen-028"
    $isHerrgottsUpdate = [string]$Component.id -eq "herrgotts-h3-infinite-v121"
    $repairBackup = $null
    $motionContextBackup = $null
    $sitePackages = Join-Path $Target "payload\backend\ComfyUI-H3\python_embeded\Lib\site-packages"
    $targetKitchen = Join-Path $sitePackages "comfy_kitchen"
    if ($isPythonDepsRepair) {
        $repairBackup = Join-Path $Target (".prism-h3-update-backup\runtime-python-deps-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
        [IO.Directory]::CreateDirectory($repairBackup) | Out-Null
        if (Test-Path -LiteralPath $targetKitchen -PathType Container) {
            Copy-Item -LiteralPath $targetKitchen -Destination (Join-Path $repairBackup "comfy_kitchen") -Recurse -Force
        }
        foreach ($dist in @(Get-ChildItem -LiteralPath $sitePackages -Directory -Filter "comfy_kitchen-*.dist-info" -ErrorAction SilentlyContinue)) {
            Copy-Item -LiteralPath $dist.FullName -Destination (Join-Path $repairBackup $dist.Name) -Recurse -Force
        }
    }
    if ($isHerrgottsUpdate) {
        $motionContext = Join-Path $Target "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-H3-Motion-Context"
        if (Test-Path -LiteralPath $motionContext -PathType Container) {
            $motionContextBackup = Join-Path $Target (".prism-h3-update-backup\motion-context-superseded-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
            [IO.Directory]::CreateDirectory((Split-Path -Parent $motionContextBackup)) | Out-Null
            Move-Item -LiteralPath $motionContext -Destination $motionContextBackup
        }
    }

    try {
        if ($isPythonDepsRepair) {
            if (Test-Path -LiteralPath $targetKitchen -PathType Container) {
                Remove-Item -LiteralPath $targetKitchen -Recurse -Force
            }
            foreach ($dist in @(Get-ChildItem -LiteralPath $sitePackages -Directory -Filter "comfy_kitchen-*.dist-info" -ErrorAction SilentlyContinue)) {
                Remove-Item -LiteralPath $dist.FullName -Recurse -Force
            }
        }
        Write-Host (([string]$script:Ui.extract_component).Replace("{name}", [string]$Component.display_name)) -ForegroundColor Cyan
        $componentFiles = @($Component.files)
        $resolvedNames = @($resolvedFileSet.names)
        $archiveFirstIndex = -1
        for ($fileIndex = 0; $fileIndex -lt $componentFiles.Count; $fileIndex++) {
            if ([string]($componentFiles[$fileIndex].name) -eq [string]$Component.archive_first) { $archiveFirstIndex = $fileIndex; break }
        }
        if ($archiveFirstIndex -lt 0) { throw "Component archive_first is not listed in files: $($Component.id)" }
        $firstPart = Join-Path ([string]$resolvedFileSet.root) ([string]($resolvedNames[$archiveFirstIndex]))
        & $script:SevenZip x $firstPart ("-o" + $Target) "-y" "-aoa" "-bsp1"
        if ($LASTEXITCODE -ne 0) { throw "Component extraction failed: $($Component.id) (exit $LASTEXITCODE)" }
        $payloadManifestPath = Join-Path $Target "COMPONENT_PAYLOAD_MANIFEST.json"
        if (-not (Test-Path -LiteralPath $payloadManifestPath -PathType Leaf)) { throw "Component payload manifest is missing: $($Component.id)" }
        $payloadManifest = Read-Json $payloadManifestPath
        if ([string]$payloadManifest.component_id -ne [string]$Component.payload_id) { throw "Component payload identity mismatch: $($Component.id)" }

        if ($isPythonDepsRepair) {
            foreach ($stale in @(Get-ChildItem -LiteralPath $sitePackages -Directory -Filter "comfy_kitchen-*.dist-info" -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne "comfy_kitchen-0.2.28.dist-info" })) {
                Remove-Item -LiteralPath $stale.FullName -Recurse -Force
            }
            $python = Join-Path $Target "payload\backend\ComfyUI-H3\python_embeded\python.exe"
            $comfyRoot = Join-Path $Target "payload\backend\ComfyUI-H3\ComfyUI"
            $verifyScript = Join-Path $stateRoot ("verify-comfy-kitchen-" + [guid]::NewGuid().ToString("N") + ".py")
            $verifyCode = @'
import os
import sys
import importlib.metadata as metadata
sys.path.insert(0, os.environ["PRISM_H3_COMFY_ROOT"])
from comfy_kitchen.tensor import AsymW4A8Int8Layout, get_layout_class
import comfy.quant_ops as quant_ops
layout = get_layout_class("TensorWiseINT8Layout")
assert metadata.version("comfy-kitchen") == "0.2.28"
assert quant_ops._CK_AVAILABLE is True
assert layout is not None and hasattr(layout, "Params")
assert hasattr(AsymW4A8Int8Layout, "Params")
print("PRISM_H3_COMFY_KITCHEN_COMPONENT_OK")
'@
            [IO.File]::WriteAllText($verifyScript, $verifyCode, (New-Object Text.UTF8Encoding($false)))
            $env:PRISM_H3_COMFY_ROOT = $comfyRoot
            try {
                $verifyOutput = @(& $python $verifyScript 2>&1 | ForEach-Object { [string]$_ })
                if ($LASTEXITCODE -ne 0 -or ($verifyOutput -join "`n") -notmatch "PRISM_H3_COMFY_KITCHEN_COMPONENT_OK") {
                    throw "ComfyUI quantization dependency verification failed: $($verifyOutput -join ' | ')"
                }
            } finally {
                Remove-Item Env:PRISM_H3_COMFY_ROOT -ErrorAction SilentlyContinue
                Remove-Item -LiteralPath $verifyScript -Force -ErrorAction SilentlyContinue
            }
        }

        $savedManifest = Join-Path $stateRoot (([string]$Component.id) + ".manifest.json")
        Move-Item -LiteralPath $payloadManifestPath -Destination $savedManifest -Force
        Write-Json -Path $receiptPath -Value ([pscustomobject][ordered]@{
            schema_version = 1
            catalog_id = [string]$script:Catalog.catalog_id
            component_id = [string]$Component.id
            payload_id = [string]$Component.payload_id
            component_signature = $componentSignature
            installed_at = [DateTimeOffset]::Now.ToString("o")
            archive_files = @($Component.files)
        })
    } catch {
        if ($isHerrgottsUpdate -and $null -ne $motionContextBackup -and (Test-Path -LiteralPath $motionContextBackup -PathType Container)) {
            $motionContext = Join-Path $Target "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\ComfyUI-H3-Motion-Context"
            if (-not (Test-Path -LiteralPath $motionContext)) {
                Move-Item -LiteralPath $motionContextBackup -Destination $motionContext
            }
        }
        if ($isPythonDepsRepair -and $null -ne $repairBackup -and (Test-Path -LiteralPath $repairBackup -PathType Container)) {
            if (Test-Path -LiteralPath $targetKitchen -PathType Container) { Remove-Item -LiteralPath $targetKitchen -Recurse -Force }
            foreach ($dist in @(Get-ChildItem -LiteralPath $sitePackages -Directory -Filter "comfy_kitchen-*.dist-info" -ErrorAction SilentlyContinue)) {
                Remove-Item -LiteralPath $dist.FullName -Recurse -Force
            }
            $backupKitchen = Join-Path $repairBackup "comfy_kitchen"
            if (Test-Path -LiteralPath $backupKitchen -PathType Container) {
                Copy-Item -LiteralPath $backupKitchen -Destination $targetKitchen -Recurse -Force
            }
            foreach ($dist in @(Get-ChildItem -LiteralPath $repairBackup -Directory -Filter "comfy_kitchen-*.dist-info" -ErrorAction SilentlyContinue)) {
                Copy-Item -LiteralPath $dist.FullName -Destination (Join-Path $sitePackages $dist.Name) -Recurse -Force
            }
        }
        throw
    }
}

function Install-Frontend {
    param([Parameter(Mandatory = $true)] [string]$Target)
    $frontendTarget = Join-Path $Target "payload\PRISM-H3-Console"
    $exe = Get-ChildItem -LiteralPath $frontendTarget -Filter "*.exe" -File -ErrorAction SilentlyContinue | Where-Object { $_.Name.StartsWith("PRISM H3", [StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1
    if ($null -ne $exe) {
        $version = (Get-Item -LiteralPath $exe.FullName).VersionInfo.FileVersion
        if ([string]$version -like ($script:FrontendVersion + "*")) { return }
    }
    Write-Host ("正在安装前端 {0}……" -f $script:FrontendVersion) -ForegroundColor Cyan
    $work = Join-Path $Target (".prism-h3-frontend-work\" + [guid]::NewGuid().ToString("N"))
    [IO.Directory]::CreateDirectory($work) | Out-Null
    Expand-Archive -LiteralPath $script:FrontendArchive -DestinationPath $work
    $expanded = Join-Path $work "PRISM-H3-Console"
    if (-not (Test-Path -LiteralPath $expanded -PathType Container)) {
        $expanded = $work
    }
    $expandedExe = Get-ChildItem -LiteralPath $expanded -Filter "*.exe" -File -ErrorAction SilentlyContinue | Where-Object { $_.Name.StartsWith("PRISM H3", [StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1
    if ($null -eq $expandedExe) { throw "Expanded frontend executable is missing." }
    if (Test-Path -LiteralPath $frontendTarget -PathType Container) {
        $backup = Join-Path $Target (".prism-h3-update-backup\frontend-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
        [IO.Directory]::CreateDirectory((Split-Path -Parent $backup)) | Out-Null
        Move-Item -LiteralPath $frontendTarget -Destination $backup
    }
    [IO.Directory]::CreateDirectory((Split-Path -Parent $frontendTarget)) | Out-Null
    Move-Item -LiteralPath $expanded -Destination $frontendTarget
}

function New-IntegrityEntry {
    param([Parameter(Mandatory = $true)] [string]$FilePath, [Parameter(Mandatory = $true)] [string]$RelativePath)
    $file = Get-Item -LiteralPath $FilePath
    return [pscustomobject][ordered]@{ relative_path = $RelativePath.Replace("/", "\"); size_bytes = [int64]$file.Length; sha256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash }
}

function Get-ApprovedLocalIntegrityOverrides {
    param([Parameter(Mandatory = $true)] [string]$Target)
    $approved = @{
        "payload\backend\ComfyUI-H3\ComfyUI\comfy\ldm\minimax\model.py" = @(
            [pscustomobject]@{ size_bytes = [int64]35466; sha256 = "3708A9333E74175CF7B9D7E18AF52AD37B765A7729F0B78C564ADC8DEA092057" }
        )
    }
    $overrides = New-Object System.Collections.Generic.List[object]
    foreach ($relative in $approved.Keys) {
        $path = Join-Path $Target $relative
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { continue }
        $item = Get-Item -LiteralPath $path
        $candidates = @($approved[$relative] | Where-Object { [int64]$_.size_bytes -eq [int64]$item.Length })
        if ($candidates.Count -eq 0) { continue }
        $actualHash = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash
        if (@($candidates | Where-Object { [string]$_.sha256 -eq $actualHash }).Count -eq 1) {
            $overrides.Add([pscustomobject][ordered]@{ relative_path = $relative; size_bytes = [int64]$item.Length; sha256 = $actualHash })
        }
    }
    return @($overrides.ToArray())
}

function Get-ComponentManifestIntegrityEntries {
    param(
        [Parameter(Mandatory = $true)] [string]$Target,
        [Parameter(Mandatory = $true)] [string]$ManifestPath
    )
    $manifest = Read-Json $ManifestPath
    $filesProperty = $manifest.PSObject.Properties["files"]
    if ($null -ne $filesProperty -and $null -ne $filesProperty.Value) {
        return @($filesProperty.Value)
    }

    $targetProperty = $manifest.PSObject.Properties["target"]
    $relativeTarget = if ($null -eq $targetProperty) { "" } else { ([string]$targetProperty.Value).Replace("/", "\") }
    if ([string]::IsNullOrWhiteSpace($relativeTarget) -or -not $relativeTarget.StartsWith("payload\", [StringComparison]::OrdinalIgnoreCase)) {
        throw "Component manifest has neither a files list nor a safe payload target: $ManifestPath"
    }

    $targetRoot = [IO.Path]::GetFullPath($Target).TrimEnd("\")
    $installedTarget = [IO.Path]::GetFullPath((Join-Path $targetRoot $relativeTarget)).TrimEnd("\")
    if (-not $installedTarget.StartsWith($targetRoot + "\", [StringComparison]::OrdinalIgnoreCase)) {
        throw "Component manifest target escapes the package root: $ManifestPath"
    }
    if (-not (Test-Path -LiteralPath $installedTarget -PathType Container)) {
        throw "Component manifest target is missing: $relativeTarget"
    }

    $rebuilt = @(Get-ChildItem -LiteralPath $installedTarget -Recurse -File -Force | Sort-Object FullName | ForEach-Object {
        $relative = $_.FullName.Substring($targetRoot.Length + 1).Replace("/", "\")
        New-IntegrityEntry -FilePath $_.FullName -RelativePath $relative
    })
    if ($rebuilt.Count -eq 0) {
        throw "Component manifest target contains no files: $relativeTarget"
    }
    return $rebuilt
}

function Get-SelectedComponentSupersededRoots {
    param(
        [Parameter(Mandatory = $true)] [string]$Target,
        [Parameter(Mandatory = $true)] [object[]]$SelectedComponents
    )
    $targetRoot = [IO.Path]::GetFullPath($Target).TrimEnd("\")
    $roots = New-Object System.Collections.Generic.List[string]
    foreach ($component in $SelectedComponents) {
        $manifestPath = Join-Path $Target (".prism-h3-components\" + [string]$component.id + ".manifest.json")
        if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { continue }
        $manifest = Read-Json $manifestPath
        $supersedesProperty = $manifest.PSObject.Properties["supersedes"]
        if ($null -eq $supersedesProperty -or $null -eq $supersedesProperty.Value) { continue }
        foreach ($value in @($supersedesProperty.Value)) {
            $relative = ([string]$value).Replace("/", "\").TrimEnd("\")
            if ([string]::IsNullOrWhiteSpace($relative)) { continue }
            if (-not $relative.StartsWith("payload\", [StringComparison]::OrdinalIgnoreCase)) {
                throw "Component supersedes path is outside payload: $manifestPath"
            }
            $resolved = [IO.Path]::GetFullPath((Join-Path $targetRoot $relative)).TrimEnd("\")
            if (-not $resolved.StartsWith($targetRoot + "\", [StringComparison]::OrdinalIgnoreCase)) {
                throw "Component supersedes path escapes the package root: $manifestPath"
            }
            $roots.Add($relative)
        }
    }
    return @($roots | Sort-Object -Unique)
}

function Test-IsSupersededBySelectedComponent {
    param(
        [Parameter(Mandatory = $true)] [string]$RelativePath,
        [string[]]$SupersededRoots = @()
    )
    $normalized = $RelativePath.Replace("/", "\")
    foreach ($root in @($SupersededRoots)) {
        $normalizedRoot = ([string]$root).Replace("/", "\").TrimEnd("\")
        if ($normalized.Equals($normalizedRoot, [StringComparison]::OrdinalIgnoreCase) -or
            $normalized.StartsWith($normalizedRoot + "\", [StringComparison]::OrdinalIgnoreCase)) {
            return $true
        }
    }
    return $false
}

function Write-PackageMetadata {
    param([Parameter(Mandatory = $true)] [string]$Target, [Parameter(Mandatory = $true)] [string]$Bundle, [Parameter(Mandatory = $true)] [string]$RuntimeProfile, [Parameter(Mandatory = $true)] [object[]]$SelectedComponents, [Parameter(Mandatory = $true)] [object]$Facts)
    $profilePath = Join-Path $Target "payload\package.profile.json"
    $runtimeProfilePath = Join-Path $Target "payload\backend\ComfyUI-H3\prism-h3-backend-profile.json"
    [IO.Directory]::CreateDirectory((Split-Path -Parent $profilePath)) | Out-Null
    $frontendRoot = Join-Path $Target "payload\PRISM-H3-Console"
    $frontendExe = Get-ChildItem -LiteralPath $frontendRoot -Filter "*.exe" -File | Where-Object { $_.Name.StartsWith("PRISM H3", [StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1
    if ($null -eq $frontendExe) { throw "Frontend executable is missing while writing package metadata." }
    Write-Json -Path $profilePath -Value ([pscustomobject][ordered]@{
        schema_version = 1
        product = "PRISM H3 Unified"
        bundle_key = $Bundle
        bundle_id = $(if ($Bundle -eq "8gb_lite") { "H3-8GB-LITE" } else { "H3-12GBPLUS-FULL" })
        package_status = "delivery_candidate"
        frontend_version = "0.4.30"
        recommended_runtime_profile = $RuntimeProfile
        backend_launcher = "backend\ComfyUI-H3\run_h3_conservative.bat"
        frontend_executable = "PRISM-H3-Console\" + $frontendExe.Name
        installed_components = @($SelectedComponents | ForEach-Object { [string]$_.id })
        rtx_runtime_included = @($SelectedComponents | Where-Object { [string]$_.id -eq "rtx-super-resolution" }).Count -gt 0
    })
    Write-Json -Path $runtimeProfilePath -Value ([pscustomobject][ordered]@{
        schema_version = 1
        runtime_profile = $RuntimeProfile
        selected_at = [DateTimeOffset]::Now.ToString("o")
        selected_by = [string]$script:Catalog.catalog_id
        ram_gib = [double]$Facts.ram_gib
        vram_gib = [double]$Facts.vram_gib
    })

    $entries = New-Object System.Collections.Generic.List[object]
    $supersededRoots = @(Get-SelectedComponentSupersededRoots -Target $Target -SelectedComponents $SelectedComponents)
    foreach ($component in $SelectedComponents) {
        $manifestPath = Join-Path $Target (".prism-h3-components\" + [string]$component.id + ".manifest.json")
        if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { continue }
        foreach ($entry in @(Get-ComponentManifestIntegrityEntries -Target $Target -ManifestPath $manifestPath)) {
            $hash = [string]$entry.sha256
            if ($hash -notmatch '^[A-Fa-f0-9]{64}$') { continue }
            $entries.Add([pscustomobject][ordered]@{ relative_path = [string]$entry.relative_path; size_bytes = [int64]$entry.size_bytes; sha256 = $hash.ToUpperInvariant() })
        }
    }
    # A separately delivered TE-Speed update applies one approved, hash-locked
    # patch to the MiniMax H3 core after the long-term component receipt is
    # written. Accept only that exact patched file as a later local overlay;
    # unknown modifications remain blocked by final package validation.
    foreach ($approvedOverlay in @(Get-ApprovedLocalIntegrityOverrides -Target $Target)) {
        $entries.Add($approvedOverlay)
    }
    foreach ($critical in @("payload\backend\ComfyUI-H3\python_embeded\python.exe", "payload\backend\ComfyUI-H3\ComfyUI\main.py")) {
        $path = Join-Path $Target $critical
        $entries.Add((New-IntegrityEntry -FilePath $path -RelativePath $critical))
    }
    foreach ($file in @(Get-ChildItem -LiteralPath $frontendRoot -Recurse -File -Force)) {
        $relative = "payload\PRISM-H3-Console\" + $file.FullName.Substring($frontendRoot.Length).TrimStart("\")
        $entries.Add((New-IntegrityEntry -FilePath $file.FullName -RelativePath $relative))
    }
    $entries.Add((New-IntegrityEntry -FilePath $profilePath -RelativePath "payload\package.profile.json"))
    $entries.Add((New-IntegrityEntry -FilePath $runtimeProfilePath -RelativePath "payload\backend\ComfyUI-H3\prism-h3-backend-profile.json"))
    # Components are installed in catalog order and later overlay components may
    # intentionally replace files owned by an earlier runtime or node bundle.
    # Keep the last claim for each normalized path so final validation checks the
    # file that is actually expected after all overlays have been applied.
    $sorted = @(Merge-IntegrityEntries -Entries ($entries.ToArray()) -SupersededRoots $supersededRoots)
    Write-Json -Path (Join-Path $Target "package.integrity.json") -Value ([pscustomobject][ordered]@{
        schema_version = 1
        bundle_key = $Bundle
        bundle_id = $(if ($Bundle -eq "8gb_lite") { "H3-8GB-LITE" } else { "H3-12GBPLUS-FULL" })
        catalog_id = [string]$script:Catalog.catalog_id
        generated_at = [DateTimeOffset]::Now.ToString("o")
        integrity_scope = "all_models_acceleration_frontend_and_critical_runtime_files"
        file_count = $sorted.Count
        total_bytes = [int64](($sorted | Measure-Object -Property size_bytes -Sum).Sum)
        files = $sorted
    }) -Depth 8
}

function Merge-IntegrityEntries {
    param(
        [Parameter(Mandatory = $true)] [object[]]$Entries,
        [string[]]$SupersededRoots = @()
    )
    $byPath = @{}
    foreach ($entry in $Entries) {
        $relative = [string]$entry.relative_path
        if ([string]::IsNullOrWhiteSpace($relative)) { continue }
        if (Test-IsMutableIntegrityPath -RelativePath $relative) { continue }
        if (Test-IsSupersededIntegrityPath -RelativePath $relative) { continue }
        if (Test-IsSupersededBySelectedComponent -RelativePath $relative -SupersededRoots $SupersededRoots) { continue }
        $key = $relative.Replace("/", "\").ToLowerInvariant()
        $byPath[$key] = $entry
    }
    return @($byPath.Values | Sort-Object { [string]$_.relative_path })
}

function Test-IsMutableIntegrityPath {
    param([Parameter(Mandatory = $true)] [string]$RelativePath)
    $normalized = $RelativePath.Replace("/", "\")
    if ($normalized -match '(?i)(^|\\)__pycache__(\\|$)') { return $true }
    if ($normalized -match '(?i)\.(pyc|pyo)$') { return $true }
    return $false
}

function Test-IsSupersededIntegrityPath {
    param([Parameter(Mandatory = $true)] [string]$RelativePath)
    $normalized = $RelativePath.Replace("/", "\")
    $isComfyKitchenDistInfo = $normalized -match '(?i)\\site-packages\\comfy_kitchen-[^\\]+\.dist-info(\\|$)'
    $isCurrentComfyKitchenDistInfo = $normalized -match '(?i)\\site-packages\\comfy_kitchen-0\.2\.28\.dist-info(\\|$)'
    if ($isComfyKitchenDistInfo -and -not $isCurrentComfyKitchenDistInfo) { return $true }
    return $false
}

try {
    if (-not (Test-Path -LiteralPath $script:UiPath -PathType Leaf)) { throw "Installer UI resource is missing: $script:UiPath" }
    $script:Ui = Read-Json $script:UiPath
    $frontend = Resolve-FrontendArchive
    $script:FrontendArchive = [string]$frontend.path
    $script:FrontendVersion = [string]$frontend.version
    foreach ($required in @($script:SevenZip, $script:CatalogPath, $script:FrontendArchive, $script:InstallerRoot)) {
        if (-not (Test-Path -LiteralPath $required)) { throw "Installer payload is incomplete: $required" }
    }
    $script:Catalog = Read-Json $script:CatalogPath
    if (-not $NoUi) { Add-Type -AssemblyName System.Windows.Forms }

    $facts = Get-HardwareFacts
    $recommended = if ([double]$facts.vram_gib -ge 11) { "12gb" } else { "8gb" }
    $options = Show-Options -RecommendedPreset $recommended
    $resolvedPreset = if ([string]$options.preset -eq "auto") { $recommended } else { [string]$options.preset }
    $bundle = if ($resolvedPreset -eq "12gb") { "12gb_plus_full" } else { "8gb_lite" }
    $selected = @($script:Catalog.components | Where-Object {
        $component = $_
        if ([bool]$component.required -or
            ([string]$component.id -eq "acceleration-h3" -and [bool]$options.acceleration) -or
            ([string]$component.id -eq "rtx-super-resolution" -and [bool]$options.rtx_super_resolution) -or
            ([string]$component.id -eq "ref2va-native" -and [bool]$options.ref2va) -or
            ([string]$component.id -eq "herrgotts-h3-infinite-v121")) {
            return $true
        }
        return $false
    })

    $target = Resolve-InstallDirectory
    if ($target -match '[^\x00-\x7F]') { throw [string]$script:Ui.non_ascii }
    [IO.Directory]::CreateDirectory($target) | Out-Null
    $componentDirectory = Resolve-ComponentDirectory -SelectedComponents $selected -Target $target
    $pending = @($selected | Where-Object { -not (Test-ComponentInstalled -Component $_ -Target $target) })
    $isInPlaceUpdate = $pending.Count -lt $selected.Count
    $reserveBytes = if ($pending.Count -eq $selected.Count) { 10GB } else { 2GB }
    $pendingBytes = if ($pending.Count -gt 0) { [int64](($pending | Measure-Object -Property installed_bytes -Sum).Sum) } else { [int64]0 }
    $requiredBytes = $pendingBytes + $reserveBytes
    $drive = Get-PSDrive -Name ([IO.Path]::GetPathRoot($target).TrimEnd(":\"))
    if ([int64]$drive.Free -lt $requiredBytes) { throw "Insufficient destination disk space. Required free bytes: $requiredBytes" }

    if (-not $SkipHardwareCheck) {
        $preflight = Join-Path $script:InstallerRoot "PRISM-H3-Preflight.ps1"
        $preflightArgs = @("-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $preflight, "-Bundle", $bundle, "-PackageRoot", $script:Root, "-InstallRoot", $target, "-HardwareOnly", "-JsonOnly")
        if ($isInPlaceUpdate) { $preflightArgs += "-InPlace" }
        if (-not [string]::IsNullOrWhiteSpace($HardwareFactsPath)) { $preflightArgs += @("-FactsPath", [IO.Path]::GetFullPath($HardwareFactsPath)) }
        $preflightOutput = @(& $script:PowerShellExe @preflightArgs 2>&1 | ForEach-Object { [string]$_ })
        $preflightExit = $LASTEXITCODE
        if ($preflightExit -ne 0) {
            $diagnostics = $preflightOutput -join [Environment]::NewLine
            try {
                $preflightReport = $diagnostics | ConvertFrom-Json
                $summary = Convert-PreflightFailureSummary -Report $preflightReport
            } catch {
                $summary = [string]$script:Ui.preflight_unparseable
            }
            Show-PreflightFailure -Summary $summary -Diagnostics $diagnostics
            throw "PREFLIGHT_ALREADY_SHOWN"
        }
    }

    foreach ($component in $selected) { Install-Component -Component $component -Root $componentDirectory -Target $target }
    Install-Frontend -Target $target

    foreach ($file in @(Get-ChildItem -LiteralPath $script:InstallerRoot -File -Force)) {
        Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $target $file.Name) -Force
    }
    $launcherPath = Join-Path $target "payload\backend\ComfyUI-H3\run_h3_conservative.bat"
    $launcherText = "@echo off`r`nsetlocal`r`ncd /d `"%~dp0`"`r`nset `"TRITON_CACHE_DIR=%~dp0cache\triton`"`r`nif not exist `"%TRITON_CACHE_DIR%`" mkdir `"%TRITON_CACHE_DIR%`"`r`n.\python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --fast-disk --listen 127.0.0.1 --port 8188`r`n"
    [IO.File]::WriteAllText($launcherPath, $launcherText, [Text.Encoding]::ASCII)
    $runtimeProfile = if ($bundle -eq "8gb_lite") { "8gb_lite" } elseif ([double]$facts.ram_gib -gt 0 -and [double]$facts.ram_gib -lt 48) { "12gb_stable" } else { "12gb_standard" }
    Write-Host ([string]$script:Ui.shortcuts) -ForegroundColor Cyan
    Write-PackageMetadata -Target $target -Bundle $bundle -RuntimeProfile $runtimeProfile -SelectedComponents $selected -Facts $facts

    $engine = Join-Path $target "PRISM-H3-InstallEngine.ps1"
    $progress = Join-Path $env:TEMP ("prism-h3-unified-progress-" + [guid]::NewGuid().ToString("N") + ".json")
    $report = Join-Path $env:TEMP ("prism-h3-unified-report-" + [guid]::NewGuid().ToString("N") + ".json")
    $engineArgs = @("-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $engine, "-PackageRoot", $target, "-InstallRoot", (Join-Path $target "payload"), "-Mode", "Apply", "-IntegrityMode", "Fast", "-DeploymentMode", "InPlace", "-ShortcutMode", "User", "-ProgressPath", $progress, "-ReportPath", $report)
    if (-not [string]::IsNullOrWhiteSpace($ShortcutRoot)) { $engineArgs += @("-ShortcutRoot", [IO.Path]::GetFullPath($ShortcutRoot)) }
    & $script:PowerShellExe @engineArgs | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Shortcut and final package validation failed: $LASTEXITCODE" }

    Write-Json -Path (Join-Path $target "UNIFIED_INSTALL_RECEIPT_v14.json") -Value ([pscustomobject][ordered]@{
        schema_version = 1
        catalog_id = [string]$script:Catalog.catalog_id
        installed_at = [DateTimeOffset]::Now.ToString("o")
        bundle_key = $bundle
        runtime_profile = $runtimeProfile
        acceleration = [bool]$options.acceleration
        rtx_super_resolution = [bool]$options.rtx_super_resolution
        ref2va = [bool]$options.ref2va
        components = @($selected | ForEach-Object { [string]$_.id })
        physical_8gb_stability = "pending_target_machine_test"
    })
    $message = ([string]$script:Ui.success).Replace("{profile}", $runtimeProfile).Replace("{acceleration}", $(if ($options.acceleration) { [string]$script:Ui.installed } else { [string]$script:Ui.not_installed })).Replace("{rtx}", $(if ($options.rtx_super_resolution) { [string]$script:Ui.installed } else { [string]$script:Ui.not_installed })).Replace("{ref2va}", $(if ($options.ref2va) { [string]$script:Ui.installed } else { [string]$script:Ui.not_installed }))
    Show-Info $message
    exit 0
} catch {
    if ($_.Exception.Message -eq "INSTALL_CANCELLED") { exit 1 }
    if ($_.Exception.Message -eq "PREFLIGHT_ALREADY_SHOWN") { exit 2 }
    $uiVariable = Get-Variable -Name Ui -Scope Script -ErrorAction SilentlyContinue
    if ($null -eq $uiVariable -or $null -eq $uiVariable.Value) {
        [Console]::Error.WriteLine("Installer failed before UI resources loaded: " + $_.Exception.Message)
        exit 2
    }
    $message = ([string]$script:Ui.failed).Replace("{error}", $_.Exception.Message)
    Show-Info -Text $message -ErrorMessage
    exit 2
}
