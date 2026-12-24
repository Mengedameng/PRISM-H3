@echo off
setlocal
cd /d "%~dp0"

if exist "PRISM-H3-ArcReel-Adapter.exe" (
  "PRISM-H3-ArcReel-Adapter.exe"
) else (
  python "adapter.py"
)

set "adapter_exit=%errorlevel%"
if not "%adapter_exit%"=="0" (
  echo.
  echo 桥接器未能启动，请保留本窗口中的错误并查看 arcreel-h3-adapter.log。
) else (
  echo.
  echo 桥接器已停止。
)
pause
exit /b %adapter_exit%
