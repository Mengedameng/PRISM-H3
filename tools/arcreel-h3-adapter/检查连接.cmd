@echo off
setlocal
cd /d "%~dp0"

if exist "PRISM-H3-ArcReel-Adapter.exe" (
  "PRISM-H3-ArcReel-Adapter.exe" --check
) else (
  python "adapter.py" --check
)

echo.
pause
