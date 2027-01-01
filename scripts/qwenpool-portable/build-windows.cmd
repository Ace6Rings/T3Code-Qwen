@echo off
where pwsh.exe >nul 2>nul || (echo Verified Microsoft PowerShell 7 required. & exit /b 1)
pwsh.exe -NoLogo -NoProfile -File "%~dp0build-windows.ps1" %*
