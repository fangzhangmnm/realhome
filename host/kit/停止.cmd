@echo off
rem RealHome PC Screen - stop
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop.ps1" 
timeout /t 3 >nul
