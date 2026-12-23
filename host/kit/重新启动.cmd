@echo off
rem RealHome PC Screen - restart
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1" -Restart
if errorlevel 1 pause
