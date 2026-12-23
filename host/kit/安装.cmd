@echo off
chcp 65001 >nul
rem RealHome PC Screen - install
if not exist "%~dp0scripts\install.ps1" goto :notextracted
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1"
pause
exit /b
:notextracted
echo Please extract the whole zip first, then run this file again.
echo 请先把压缩包整个解压出来，再运行这个文件。
pause
exit /b 1
