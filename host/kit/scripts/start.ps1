# RealHome PC 屏幕 · 启动（登录时由「启动」文件夹里的快捷方式调用，也可以手动运行）。
# created 2026-12-22 by Claude Fable 5.2
#   -Restart   已经在跑的话先停再起（改了 config.json 之后用）
#   -NoWait    不等 Tailscale（安装时已经确认过了）
param([switch]$Restart, [switch]$NoWait)

. (Join-Path $PSScriptRoot 'common.ps1')
$cfg = Get-KitConfig

$running = @(Get-KitMediamtxProcess)
if ($running.Count -gt 0) {
  if (-not $Restart) { exit 0 }
  Stop-KitProcesses
  Start-Sleep -Milliseconds 500
}

# 只走 tailnet 的模式要先等 Tailscale 连上（刚登录时它可能还没起来）。最多等两分钟。
$ts = Get-TailscaleInfo
if (-not $cfg.lanTls -and -not $ts -and -not $NoWait) {
  $deadline = (Get-Date).AddSeconds(120)
  while (-not $ts -and (Get-Date) -lt $deadline) { Start-Sleep -Seconds 3; $ts = Get-TailscaleInfo }
}

Write-MediamtxConfig $cfg $ts
[void](Start-KitMediamtx)
if (Test-KitHttp $cfg $ts 15) { exit 0 }
exit 1
