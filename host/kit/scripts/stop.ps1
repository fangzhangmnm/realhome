# RealHome PC 屏幕 · 停止（结束 MediaMTX 和正在跑的采集）。下次登录还会自动启动；不想自启就卸载。
# created 2026-12-22 by Claude Fable 5.2
. (Join-Path $PSScriptRoot 'common.ps1')
Stop-KitProcesses
Write-Host '已停止。'
