@echo off
chcp 65001 >nul
rem RealHome PC Screen - one-step setup: unpack RealHome-PC-Screen.zip (next to this file) into TEMP and run its installer.
set "RHZIP=%~dp0RealHome-PC-Screen.zip"
set "RHSETUPDIR=%~dp0"
if not exist "%RHZIP%" goto :nozip
echo 正在解压，稍等几秒...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $d = Join-Path $env:TEMP 'RealHome-PC-Screen-setup'; if (Test-Path $d) { Remove-Item -Recurse -Force $d }; Expand-Archive -LiteralPath $env:RHZIP -DestinationPath $d -Force; & (Join-Path $d 'RealHome-PC-Screen\scripts\install.ps1'); exit $LASTEXITCODE"
pause
exit /b
:nozip
echo RealHome-PC-Screen.zip must be in the same folder as this file.
echo 没找到 RealHome-PC-Screen.zip：它要和这个文件放在同一个文件夹里。
pause
exit /b 1
