@echo off
rem GPT-6 (minor and variant unknown) - Codex - 2026-12-23
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\update.ps1"
if errorlevel 1 pause
