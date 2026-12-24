[CmdletBinding()]
param(
    [ValidateSet("switch", "restore", "status")]
    [string]$Action = "status",

    [ValidateSet("fl2va", "ref2va")]
    [string]$Branch,

    [string]$ModelPath,
    [string]$BackendRoot,
    [string]$SettingsPath,
    [long]$MinimumModelBytes = 1GB,
    [switch]$SkipOfflineCheck
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Info([string]$Message) { Write-Host "[PRISM H3] $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "[OK] $Message" -ForegroundColor Green }

function Resolve-BackendRoot {
    param([string]$ExplicitRoot, [string]$ExplicitSettingsPath)

    if ($ExplicitRoot) {
        return (Resolve-Path -LiteralPath $ExplicitRoot).Path
    }

    $candidateSettings = $ExplicitSettingsPath
    if (-not $candidateSettings) {
        $candidateSettings = Join-Path $env:APPDATA "h3-local-console\settings.json"
    }

    if (Test-Path -LiteralPath $candidateSettings) {
        try {
            $settings = Get-Content -LiteralPath $candidateSettings -Raw -Encoding UTF8 | ConvertFrom-Json
            $selectedId = $settings.selectedBackendId
            $profiles = @($settings.backendProfiles)
            $selected = $profiles | Where-Object { $_.id -eq $selectedId } | Select-Object -First 1
            if (-not $selected) { $selected = $profiles | Select-Object -First 1 }
            if ($selected -and $selected.launcher) {
                $root = Split-Path -Parent ([string]$selected.launcher)
                if (Test-Path -LiteralPath (Join-Path $root "ComfyUI")) { return (Resolve-Path -LiteralPath $root).Path }
            }
        } catch {
            Write-Warning "Could not read frontend backend settings: $($_.Exception.Message)"
        }
    }

    $defaultRoot = "E:\AI\ComfyUI-H3"
    if (Test-Path -LiteralPath (Join-Path $defaultRoot "ComfyUI")) { return $defaultRoot }

    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.Description = "Select the PRISM H3 backend folder containing ComfyUI"
    if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {
        throw "No backend folder selected."
    }
    return (Resolve-Path -LiteralPath $dialog.SelectedPath).Path
}

function Assert-BackendOffline {
    param([string]$Url)
    if ($SkipOfflineCheck) { return }
    try {
        $queue = Invoke-RestMethod -Uri ($Url.TrimEnd("/") + "/queue") -Method Get -TimeoutSec 2
        $running = @($queue.queue_running).Count
        $pending = @($queue.queue_pending).Count
        if (($running + $pending) -gt 0) {
            throw "Backend queue is not empty (running=$running, pending=$pending). Stop safely after the queue finishes."
        }
        throw "Backend is still online. Use the frontend Safe Shutdown button before switching a main model."
    } catch {
        if ($_.Exception.Message -like "Backend queue is not empty*" -or $_.Exception.Message -like "Backend is still online*") { throw }
        Write-Info "Backend is offline; file operation can continue."
    }
}

function Select-ModelFile {
    param([string]$ExplicitPath)
    if ($ExplicitPath) { return (Resolve-Path -LiteralPath $ExplicitPath).Path }
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = "Select an H3 main-model safetensors file"
    $dialog.Filter = "Safetensors model (*.safetensors)|*.safetensors"
    $dialog.Multiselect = $false
    if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { throw "No model selected." }
    return $dialog.FileName
}

function Read-SafetensorsHeader {
    param([string]$Path)
    $stream = [System.IO.File]::OpenRead($Path)
    try {
        if ($stream.Length -lt 16) { throw "File is too small to be a safetensors checkpoint." }
        $lengthBytes = New-Object byte[] 8
        if ($stream.Read($lengthBytes, 0, 8) -ne 8) { throw "Cannot read safetensors header length." }
        $headerLength = [BitConverter]::ToInt64($lengthBytes, 0)
        if ($headerLength -le 2 -or $headerLength -gt 64MB -or ($headerLength + 8) -gt $stream.Length) {
            throw "Invalid safetensors header length: $headerLength"
        }
        $headerBytes = New-Object byte[] ([int]$headerLength)
        if ($stream.Read($headerBytes, 0, [int]$headerLength) -ne $headerLength) { throw "Cannot read complete safetensors header." }
        return ([Text.Encoding]::UTF8.GetString($headerBytes) | ConvertFrom-Json)
    } finally {
        $stream.Dispose()
    }
}

function Assert-H3Checkpoint {
    param([string]$Path, [string]$ExpectedBranch)
    $file = Get-Item -LiteralPath $Path
    if ($file.Extension -ne ".safetensors") { throw "Only .safetensors files are accepted." }
    if ($file.Length -lt $MinimumModelBytes) { throw "Model is smaller than the safety threshold ($MinimumModelBytes bytes)." }

    $header = Read-SafetensorsHeader -Path $Path
    $keys = @($header.PSObject.Properties.Name | Where-Object { $_ -ne "__metadata__" })
    $blockCount = @($keys | Where-Object { $_ -match '^blocks\.\d+\.' }).Count
    $hasVideoPatch = @($keys | Where-Object { $_ -like "video_patch_proj.*" }).Count -gt 0
    $hasAudioPatch = @($keys | Where-Object { $_ -like "audio_patch_proj.*" }).Count -gt 0
    $looksLikeLora = @($keys | Where-Object { $_ -match '(?i)(^|\.)(lora_(up|down)|lora_[ab]|dora_scale)(\.|$)' }).Count -gt 0
    if ($looksLikeLora) { throw "The selected file looks like a LoRA, not an H3 main model." }
    if ($blockCount -lt 8 -or -not $hasVideoPatch -or -not $hasAudioPatch) {
        throw "The selected file does not expose the expected H3 main-model tensor structure."
    }

    $metadataProperty = $header.PSObject.Properties["__metadata__"]
    $metadataText = ""
    if ($null -ne $metadataProperty) { $metadataText = ($metadataProperty.Value | ConvertTo-Json -Compress -Depth 8) }
    $identity = (($file.Name + " " + $metadataText).ToLowerInvariant())
    $opposite = if ($ExpectedBranch -eq "fl2va") { "ref2va" } else { "fl2va" }
    if ($identity -notmatch [regex]::Escape($ExpectedBranch)) {
        throw "Filename or metadata must identify the selected branch: $ExpectedBranch."
    }
    if ($identity -match [regex]::Escape($opposite)) {
        throw "The selected file also identifies the opposite branch: $opposite."
    }
}

function Get-BranchModels {
    param([string]$Directory, [string]$ModelBranch)
    return @(Get-ChildItem -LiteralPath $Directory -File -Filter "*.safetensors" | Where-Object {
        $name = $_.Name.ToLowerInvariant()
        $name.Contains($ModelBranch) -and ($name.Contains("h3") -or $name.Contains("minimax"))
    })
}

function Get-SafeFileStem {
    param([string]$Name)
    $stem = [IO.Path]::GetFileNameWithoutExtension($Name)
    $stem = [regex]::Replace($stem, '[^A-Za-z0-9._-]+', '_').Trim('_')
    if ($stem.Length -gt 70) { $stem = $stem.Substring(0, 70) }
    if (-not $stem) { $stem = "custom" }
    return $stem
}

function Get-LatestActiveTransaction {
    param([string]$BackupBranchRoot)
    if (-not (Test-Path -LiteralPath $BackupBranchRoot)) { return $null }
    foreach ($file in @(Get-ChildItem -LiteralPath $BackupBranchRoot -Filter "transaction.json" -File -Recurse | Sort-Object LastWriteTimeUtc -Descending)) {
        try {
            $transaction = Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($transaction.state -eq "active") { return [pscustomobject]@{ File = $file; Data = $transaction } }
        } catch { Write-Warning "Ignoring unreadable transaction: $($file.FullName)" }
    }
    return $null
}

function Save-Json {
    param([object]$Value, [string]$Path)
    $Value | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $Path -Encoding UTF8
}

function Get-Sha256 {
    param([string]$Path)
    $stream = [System.IO.File]::OpenRead($Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        return ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace("-", "").ToLowerInvariant()
    } finally {
        $sha.Dispose()
        $stream.Dispose()
    }
}

function Switch-MainModel {
    param([string]$ModelDirectory, [string]$BackupRoot, [string]$ModelBranch, [string]$SourcePath)
    Assert-H3Checkpoint -Path $SourcePath -ExpectedBranch $ModelBranch
    if ((Split-Path -Parent $SourcePath) -eq $ModelDirectory) {
        throw "Select a source file outside the active diffusion_models directory."
    }

    $source = Get-Item -LiteralPath $SourcePath
    $driveName = [IO.Path]::GetPathRoot($ModelDirectory)
    $drive = Get-PSDrive -Name $driveName.Substring(0, 1)
    if ($drive.Free -lt ($source.Length + 2GB)) { throw "Not enough free disk space for a verified copy and rollback data." }

    $hash = Get-Sha256 -Path $SourcePath
    $shortHash = $hash.Substring(0, 12)
    $safeStem = Get-SafeFileStem -Name $source.Name
    $activeName = "minimax_h3_${ModelBranch}_prism_user_${shortHash}_${safeStem}.safetensors"
    $activePath = Join-Path $ModelDirectory $activeName
    $transactionId = (Get-Date -Format "yyyyMMdd-HHmmss") + "-" + $shortHash
    $transactionRoot = Join-Path (Join-Path $BackupRoot $ModelBranch) $transactionId
    $previousRoot = Join-Path $transactionRoot "previous"
    New-Item -ItemType Directory -Path $previousRoot -Force | Out-Null

    $previous = @()
    $copied = $false
    try {
        foreach ($item in @(Get-BranchModels -Directory $ModelDirectory -ModelBranch $ModelBranch)) {
            $target = Join-Path $previousRoot $item.Name
            if (Test-Path -LiteralPath $target) { throw "Backup collision: $target" }
            Move-Item -LiteralPath $item.FullName -Destination $target
            $previous += [pscustomobject]@{ name = $item.Name; backupRelativePath = "previous/$($item.Name)" }
        }

        $partPath = $activePath + ".part"
        Copy-Item -LiteralPath $SourcePath -Destination $partPath
        $copyHash = Get-Sha256 -Path $partPath
        if ($copyHash -ne $hash) { throw "Copied model hash mismatch." }
        Move-Item -LiteralPath $partPath -Destination $activePath
        $copied = $true

        $transaction = [ordered]@{
            schemaVersion = 1
            state = "active"
            branch = $ModelBranch
            createdAt = (Get-Date).ToString("o")
            source = [ordered]@{ path = $SourcePath; name = $source.Name; bytes = $source.Length; sha256 = $hash }
            activeRelativePath = $activeName
            previousFiles = $previous
        }
        Save-Json -Value $transaction -Path (Join-Path $transactionRoot "transaction.json")
        Write-Ok "Switched $ModelBranch to $activeName"
        Write-Info "Rollback snapshot: $transactionRoot"
    } catch {
        if (Test-Path -LiteralPath ($activePath + ".part")) { Remove-Item -LiteralPath ($activePath + ".part") -Force }
        if ($copied -and (Test-Path -LiteralPath $activePath)) { Remove-Item -LiteralPath $activePath -Force }
        foreach ($entry in $previous) {
            $backup = Join-Path $transactionRoot ([string]$entry.backupRelativePath)
            if (Test-Path -LiteralPath $backup) { Move-Item -LiteralPath $backup -Destination (Join-Path $ModelDirectory ([string]$entry.name)) }
        }
        throw
    }
}

function Restore-MainModel {
    param([string]$ModelDirectory, [string]$BackupRoot, [string]$ModelBranch)
    $transactionInfo = Get-LatestActiveTransaction -BackupBranchRoot (Join-Path $BackupRoot $ModelBranch)
    if (-not $transactionInfo) { throw "No active rollback snapshot found for $ModelBranch." }
    $transaction = $transactionInfo.Data
    $transactionRoot = $transactionInfo.File.DirectoryName
    $activePath = Join-Path $ModelDirectory ([string]$transaction.activeRelativePath)
    $disabledRoot = Join-Path $transactionRoot "disabled-new-model"

    foreach ($entry in @($transaction.previousFiles)) {
        $backup = Join-Path $transactionRoot ([string]$entry.backupRelativePath)
        if (-not (Test-Path -LiteralPath $backup)) { throw "Rollback file is missing: $backup" }
        $destination = Join-Path $ModelDirectory ([string]$entry.name)
        if (Test-Path -LiteralPath $destination) { throw "Rollback destination already exists: $destination" }
    }

    if (Test-Path -LiteralPath $activePath) {
        New-Item -ItemType Directory -Path $disabledRoot -Force | Out-Null
        Move-Item -LiteralPath $activePath -Destination (Join-Path $disabledRoot ([IO.Path]::GetFileName($activePath)))
    }
    foreach ($entry in @($transaction.previousFiles)) {
        Move-Item -LiteralPath (Join-Path $transactionRoot ([string]$entry.backupRelativePath)) -Destination (Join-Path $ModelDirectory ([string]$entry.name))
    }
    $transaction.state = "restored"
    $transaction | Add-Member -NotePropertyName restoredAt -NotePropertyValue ((Get-Date).ToString("o")) -Force
    Save-Json -Value $transaction -Path $transactionInfo.File.FullName
    Write-Ok "Restored the previous $ModelBranch model set."
}

function Show-Status {
    param([string]$ModelDirectory)
    foreach ($modelBranch in @("fl2va", "ref2va")) {
        Write-Host ""
        Write-Host ($modelBranch.ToUpperInvariant() + ":") -ForegroundColor Yellow
        $models = @(Get-BranchModels -Directory $ModelDirectory -ModelBranch $modelBranch)
        if ($models.Count -eq 0) { Write-Host "  No recognized main model in diffusion_models."; continue }
        foreach ($model in $models) { Write-Host ("  {0}  ({1:N2} GiB)" -f $model.Name, ($model.Length / 1GB)) }
    }
}

try {
    $resolvedBackendRoot = Resolve-BackendRoot -ExplicitRoot $BackendRoot -ExplicitSettingsPath $SettingsPath
    $comfyRoot = Join-Path $resolvedBackendRoot "ComfyUI"
    $modelDirectory = Join-Path $comfyRoot "models\diffusion_models"
    if (-not (Test-Path -LiteralPath $modelDirectory)) { throw "diffusion_models was not found under: $comfyRoot" }
    $backupRoot = Join-Path $comfyRoot "models\PRISM_MODEL_PROFILES\backups"
    Write-Info "Backend: $resolvedBackendRoot"

    if ($Action -eq "status") { Show-Status -ModelDirectory $modelDirectory; exit 0 }
    if (-not $Branch) { throw "-Branch is required for switch or restore." }
    Assert-BackendOffline -Url "http://127.0.0.1:8188"

    if ($Action -eq "switch") {
        $source = Select-ModelFile -ExplicitPath $ModelPath
        Switch-MainModel -ModelDirectory $modelDirectory -BackupRoot $backupRoot -ModelBranch $Branch -SourcePath $source
    } else {
        Restore-MainModel -ModelDirectory $modelDirectory -BackupRoot $backupRoot -ModelBranch $Branch
    }
    exit 0
} catch {
    Write-Host "[ERROR] $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
