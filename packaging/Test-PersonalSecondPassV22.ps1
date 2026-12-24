[CmdletBinding()]
param(
    [string]$Stage = "E:\ChatGPT\minimax\packaging\unified-v14-zero-stage\PRISM-H3_Unified-v14第0卷_2026-08-22_v22_个人自用二采完整候选",
    [string]$ComponentArchive = "E:\ChatGPT\minimax\packaging\personal-secondpass-v01\components\PRISM-H3_Unified-H3SecondPass-BF16_2026-08-22_personal-v01.7z",
    [string]$FixtureRoot = "E:\PRISM-V22-Personal-Test",
    [string]$ShortcutRoot = "E:\PRISM-V22-Personal-Test-Shortcuts",
    [switch]$AllProfilesRequired
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

function Write-Utf8Json {
    param([string]$Path, [object]$Value)
    [IO.File]::WriteAllText($Path, (($Value | ConvertTo-Json -Depth 10) + [Environment]::NewLine), (New-Object Text.UTF8Encoding($false)))
}

if (-not (Test-Path -LiteralPath $Stage -PathType Container)) { throw "Stage is missing: $Stage" }
if (-not (Test-Path -LiteralPath $ComponentArchive -PathType Leaf)) { throw "Component archive is missing: $ComponentArchive" }
if (Test-Path -LiteralPath $FixtureRoot) { throw "Refusing to overwrite fixture: $FixtureRoot" }
if (Test-Path -LiteralPath $ShortcutRoot) { throw "Refusing to overwrite shortcut fixture: $ShortcutRoot" }

$catalog = Get-Content -Raw -LiteralPath (Join-Path $Stage "COMPONENT_CATALOG.json") | ConvertFrom-Json
$secondPass = @($catalog.components | Where-Object { [string]$_.id -eq "h3-secondpass-bf16-personal-20260822" })
if ($secondPass.Count -ne 1) { throw "Personal second-pass component is absent or duplicated in catalog." }
$installerSource = Get-Content -Raw -LiteralPath (Join-Path $Stage "PRISM-H3-Unified-Install.ps1")
if ($AllProfilesRequired) {
    if (-not [bool]$secondPass[0].required -or -not [bool]$secondPass[0].default_8gb -or -not [bool]$secondPass[0].default_12gb) {
        throw "Personal second-pass component must be required for every profile."
    }
    if ($installerSource -match 'h3-secondpass-bf16-personal-20260822[^\r\n]+resolvedPreset') {
        throw "All-profile component must not retain a preset-specific installer condition."
    }
} else {
    if ([bool]$secondPass[0].default_8gb) { throw "Personal second-pass component must not be selected by the 8GB profile." }
    if (-not [bool]$secondPass[0].default_12gb) { throw "Personal second-pass component must be selected by the 12GB profile." }
    if ($installerSource -notmatch 'h3-secondpass-bf16-personal-20260822[^\r\n]+resolvedPreset -eq "12gb"') {
        throw "Installer has no explicit 12GB-only personal second-pass selection rule."
    }
}

$installRoot = Join-Path $FixtureRoot "install"
$componentRoot = Join-Path $FixtureRoot "components"
$stateRoot = Join-Path $installRoot ".prism-h3-components"
[IO.Directory]::CreateDirectory($componentRoot) | Out-Null
[IO.Directory]::CreateDirectory($ShortcutRoot) | Out-Null
[IO.Directory]::CreateDirectory($stateRoot) | Out-Null
[IO.Directory]::CreateDirectory((Join-Path $installRoot "payload\backend\ComfyUI-H3\python_embeded")) | Out-Null
[IO.Directory]::CreateDirectory((Join-Path $installRoot "payload\backend\ComfyUI-H3\ComfyUI")) | Out-Null
[IO.File]::WriteAllText((Join-Path $installRoot "payload\backend\ComfyUI-H3\python_embeded\python.exe"), "fixture", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $installRoot "payload\backend\ComfyUI-H3\ComfyUI\main.py"), "# fixture", [Text.Encoding]::ASCII)

$selectedWithoutSecondPass = @($catalog.components | Where-Object {
    [string]$_.id -ne "h3-secondpass-bf16-personal-20260822" -and
        ([bool]$_.required -or (-not $AllProfilesRequired -and [string]$_.id -eq "herrgotts-h3-infinite-v121"))
})
foreach ($component in $selectedWithoutSecondPass) {
    $signature = @($component.files | ForEach-Object { ([string]$_.name) + ":" + ([string]$_.sha256) }) -join "|"
    Write-Utf8Json -Path (Join-Path $stateRoot (([string]$component.id) + ".receipt.json")) -Value ([pscustomobject][ordered]@{
        schema_version = 1
        catalog_id = [string]$catalog.catalog_id
        component_id = [string]$component.id
        payload_id = [string]$component.payload_id
        component_signature = $signature
        installed_at = [DateTimeOffset]::Now.ToString("o")
        archive_files = @($component.files)
    })
}

Copy-Item -LiteralPath $ComponentArchive -Destination (Join-Path $componentRoot ([string]$secondPass[0].archive_first))
$factsPath = Join-Path $FixtureRoot "hardware-facts.json"
Write-Utf8Json -Path $factsPath -Value ([pscustomobject][ordered]@{ ram_gib = $(if ($AllProfilesRequired) { 16 } else { 64 }); vram_gib = $(if ($AllProfilesRequired) { 8 } else { 24 }) })

& (Join-Path $Stage "PRISM-H3-Unified-Install.ps1") -Preset $(if ($AllProfilesRequired) { "8gb" } else { "12gb" }) -Acceleration no -RtxSuperResolution no -Ref2VA no -ComponentRoot $componentRoot -InstallRoot $installRoot -NoUi -SkipHardwareCheck -HardwareFactsPath $factsPath -ShortcutRoot $ShortcutRoot
if ($LASTEXITCODE -ne 0) { throw "Personal second-pass installer returned exit code $LASTEXITCODE" }

$modelPath = Join-Path $installRoot "payload\backend\ComfyUI-H3\ComfyUI\models\latent_upscale_models\minimax_h3_latent_upscaler_3d_bf16.safetensors"
$nodePath = Join-Path $installRoot "payload\backend\ComfyUI-H3\ComfyUI\custom_nodes\Comfyui_Minimax_h3_latent_Upscaler\nodes\minimax_h3_latent_upscaler_3d.py"
$receiptPath = Join-Path $stateRoot "h3-secondpass-bf16-personal-20260822.receipt.json"
$profilePath = Join-Path $installRoot "payload\package.profile.json"
foreach ($requiredPath in @($modelPath, $nodePath, $receiptPath, $profilePath)) {
    if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) { throw "Expected installed file is missing: $requiredPath" }
}
if ((Get-Item -LiteralPath $modelPath).Length -ne 690592992) { throw "Installed BF16 model size mismatch." }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $modelPath).Hash -ne "4F57821F5837F32F7142B67D815606DBD7550F194E5C769F7D6C3F83B146A5E6") { throw "Installed BF16 model hash mismatch." }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $nodePath).Hash -ne "73A6CCC3619DFD352244E34295BF65FEC9A80E7F1DE92B5B46D0863B71F9BEE9") { throw "Installed 3D node hash mismatch." }
$profile = Get-Content -Raw -LiteralPath $profilePath | ConvertFrom-Json
if (@($profile.installed_components) -notcontains "h3-secondpass-bf16-personal-20260822") { throw "Installed profile did not record personal second-pass component." }

[pscustomobject][ordered]@{
    result = "passed"
    profile = [string]$profile.bundle_key
    component = "h3-secondpass-bf16-personal-20260822"
    model_bytes = (Get-Item -LiteralPath $modelPath).Length
    model_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $modelPath).Hash
    node_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $nodePath).Hash
    all_profiles_required = [bool]$secondPass[0].required -and [bool]$secondPass[0].default_8gb -and [bool]$secondPass[0].default_12gb
} | ConvertTo-Json -Depth 4
