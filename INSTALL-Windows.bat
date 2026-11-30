@echo off
REM Double-click this once. It puts a "Ghant" icon on your desktop.
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install\install-windows.ps1"
echo.
pause
