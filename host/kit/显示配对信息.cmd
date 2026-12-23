@echo off
rem RealHome PC Screen - show pairing info
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\pairing.ps1" 
if errorlevel 1 pause
