[CmdletBinding()]
param(
    [string]$InstallRoot,
    [switch]$NoUi
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

function Read-JsonFile {
    param([Parameter(Mandatory = $true)] [string]$Path)
    return (Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json)
}

function Write-Utf8Json {
    param([Parameter(Mandatory = $true)] [string]$Path, [Parameter(Mandatory = $true)] [object]$Value)
    $json = ($Value | ConvertTo-Json -Depth 8) + [Environment]::NewLine
    [IO.File]::WriteAllText($Path, $json, (New-Object Text.UTF8Encoding($false)))
}

function Resolve-PrismInstallRoot {
    param([string]$RequestedRoot)

    $candidate = $RequestedRoot
    if ([string]::IsNullOrWhiteSpace($candidate)) {
        $known = @(
            @("E:\PRISM", "D:\PRISM", "C:\PRISM") | Where-Object {
                Test-Path -LiteralPath (Join-Path $_ "payload\backend\ComfyUI-H3\python_embeded\python.exe") -PathType Leaf
            }
        )
        if ($known.Count -eq 1) {
            $candidate = $known[0]
        } elseif (-not $NoUi) {
            Add-Type -AssemblyName System.Windows.Forms
            $picker = New-Object System.Windows.Forms.FolderBrowserDialog
            $picker.Description = "请选择 PRISM H3 的安装目录（其中应包含 payload 文件夹）"
            $picker.ShowNewFolderButton = $false
            if ($picker.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {
                throw "未选择安装目录，修复已取消。"
            }
            $candidate = $picker.SelectedPath
        } else {
            throw "未提供 InstallRoot，且没有唯一识别到 E:\PRISM、D:\PRISM 或 C:\PRISM。"
        }
    }

    $full = [IO.Path]::GetFullPath($candidate).TrimEnd("\")
    if ((Split-Path -Leaf $full) -ieq "ComfyUI-H3" -and (Split-Path -Leaf (Split-Path -Parent $full)) -ieq "backend") {
        $full = [IO.Path]::GetFullPath((Join-Path $full "..\..\.." )).TrimEnd("\")
    }
    $python = Join-Path $full "payload\backend\ComfyUI-H3\python_embeded\python.exe"
    $quantOps = Join-Path $full "payload\backend\ComfyUI-H3\ComfyUI\comfy\quant_ops.py"
    if (-not (Test-Path -LiteralPath $python -PathType Leaf) -or -not (Test-Path -LiteralPath $quantOps -PathType Leaf)) {
        throw "所选目录不是完整的 PRISM H3 Unified 安装目录：$full"
    }
    return $full
}

function Assert-PayloadIntegrity {
    param([Parameter(Mandatory = $true)] [string]$PackageRoot)
    $manifestPath = Join-Path $PackageRoot "REPAIR_MANIFEST.json"
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
        throw "修复清单缺失：REPAIR_MANIFEST.json"
    }
    $manifest = Read-JsonFile $manifestPath
    if ([string]$manifest.repair_id -ne "PRISM-H3-COMFY-KITCHEN-0.2.28-V02") {
        throw "修复包身份不匹配。"
    }
    foreach ($entry in @($manifest.files)) {
        $path = Join-Path $PackageRoot ([string]$entry.relative_path)
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "修复文件缺失：$($entry.relative_path)" }
        $item = Get-Item -LiteralPath $path
        if ([int64]$item.Length -ne [int64]$entry.size_bytes) { throw "修复文件大小不一致：$($entry.relative_path)" }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne [string]$entry.sha256) {
            throw "修复文件 SHA-256 不一致：$($entry.relative_path)"
        }
    }
    return $manifest
}

function Test-BackendRunning {
    param([Parameter(Mandatory = $true)] [string]$BackendRoot)
    $backendPrefix = [IO.Path]::GetFullPath($BackendRoot).TrimEnd("\") + "\"
    foreach ($process in @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue)) {
        $path = [string]$process.ExecutablePath
        if (-not [string]::IsNullOrWhiteSpace($path) -and $path.StartsWith($backendPrefix, [StringComparison]::OrdinalIgnoreCase)) {
            return $true
        }
    }
    return $false
}

$packageRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$payloadRoot = Join-Path $packageRoot "payload"
$manifest = Assert-PayloadIntegrity -PackageRoot $packageRoot
$root = Resolve-PrismInstallRoot -RequestedRoot $InstallRoot
$backendRoot = Join-Path $root "payload\backend\ComfyUI-H3"
$sitePackages = Join-Path $backendRoot "python_embeded\Lib\site-packages"
$python = Join-Path $backendRoot "python_embeded\python.exe"
$comfyRoot = Join-Path $backendRoot "ComfyUI"

if (Test-BackendRunning -BackendRoot $backendRoot) {
    throw "检测到 PRISM H3 后端仍在运行。请先关闭控制台并确认生成队列已停止，再重新运行修复。"
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupRoot = Join-Path $root (".prism-h3-repair-backup\comfy-kitchen-" + $timestamp)
$workRoot = Join-Path $root (".prism-h3-repair-work\" + [guid]::NewGuid().ToString("N"))
[IO.Directory]::CreateDirectory($backupRoot) | Out-Null
[IO.Directory]::CreateDirectory($workRoot) | Out-Null

$targetPackage = Join-Path $sitePackages "comfy_kitchen"
$newPackage = Join-Path $payloadRoot "comfy_kitchen"
$newDistInfo = Join-Path $payloadRoot "comfy_kitchen-0.2.28.dist-info"
$stagedPackage = Join-Path $workRoot "comfy_kitchen"
$stagedDistInfo = Join-Path $workRoot "comfy_kitchen-0.2.28.dist-info"

Copy-Item -LiteralPath $newPackage -Destination $stagedPackage -Recurse -Force
Copy-Item -LiteralPath $newDistInfo -Destination $stagedDistInfo -Recurse -Force

$oldDistInfos = @(Get-ChildItem -LiteralPath $sitePackages -Directory -Filter "comfy_kitchen-*.dist-info" -ErrorAction SilentlyContinue)
$movedPackage = $false
$movedDistInfos = New-Object System.Collections.Generic.List[string]
$installedNewPackage = $false
$installedNewDistInfo = $false

try {
    if (Test-Path -LiteralPath $targetPackage -PathType Container) {
        Move-Item -LiteralPath $targetPackage -Destination (Join-Path $backupRoot "comfy_kitchen")
        $movedPackage = $true
    }
    foreach ($dist in $oldDistInfos) {
        Move-Item -LiteralPath $dist.FullName -Destination (Join-Path $backupRoot $dist.Name)
        $movedDistInfos.Add($dist.Name)
    }

    Move-Item -LiteralPath $stagedPackage -Destination $targetPackage
    $installedNewPackage = $true
    $targetDistInfo = Join-Path $sitePackages "comfy_kitchen-0.2.28.dist-info"
    Move-Item -LiteralPath $stagedDistInfo -Destination $targetDistInfo
    $installedNewDistInfo = $true

    $escapedComfyRoot = $comfyRoot.Replace("'", "''")
    $verification = @"
import sys
import importlib.metadata as metadata
sys.path.insert(0, r'''$escapedComfyRoot''')
from comfy_kitchen.tensor import AsymW4A8Int8Layout, TensorWiseINT8Layout, get_layout_class
import comfy.quant_ops as quant_ops
layout = get_layout_class('TensorWiseINT8Layout')
assert metadata.version('comfy-kitchen') == '0.2.28'
assert quant_ops._CK_AVAILABLE is True
assert layout is not None and hasattr(layout, 'Params')
assert hasattr(AsymW4A8Int8Layout, 'Params')
print('PRISM_H3_COMFY_KITCHEN_REPAIR_OK version=0.2.28 int8_layout=ready asym_w4a8=ready')
"@
    $verifyOutput = @(& $python -c $verification 2>&1 | ForEach-Object { [string]$_ })
    if ($LASTEXITCODE -ne 0 -or ($verifyOutput -join "`n") -notmatch "PRISM_H3_COMFY_KITCHEN_REPAIR_OK") {
        throw "目标环境自检失败：$($verifyOutput -join ' | ')"
    }

    $receiptRoot = Join-Path $root ".prism-h3-components"
    [IO.Directory]::CreateDirectory($receiptRoot) | Out-Null
    Write-Utf8Json -Path (Join-Path $receiptRoot "runtime-python-deps-comfy-kitchen-028.receipt.json") -Value ([pscustomobject][ordered]@{
        schema_version = 1
        repair_id = [string]$manifest.repair_id
        installed_at = [DateTimeOffset]::Now.ToString("o")
        install_root = $root
        previous_dist_info = @($movedDistInfos)
        backup_root = $backupRoot
        verification = "passed"
        comfy_kitchen_version = "0.2.28"
    })

    Write-Host ""
    Write-Host "修复完成：comfy-kitchen 0.2.28 已安装，量化模型加载自检通过。" -ForegroundColor Green
    Write-Host "现在可以重新启动 PRISM H3；请先用原任务只提交一次验证。" -ForegroundColor Green
    Write-Host "备份位置：$backupRoot" -ForegroundColor DarkGray
} catch {
    if ($installedNewPackage -and (Test-Path -LiteralPath $targetPackage)) {
        Remove-Item -LiteralPath $targetPackage -Recurse -Force
    }
    $newTargetDistInfo = Join-Path $sitePackages "comfy_kitchen-0.2.28.dist-info"
    if ($installedNewDistInfo -and (Test-Path -LiteralPath $newTargetDistInfo)) {
        Remove-Item -LiteralPath $newTargetDistInfo -Recurse -Force
    }
    if ($movedPackage -and (Test-Path -LiteralPath (Join-Path $backupRoot "comfy_kitchen"))) {
        Move-Item -LiteralPath (Join-Path $backupRoot "comfy_kitchen") -Destination $targetPackage
    }
    foreach ($name in $movedDistInfos) {
        $backupDist = Join-Path $backupRoot $name
        if (Test-Path -LiteralPath $backupDist) {
            Move-Item -LiteralPath $backupDist -Destination (Join-Path $sitePackages $name)
        }
    }
    throw
} finally {
    if (Test-Path -LiteralPath $workRoot) {
        Remove-Item -LiteralPath $workRoot -Recurse -Force
    }
}
