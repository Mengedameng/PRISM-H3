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
    $requirements = Join-Path $full "payload\backend\ComfyUI-H3\ComfyUI\requirements.txt"
    if (-not (Test-Path -LiteralPath $python -PathType Leaf) -or -not (Test-Path -LiteralPath $requirements -PathType Leaf)) {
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
    if ([string]$manifest.repair_id -ne "PRISM-H3-COMFYUI-CORE-DEPS-V01") {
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

$packages = @(
    [pscustomobject]@{ dist = "comfyui-frontend-package"; version = "1.48.7"; package_dir = "comfyui_frontend_package"; dist_info = "comfyui_frontend_package-1.48.7.dist-info"; dist_pattern = "comfyui_frontend_package-*.dist-info" },
    [pscustomobject]@{ dist = "comfyui-workflow-templates"; version = "0.11.37"; package_dir = "comfyui_workflow_templates"; dist_info = "comfyui_workflow_templates-0.11.37.dist-info"; dist_pattern = "comfyui_workflow_templates-*.dist-info" },
    [pscustomobject]@{ dist = "comfyui-workflow-templates-core"; version = "0.3.302"; package_dir = "comfyui_workflow_templates_core"; dist_info = "comfyui_workflow_templates_core-0.3.302.dist-info"; dist_pattern = "comfyui_workflow_templates_core-*.dist-info" },
    [pscustomobject]@{ dist = "comfyui-workflow-templates-json"; version = "0.1.37"; package_dir = "comfyui_workflow_templates_json"; dist_info = "comfyui_workflow_templates_json-0.1.37.dist-info"; dist_pattern = "comfyui_workflow_templates_json-*.dist-info" },
    [pscustomobject]@{ dist = "comfyui-workflow-templates-media-assets-01"; version = "0.1.24"; package_dir = "comfyui_workflow_templates_media_assets_01"; dist_info = "comfyui_workflow_templates_media_assets_01-0.1.24.dist-info"; dist_pattern = "comfyui_workflow_templates_media_assets_01-*.dist-info" }
)

$packageRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$payloadRoot = Join-Path $packageRoot "payload"
$manifest = Assert-PayloadIntegrity -PackageRoot $packageRoot
$root = Resolve-PrismInstallRoot -RequestedRoot $InstallRoot
$backendRoot = Join-Path $root "payload\backend\ComfyUI-H3"
$sitePackages = Join-Path $backendRoot "python_embeded\Lib\site-packages"
$python = Join-Path $backendRoot "python_embeded\python.exe"

if (Test-BackendRunning -BackendRoot $backendRoot) {
    throw "检测到 PRISM H3 后端仍在运行。请先关闭控制台并确认生成队列已停止，再重新运行修复。"
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupRoot = Join-Path $root (".prism-h3-repair-backup\comfyui-core-deps-" + $timestamp)
$workRoot = Join-Path $root (".prism-h3-repair-work\" + [guid]::NewGuid().ToString("N"))
[IO.Directory]::CreateDirectory($backupRoot) | Out-Null
[IO.Directory]::CreateDirectory($workRoot) | Out-Null

foreach ($pkg in $packages) {
    Copy-Item -LiteralPath (Join-Path $payloadRoot $pkg.package_dir) -Destination (Join-Path $workRoot $pkg.package_dir) -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $payloadRoot $pkg.dist_info) -Destination (Join-Path $workRoot $pkg.dist_info) -Recurse -Force
}

$movedPackages = New-Object System.Collections.Generic.List[string]
$movedDistInfos = New-Object System.Collections.Generic.List[string]
$installedPackages = New-Object System.Collections.Generic.List[string]
$installedDistInfos = New-Object System.Collections.Generic.List[string]

try {
    foreach ($pkg in $packages) {
        $targetPackage = Join-Path $sitePackages $pkg.package_dir
        if (Test-Path -LiteralPath $targetPackage -PathType Container) {
            Move-Item -LiteralPath $targetPackage -Destination (Join-Path $backupRoot $pkg.package_dir)
            $movedPackages.Add($pkg.package_dir)
        }
        foreach ($dist in @(Get-ChildItem -LiteralPath $sitePackages -Directory -Filter $pkg.dist_pattern -ErrorAction SilentlyContinue)) {
            Move-Item -LiteralPath $dist.FullName -Destination (Join-Path $backupRoot $dist.Name)
            $movedDistInfos.Add($dist.Name)
        }

        Move-Item -LiteralPath (Join-Path $workRoot $pkg.package_dir) -Destination $targetPackage
        $installedPackages.Add($pkg.package_dir)
        $targetDistInfo = Join-Path $sitePackages $pkg.dist_info
        Move-Item -LiteralPath (Join-Path $workRoot $pkg.dist_info) -Destination $targetDistInfo
        $installedDistInfos.Add($pkg.dist_info)
    }

    $verification = @"
import importlib.metadata as metadata
expected = {
    'comfyui-frontend-package': '1.48.7',
    'comfyui-workflow-templates': '0.11.37',
    'comfyui-workflow-templates-core': '0.3.302',
    'comfyui-workflow-templates-json': '0.1.37',
    'comfyui-workflow-templates-media-assets-01': '0.1.24',
    'comfyui-workflow-templates-media-api': '0.3.84',
    'comfyui-workflow-templates-media-video': '0.3.101',
    'comfyui-workflow-templates-media-image': '0.3.160',
    'comfyui-workflow-templates-media-other': '0.3.229',
}
for name, version in expected.items():
    actual = metadata.version(name)
    assert actual == version, (name, actual, version)
import comfyui_frontend_package
import comfyui_workflow_templates
import comfyui_workflow_templates_core
import comfyui_workflow_templates_json
import comfyui_workflow_templates_media_assets_01
print('PRISM_H3_COMFYUI_CORE_DEPS_REPAIR_OK')
"@
    $verifyOutput = @(& $python -c $verification 2>&1 | ForEach-Object { [string]$_ })
    if ($LASTEXITCODE -ne 0 -or ($verifyOutput -join "`n") -notmatch "PRISM_H3_COMFYUI_CORE_DEPS_REPAIR_OK") {
        throw "目标环境自检失败：$($verifyOutput -join ' | ')"
    }

    $receiptRoot = Join-Path $root ".prism-h3-components"
    [IO.Directory]::CreateDirectory($receiptRoot) | Out-Null
    Write-Utf8Json -Path (Join-Path $receiptRoot "runtime-python-deps-comfyui-core-20260817.receipt.json") -Value ([pscustomobject][ordered]@{
        schema_version = 1
        repair_id = [string]$manifest.repair_id
        installed_at = [DateTimeOffset]::Now.ToString("o")
        install_root = $root
        previous_dist_info = @($movedDistInfos)
        backup_root = $backupRoot
        verification = "passed"
        versions = [pscustomobject][ordered]@{
            frontend = "1.48.7"
            workflow_templates = "0.11.37"
            workflow_templates_core = "0.3.302"
            workflow_templates_json = "0.1.37"
            workflow_templates_media_assets_01 = "0.1.24"
        }
    })

    Write-Host ""
    Write-Host "修复完成：ComfyUI 前端与工作流模板依赖已更新并通过自检。" -ForegroundColor Green
    Write-Host "现在可以重新启动 PRISM H3；先确认版本警告消失，再用原任务只提交一次验证。" -ForegroundColor Green
    Write-Host "备份位置：$backupRoot" -ForegroundColor DarkGray
} catch {
    foreach ($name in $installedPackages) {
        $target = Join-Path $sitePackages $name
        if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    }
    foreach ($name in $installedDistInfos) {
        $target = Join-Path $sitePackages $name
        if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    }
    foreach ($name in $movedPackages) {
        $backup = Join-Path $backupRoot $name
        if (Test-Path -LiteralPath $backup) { Move-Item -LiteralPath $backup -Destination (Join-Path $sitePackages $name) }
    }
    foreach ($name in $movedDistInfos) {
        $backup = Join-Path $backupRoot $name
        if (Test-Path -LiteralPath $backup) { Move-Item -LiteralPath $backup -Destination (Join-Path $sitePackages $name) }
    }
    throw
} finally {
    if (Test-Path -LiteralPath $workRoot) { Remove-Item -LiteralPath $workRoot -Recurse -Force }
}
