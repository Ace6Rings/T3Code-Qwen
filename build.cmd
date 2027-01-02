@echo off
REM SPDX-License-Identifier: MIT; Ace6Rings / AI-assisted build workflow.
where pwsh.exe >nul 2>nul || (echo Install Microsoft PowerShell 7+ from its official publisher. & exit /b 1)
pwsh.exe -NoLogo -NoProfile -File "%~dp0scripts\qwenpool-portable\bootstrap-windows.ps1" %*
exit /b %errorlevel%
