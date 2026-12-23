@echo off
rem RealHome PC Screen - allow LAN viewers (asks for admin once)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\lan.ps1" 
pause
