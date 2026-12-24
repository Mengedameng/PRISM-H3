param(
    [Parameter(Mandatory = $true)]
    [string]$PromptPath,

    [Parameter(Mandatory = $true)]
    [string]$OutputDirectory,

    [string]$BaseName = "minimax_music_v26_output"
)

$ErrorActionPreference = "Stop"

if (-not $env:FAL_KEY) {
    throw "FAL_KEY is not available in the current process environment."
}

$resolvedPrompt = (Resolve-Path -LiteralPath $PromptPath).Path
$prompt = [IO.File]::ReadAllText($resolvedPrompt, [Text.UTF8Encoding]::new($false))
if ($prompt.Length -lt 10 -or $prompt.Length -gt 2000) {
    throw "Prompt length is $($prompt.Length); MiniMax Music 2.6 requires 10-2000 characters."
}

$outputRoot = [IO.Path]::GetFullPath($OutputDirectory)
[IO.Directory]::CreateDirectory($outputRoot) | Out-Null

$headers = @{
    Authorization = "Key $($env:FAL_KEY)"
    "Content-Type" = "application/json"
}

$body = @{
    prompt = $prompt
    lyrics = ""
    lyrics_optimizer = $false
    is_instrumental = $true
    audio_setting = @{
        sample_rate = 44100
        bitrate = 256000
        format = "mp3"
    }
} | ConvertTo-Json -Depth 8

$submitUri = "https://queue.fal.run/fal-ai/minimax-music/v2.6"
$submission = Invoke-RestMethod -Method Post -Uri $submitUri -Headers $headers -Body $body
if (-not $submission.request_id) {
    throw "The API did not return a request_id."
}

Write-Output "Submitted request: $($submission.request_id)"
$statusUri = if ($submission.status_url) { $submission.status_url } else { "$submitUri/requests/$($submission.request_id)/status" }
$resultUri = if ($submission.response_url) { $submission.response_url } else { "$submitUri/requests/$($submission.request_id)" }

do {
    Start-Sleep -Seconds 5
    $status = Invoke-RestMethod -Method Get -Uri $statusUri -Headers @{ Authorization = "Key $($env:FAL_KEY)" }
    Write-Output "Status: $($status.status)"
} while ($status.status -in @("IN_QUEUE", "IN_PROGRESS"))

if ($status.status -ne "COMPLETED") {
    $status | ConvertTo-Json -Depth 10
    throw "Generation did not complete successfully."
}

$result = Invoke-RestMethod -Method Get -Uri $resultUri -Headers @{ Authorization = "Key $($env:FAL_KEY)" }
$responsePath = Join-Path $outputRoot "$BaseName`_response.json"
[IO.File]::WriteAllText($responsePath, ($result | ConvertTo-Json -Depth 20), [Text.UTF8Encoding]::new($false))

$audioUrl = $result.audio.url
if (-not $audioUrl) {
    throw "The completed response did not contain audio.url. Response saved to $responsePath"
}

$audioPath = Join-Path $outputRoot "$BaseName`_original.mp3"
Invoke-WebRequest -Uri $audioUrl -OutFile $audioPath

Write-Output "Audio: $audioPath"
Write-Output "Response: $responsePath"
