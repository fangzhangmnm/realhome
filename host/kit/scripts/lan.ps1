# RealHome PC 屏幕 · 允许局域网里的设备观看（给没装 Tailscale 的 Quest 用）。created 2026-12-22 by Claude Fable 5.2
# 这一步会弹一次管理员确认：给 Windows 防火墙加两条入站规则——只对 MediaMTX 这一个程序、只开两个端口、
# 只对本地子网（同一个路由器下的设备）。之后局域网里的设备带着口令能看「游戏窗口」；「整个屏幕」仍然只给 tailnet。
#   -Off      撤掉这两条规则，回到只走 tailnet
#   -Elevated 内部用：已经是管理员，只做防火墙那一步
param([switch]$Off, [switch]$Elevated, [string]$Program = '', [int]$HttpPort = 0, [int]$UdpPort = 0)

. (Join-Path $PSScriptRoot 'common.ps1')

if ($Elevated) {
  # 管理员这一半：只动防火墙规则，别的什么都不做。
  try {
    Get-NetFirewallRule -DisplayName "$($script:FirewallRulePrefix)*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
    if (-not $Off) {
      # 以前如果在系统的弹窗里点过「取消」，会留下针对这个程序的阻止规则；阻止规则优先于允许规则，要先去掉。
      Get-NetFirewallApplicationFilter -Program $Program -ErrorAction SilentlyContinue | Get-NetFirewallRule -ErrorAction SilentlyContinue |
        Where-Object { $_.Action -eq 'Block' -and $_.Direction -eq 'Inbound' } | Remove-NetFirewallRule -ErrorAction SilentlyContinue
      New-NetFirewallRule -DisplayName "$($script:FirewallRulePrefix) (TCP $HttpPort)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $HttpPort -Program $Program -RemoteAddress LocalSubnet -Profile Any | Out-Null
      New-NetFirewallRule -DisplayName "$($script:FirewallRulePrefix) (UDP $UdpPort)" -Direction Inbound -Action Allow -Protocol UDP -LocalPort $UdpPort -Program $Program -RemoteAddress LocalSubnet -Profile Any | Out-Null
    }
    exit 0
  } catch { Write-Host $_.Exception.Message; Start-Sleep -Seconds 5; exit 1 }
}

$cfg = Get-KitConfig
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$argList = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Elevated -Program `"$script:Mediamtx`" -HttpPort $([int]$cfg.httpPort) -UdpPort $([int]$cfg.udpPort)"
if ($Off) { $argList += ' -Off' }
if ($Off) { Write-Host '撤掉局域网放行：会弹一次管理员确认。' } else { Write-Host '允许局域网里的设备观看：会弹一次管理员确认（加两条只对本地子网开放的防火墙规则）。' }
try {
  $p = Start-Process -FilePath $ps -ArgumentList $argList -Verb RunAs -WindowStyle Hidden -Wait -PassThru
} catch {
  Write-Host '没有得到管理员确认，什么都没改。' -ForegroundColor Yellow
  exit 1
}
if ($p.ExitCode -ne 0) { Write-Host '防火墙规则没改成，什么都没变。' -ForegroundColor Red; exit 1 }

$cfg.lan = (-not $Off)
Save-KitConfig $cfg
& (Join-Path $PSScriptRoot 'start.ps1') -Restart -NoWait
if ($Off) { Write-Host '已撤掉。现在只有 tailnet 里的设备能看。' -ForegroundColor Green }
else { Write-Host '已放行。局域网里的设备可以用配对信息页上「局域网」那一行的地址了。' -ForegroundColor Green }
& (Join-Path $PSScriptRoot 'pairing.ps1')
