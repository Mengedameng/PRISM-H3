param(
  [string]$Python = "python",
  [string]$OutputDirectory = "dist"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$venv = Join-Path $env:TEMP "prism-arcreel-adapter-build-venv"
if (-not (Test-Path -LiteralPath $venv)) {
  & $Python -m venv $venv
}
$venvPython = Join-Path $venv "Scripts\python.exe"
& $venvPython -m pip install --disable-pip-version-check "pyinstaller==6.16.0"
& $venvPython -m PyInstaller --noconfirm --clean --onefile --name "PRISM-H3-ArcReel-Adapter" --distpath (Join-Path $root $OutputDirectory) --workpath (Join-Path $env:TEMP "prism-arcreel-adapter-build") --specpath (Join-Path $env:TEMP "prism-arcreel-adapter-spec") (Join-Path $root "adapter.py")
