[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PackageRoot
)

$ErrorActionPreference = "Stop"
$repoRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$proofRoot = Join-Path $repoRoot ("test-artifacts\comfy-desktop-h3-customer-package-v01-fixture-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
$fixture = Join-Path $proofRoot "fixture-package"
$installRoot = Join-Path $proofRoot "fixture-install"
$desktopData = Join-Path $proofRoot "desktop-data"
$source = Join-Path $proofRoot "component-source"

$directories = @(
    (Join-Path $fixture "01_长期复用组件_一般不用更新"),
    (Join-Path $fixture "02_本次新增组件"),
    (Join-Path $fixture "03_正式工作流"),
    (Join-Path $fixture "05_版本与SHA256"),
    (Join-Path $fixture "scripts"),
    (Join-Path $fixture "tools"),
    (Join-Path $source "payload\backend\ComfyUI-H3\python_embeded"),
    (Join-Path $source "payload\backend\ComfyUI-H3\ComfyUI")
)
foreach ($directory in $directories) { [IO.Directory]::CreateDirectory($directory) | Out-Null }

Copy-Item -LiteralPath (Join-Path $PackageRoot "scripts\install-h3-portable.ps1") -Destination (Join-Path $fixture "scripts\install-h3-portable.ps1")
Copy-Item -LiteralPath (Join-Path $PackageRoot "scripts\register-comfy-desktop.ps1") -Destination (Join-Path $fixture "scripts\register-comfy-desktop.ps1")
Copy-Item -LiteralPath (Join-Path $PackageRoot "tools\7za.exe") -Destination (Join-Path $fixture "tools\7za.exe")

[IO.File]::WriteAllText((Join-Path $source "payload\backend\ComfyUI-H3\python_embeded\python.exe"), "fixture-python")
[IO.File]::WriteAllText((Join-Path $source "payload\backend\ComfyUI-H3\ComfyUI\main.py"), 'print("fixture")')
$payloadManifest = [pscustomobject]@{ schema_version = 1; component_id = "fixture-core" }
[IO.File]::WriteAllText(
    (Join-Path $source "COMPONENT_PAYLOAD_MANIFEST.json"),
    (($payloadManifest | ConvertTo-Json) + [Environment]::NewLine),
    (New-Object Text.UTF8Encoding($false))
)

$archiveName = "01_fixture-core.7z"
$archivePath = Join-Path $fixture ("01_长期复用组件_一般不用更新\" + $archiveName)
Push-Location $source
try {
    & (Join-Path $fixture "tools\7za.exe") a $archivePath ".\*" "-mx=1" *>&1 |
        Out-File -LiteralPath (Join-Path $proofRoot "7za-create.log") -Encoding utf8
    if ($LASTEXITCODE -ne 0) { throw "fixture archive create failed: $LASTEXITCODE" }
} finally {
    Pop-Location
}

$archiveItem = Get-Item -LiteralPath $archivePath
$archiveHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
$catalog = [pscustomobject][ordered]@{
    schema_version = 1
    package_id = "COMFYUI-MINIMAX-H3-FIXTURE"
    source_catalog = "fixture"
    minimum_free_bytes = 0
    components = @([pscustomobject][ordered]@{
        id = "fixture-core"
        payload_id = "fixture-core"
        display_name = "Fixture Core"
        required = $true
        installed_bytes = 64
        archive_first = $archiveName
        install_by_default = $true
        required_for_three_workflows = $true
        files = @([pscustomobject][ordered]@{
            name = $archiveName
            aliases = @("99_fixture-core.7z")
            bytes = [int64]$archiveItem.Length
            sha256 = $archiveHash
        })
    })
}
[IO.File]::WriteAllText(
    (Join-Path $fixture "05_版本与SHA256\COMPONENT_CATALOG.json"),
    (($catalog | ConvertTo-Json -Depth 20) + [Environment]::NewLine),
    (New-Object Text.UTF8Encoding($false))
)

$newSpecs = @(
    @{ kind = "model"; package_path = "02_本次新增组件/fixture-ref2v.safetensors"; instance_path = "ComfyUI/models/loras/fixture-ref2v.safetensors"; content = "fixture-model" },
    @{ kind = "workflow"; package_path = "03_正式工作流/T2V.json"; instance_path = "ComfyUI/user/default/workflows/T2V.json"; content = "{}" },
    @{ kind = "workflow"; package_path = "03_正式工作流/I2V.json"; instance_path = "ComfyUI/user/default/workflows/I2V.json"; content = "{}" },
    @{ kind = "workflow"; package_path = "03_正式工作流/R2V.json"; instance_path = "ComfyUI/user/default/workflows/R2V.json"; content = "{}" }
)
$newFiles = @()
foreach ($spec in $newSpecs) {
    $path = Join-Path $fixture ($spec.package_path -replace "/", "\")
    [IO.Directory]::CreateDirectory((Split-Path -Parent $path)) | Out-Null
    [IO.File]::WriteAllText($path, $spec.content, (New-Object Text.UTF8Encoding($false)))
    $item = Get-Item -LiteralPath $path
    $newFiles += [pscustomobject][ordered]@{
        kind = $spec.kind
        package_path = $spec.package_path
        instance_path = $spec.instance_path
        bytes = [int64]$item.Length
        sha256 = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
    }
}
$newManifest = [pscustomobject]@{ schema_version = 1; package_id = "COMFYUI-MINIMAX-H3-FIXTURE"; files = $newFiles }
[IO.File]::WriteAllText(
    (Join-Path $fixture "05_版本与SHA256\NEW_FILES.json"),
    (($newManifest | ConvertTo-Json -Depth 10) + [Environment]::NewLine),
    (New-Object Text.UTF8Encoding($false))
)

$ps5 = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$installLog = Join-Path $proofRoot "install-fixture.log"
& $ps5 -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $fixture "scripts\install-h3-portable.ps1") -InstallRoot $installRoot -NoPrompt *>&1 |
    Out-File -LiteralPath $installLog -Encoding utf8
if ($LASTEXITCODE -ne 0) { throw "fixture install failed: $LASTEXITCODE; see $installLog" }

$h3Root = Join-Path $installRoot "H3-Portable"
$registrationLog = Join-Path $proofRoot "desktop-registration-fixture.log"
& $ps5 -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $fixture "scripts\register-comfy-desktop.ps1") -H3Root $h3Root -DesktopDataRoot $desktopData -SetDefault *>&1 |
    Out-File -LiteralPath $registrationLog -Encoding utf8
if ($LASTEXITCODE -ne 0) { throw "fixture registration failed: $LASTEXITCODE; see $registrationLog" }

$expectedFiles = @(
    (Join-Path $h3Root "python_embeded\python.exe"),
    (Join-Path $h3Root "ComfyUI\main.py"),
    (Join-Path $h3Root "ComfyUI\models\loras\fixture-ref2v.safetensors"),
    (Join-Path $h3Root "ComfyUI\user\default\workflows\T2V.json"),
    (Join-Path $h3Root "ComfyUI\user\default\workflows\I2V.json"),
    (Join-Path $h3Root "ComfyUI\user\default\workflows\R2V.json"),
    (Join-Path $h3Root "H3_PACKAGE_INFO.json"),
    (Join-Path $desktopData "installations.json"),
    (Join-Path $desktopData "settings.json"),
    (Join-Path $desktopData "last-session.json")
)
$missing = @($expectedFiles | Where-Object { -not (Test-Path -LiteralPath $_ -PathType Leaf) })
if ($missing.Count -gt 0) { throw "fixture missing outputs: $($missing -join '; ')" }

$installations = @(Get-Content -LiteralPath (Join-Path $desktopData "installations.json") -Raw -Encoding UTF8 | ConvertFrom-Json)
$settings = Get-Content -LiteralPath (Join-Path $desktopData "settings.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$lastSession = Get-Content -LiteralPath (Join-Path $desktopData "last-session.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if ($installations.Count -ne 1 -or $installations[0].installPath -ne $h3Root) { throw "fixture installations.json invalid" }
if ($settings.autoLaunchOnStartup -ne $installations[0].id) { throw "fixture settings.json invalid" }
if ($lastSession.installationId -ne $installations[0].id) { throw "fixture last-session.json invalid" }

$summary = @(
    "RESULT=PASS",
    "ARCHIVE_SHA256=$archiveHash",
    "H3_ROOT=$h3Root",
    "INSTALLATION_ID=$($installations[0].id)",
    "WORKFLOWS=3",
    "GENERATION_SUBMITTED=NO"
)
[IO.File]::WriteAllLines((Join-Path $proofRoot "RESULT.txt"), $summary, (New-Object Text.UTF8Encoding($false)))
$summary
