@echo off
chcp 65001 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Switch-PRISMH3MainModel.ps1" -Action restore -Branch ref2va
echo.
pause
