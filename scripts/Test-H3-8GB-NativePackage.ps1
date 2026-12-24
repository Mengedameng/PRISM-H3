[CmdletBinding()]
param(
    [string]$PackageRoot = "",
    [ValidateSet("native", "gguf")]
    [string]$RuntimeKind = "native",
    [int]$Port = 8196,
    [int]$StartupTimeoutSeconds = 600,
    [int]$GenerationTimeoutSeconds = 7200
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Write-Status {
    param([string]$Message)
    Write-Host ("[{0:yyyy-MM-dd HH:mm:ss}] {1}" -f (Get-Date), $Message)
}

function Assert-ContainsLiteral {
    param(
        [string]$Text,
        [string]$Value,
        [string]$Label
    )
    if ($Text.IndexOf($Value, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) {
        throw "Missing $Label in ComfyUI object_info: $Value"
    }
}

if ([string]::IsNullOrWhiteSpace($PackageRoot)) {
    $packageFilter = if ($RuntimeKind -eq "gguf") { "PRISM-H3_8GB-Lite_2026-08-08_v01_*" } else { "PRISM-H3_8GB-Lite-NativeOffload_*" }
    $packageCandidates = @(
        Get-ChildItem -LiteralPath "D:\PRISM-H3-8GB-work" -Directory -Filter $packageFilter |
            Sort-Object LastWriteTime -Descending
    )
    if ($packageCandidates.Count -ne 1) {
        throw "Expected exactly one staged $RuntimeKind package, found $($packageCandidates.Count)"
    }
    $PackageRoot = $packageCandidates[0].FullName
}

$backendRoot = Join-Path $PackageRoot "payload\backend\ComfyUI-H3"
$pythonExe = Join-Path $backendRoot "python_embeded\python.exe"
$comfyRoot = Join-Path $backendRoot "ComfyUI"
$mainPy = Join-Path $comfyRoot "main.py"
$validationRoot = "D:\PRISM-H3-8GB-work\validation-$RuntimeKind"
$validationUserRoot = Join-Path $validationRoot "runtime-user"
$validationOutputRoot = Join-Path $validationRoot "runtime-output"
$stdoutLog = Join-Path $validationRoot "backend.stdout.log"
$stderrLog = Join-Path $validationRoot "backend.stderr.log"
$resultPath = Join-Path $validationRoot "generation-result.json"
$objectInfoPath = Join-Path $validationRoot "object-info-summary.json"

foreach ($requiredPath in @($PackageRoot, $pythonExe, $mainPy)) {
    if (-not (Test-Path -LiteralPath $requiredPath)) {
        throw "Required package path does not exist: $requiredPath"
    }
}

New-Item -ItemType Directory -Path $validationRoot -Force | Out-Null
New-Item -ItemType Directory -Path $validationUserRoot -Force | Out-Null
New-Item -ItemType Directory -Path $validationOutputRoot -Force | Out-Null
Remove-Item -LiteralPath $stdoutLog, $stderrLog, $resultPath, $objectInfoPath -Force -ErrorAction SilentlyContinue

$listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($listener) {
    throw "Port $Port is already occupied by listening PID(s): $($listener.OwningProcess -join ', ')"
}

$arguments = @(
    "-s", "main.py",
    "--windows-standalone-build",
    "--fast-disk",
    "--listen", "127.0.0.1",
    "--port", $Port,
    "--user-directory", $validationUserRoot,
    "--output-directory", $validationOutputRoot,
    "--lowvram",
    "--disable-dynamic-vram",
    "--disable-pinned-memory",
    "--cache-none",
    "--reserve-vram", "1.5"
)

$backendProcess = $null
$baseUrl = "http://127.0.0.1:$Port"
$testStartedAt = Get-Date
$previousDontWriteBytecode = [Environment]::GetEnvironmentVariable("PYTHONDONTWRITEBYTECODE", "Process")

try {
    [Environment]::SetEnvironmentVariable("PYTHONDONTWRITEBYTECODE", "1", "Process")
    Write-Status "Starting isolated staged backend on port $Port"
    $backendProcess = Start-Process -FilePath $pythonExe -ArgumentList $arguments -WorkingDirectory $comfyRoot -WindowStyle Hidden -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog -PassThru
    Write-Status "Backend PID $($backendProcess.Id); logs: $validationRoot"

    $startupDeadline = (Get-Date).AddSeconds($StartupTimeoutSeconds)
    $objectInfo = $null
    while ((Get-Date) -lt $startupDeadline) {
        if ($backendProcess.HasExited) {
            $stderrTail = if (Test-Path -LiteralPath $stderrLog) { (Get-Content -LiteralPath $stderrLog -Tail 80) -join [Environment]::NewLine } else { "" }
            throw "Backend exited during startup with code $($backendProcess.ExitCode).`n$stderrTail"
        }
        try {
            $objectInfo = Invoke-RestMethod -Uri "$baseUrl/object_info" -Method Get -TimeoutSec 20
            break
        } catch {
            Start-Sleep -Seconds 3
        }
    }
    if ($null -eq $objectInfo) {
        throw "Backend did not become ready within $StartupTimeoutSeconds seconds"
    }

    $nodeNames = @($objectInfo.PSObject.Properties.Name)
    $loaderNodes = if ($RuntimeKind -eq "gguf") { @("UnetLoaderGGUF", "CLIPLoaderGGUF") } else { @("UNETLoader", "CLIPLoader") }
    $requiredNodes = @(
        "MiniMaxH3ImageToVideo",
        "VAELoader",
        "RandomNoise",
        "BasicScheduler",
        "BasicGuider",
        "KSamplerSelect",
        "SamplerCustomAdvanced",
        "VAEDecode",
        "VAEDecodeAudio",
        "CreateVideo",
        "SaveVideo"
    ) + $loaderNodes
    $missingNodes = @($requiredNodes | Where-Object { $_ -notin $nodeNames })
    if ($missingNodes.Count -gt 0) {
        throw "Missing required ComfyUI nodes: $($missingNodes -join ', ')"
    }

    $objectInfoJson = $objectInfo | ConvertTo-Json -Depth 100 -Compress
    $diffusionModel = if ($RuntimeKind -eq "gguf") { "MiniMax-H3-FL2VA-Q3_K_M.gguf" } else { "minimax_h3_fl2va_pruned_int8_convrot.safetensors" }
    $textEncoder = if ($RuntimeKind -eq "gguf") { "qwen3vl_32b_minimax_h3-Q4_K_M.gguf" } else { "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors" }
    $videoVae = "minimax_h3_video_vae_fp16.safetensors"
    $audioVae = "minimax_h3_audio_vae_fp32.safetensors"
    Assert-ContainsLiteral -Text $objectInfoJson -Value $diffusionModel -Label "diffusion model"
    Assert-ContainsLiteral -Text $objectInfoJson -Value $textEncoder -Label "text encoder"
    Assert-ContainsLiteral -Text $objectInfoJson -Value $videoVae -Label "video VAE"
    Assert-ContainsLiteral -Text $objectInfoJson -Value $audioVae -Label "audio VAE"

    [ordered]@{
        checked_at = (Get-Date).ToString("o")
        port = $Port
        backend_pid = $backendProcess.Id
        required_node_count = $requiredNodes.Count
        required_nodes = $requiredNodes
        models = @($diffusionModel, $textEncoder, $videoVae, $audioVae)
        status = "passed"
    } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $objectInfoPath -Encoding utf8
    Write-Status "Backend ready; all required H3 nodes and four model files are registered"

    $diffusionLoaderNode = if ($RuntimeKind -eq "gguf") {
        @{ inputs = @{ unet_name = $diffusionModel }; class_type = "UnetLoaderGGUF" }
    } else {
        @{ inputs = @{ unet_name = $diffusionModel; weight_dtype = "default" }; class_type = "UNETLoader" }
    }
    $textLoaderNode = if ($RuntimeKind -eq "gguf") {
        @{ inputs = @{ clip_name = $textEncoder; type = "wan" }; class_type = "CLIPLoaderGGUF" }
    } else {
        @{ inputs = @{ clip_name = $textEncoder; type = "minimax"; device = "default" }; class_type = "CLIPLoader" }
    }
    $outputPrefix = if ($RuntimeKind -eq "gguf") { "H3_8GB_GGUF_SMOKE_5STEP_1S" } else { "H3_8GB_NATIVE_OFFLOAD_SMOKE_5STEP_1S" }

    $workflow = [ordered]@{
        "2" = @{ inputs = @{ prompt = "A yellow rubber duck rests on a clean white table, locked camera."; width = 864; height = 480; length = 22; clip = @("8", 0); vae = @("9", 0) }; class_type = "MiniMaxH3ImageToVideo" }
        "3" = @{ inputs = @{ noise_seed = 123456789 }; class_type = "RandomNoise" }
        "4" = @{ inputs = @{ scheduler = "simple"; steps = 5; denoise = 1; model = @("5", 0) }; class_type = "BasicScheduler" }
        "5" = $diffusionLoaderNode
        "8" = $textLoaderNode
        "9" = @{ inputs = @{ vae_name = $videoVae }; class_type = "VAELoader" }
        "10" = @{ inputs = @{ vae_name = $audioVae }; class_type = "VAELoader" }
        "11" = @{ inputs = @{ model = @("5", 0); conditioning = @("2", 0) }; class_type = "BasicGuider" }
        "12" = @{ inputs = @{ sampler_name = "res_multistep" }; class_type = "KSamplerSelect" }
        "13" = @{ inputs = @{ noise = @("3", 0); guider = @("11", 0); sampler = @("12", 0); sigmas = @("4", 0); latent_image = @("2", 1) }; class_type = "SamplerCustomAdvanced" }
        "14" = @{ inputs = @{ samples = @("13", 0); vae = @("9", 0) }; class_type = "VAEDecode" }
        "15" = @{ inputs = @{ samples = @("13", 0); vae = @("10", 0) }; class_type = "VAEDecodeAudio" }
        "16" = @{ inputs = @{ fps = 24; bit_depth = 8; images = @("14", 0); audio = @("15", 0) }; class_type = "CreateVideo" }
        "17" = @{ inputs = @{ filename_prefix = "video/$outputPrefix"; format = "auto"; codec = "auto"; video = @("16", 0) }; class_type = "SaveVideo" }
    }

    $request = @{ prompt = $workflow; client_id = "h3-8gb-$RuntimeKind-validation" } | ConvertTo-Json -Depth 50 -Compress
    $response = Invoke-RestMethod -Uri "$baseUrl/prompt" -Method Post -ContentType "application/json" -Body $request -TimeoutSec 60
    if (-not $response.prompt_id) {
        $response | ConvertTo-Json -Depth 20 | Write-Host
        throw "ComfyUI did not return a prompt_id"
    }
    $promptId = [string]$response.prompt_id
    Write-Status "Generation submitted: prompt_id=$promptId (864x480, 22 frames, 5 steps)"

    $generationDeadline = (Get-Date).AddSeconds($GenerationTimeoutSeconds)
    $lastReport = Get-Date
    $historyEntry = $null
    while ((Get-Date) -lt $generationDeadline) {
        if ($backendProcess.HasExited) {
            $stderrTail = if (Test-Path -LiteralPath $stderrLog) { (Get-Content -LiteralPath $stderrLog -Tail 120) -join [Environment]::NewLine } else { "" }
            throw "Backend exited during generation with code $($backendProcess.ExitCode).`n$stderrTail"
        }

        $history = Invoke-RestMethod -Uri "$baseUrl/history/$promptId" -Method Get -TimeoutSec 30
        $historyProperty = $history.PSObject.Properties[$promptId]
        if ($null -ne $historyProperty) {
            $historyEntry = $historyProperty.Value
            break
        }

        if (((Get-Date) - $lastReport).TotalSeconds -ge 30) {
            $gpu = & nvidia-smi --query-gpu=memory.used,memory.free,utilization.gpu --format=csv,noheader,nounits 2>$null
            $queue = Invoke-RestMethod -Uri "$baseUrl/queue" -Method Get -TimeoutSec 15
            $running = @($queue.queue_running).Count
            $pending = @($queue.queue_pending).Count
            Write-Status "Generation running; queue running=$running pending=$pending; GPU used/free/util=$gpu"
            $lastReport = Get-Date
        }
        Start-Sleep -Seconds 3
    }

    if ($null -eq $historyEntry) {
        throw "Generation did not finish within $GenerationTimeoutSeconds seconds"
    }

    $historyJson = $historyEntry | ConvertTo-Json -Depth 100
    $historyJson | Set-Content -LiteralPath $resultPath -Encoding utf8
    if ($historyEntry.status.status_str -ne "success") {
        throw "Generation finished without success. History saved to $resultPath"
    }

    $outputVideoRoot = Join-Path $validationOutputRoot "video"
    $newVideos = @(
        Get-ChildItem -LiteralPath $outputVideoRoot -File -ErrorAction SilentlyContinue |
            Where-Object { $_.LastWriteTime -ge $testStartedAt.AddSeconds(-5) -and $_.Name -like "$outputPrefix*" } |
            Sort-Object LastWriteTime -Descending
    )
    if ($newVideos.Count -eq 0) {
        throw "Generation history reports success, but no smoke-test video was found under $outputVideoRoot"
    }

    $video = $newVideos[0]
    $hash = Get-FileHash -LiteralPath $video.FullName -Algorithm SHA256
    [ordered]@{
        status = "passed"
        prompt_id = $promptId
        started_at = $testStartedAt.ToString("o")
        completed_at = (Get-Date).ToString("o")
        elapsed_seconds = [math]::Round(((Get-Date) - $testStartedAt).TotalSeconds, 1)
        video_path = $video.FullName
        video_bytes = $video.Length
        video_sha256 = $hash.Hash.ToLowerInvariant()
        backend_arguments = $arguments
    } | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath (Join-Path $validationRoot "validation-summary.json") -Encoding utf8

    Write-Status "PASS: generated $($video.FullName) ($($video.Length) bytes, SHA256 $($hash.Hash.ToLowerInvariant()))"
} finally {
    if ($null -ne $backendProcess -and -not $backendProcess.HasExited) {
        Write-Status "Stopping isolated backend PID $($backendProcess.Id)"
        Stop-Process -Id $backendProcess.Id -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    [Environment]::SetEnvironmentVariable("PYTHONDONTWRITEBYTECODE", $previousDontWriteBytecode, "Process")
}
