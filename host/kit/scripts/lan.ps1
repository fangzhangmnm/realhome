# RealHome PC 屏幕 · 备用家庭 HTTPS。Claude Fable 5.2 · 2026-12-22
# GPT-6（小版本、变体未知）· Codex · 2026-12-23。只为已选专用接口和端口放行，保留阻止规则。
param([switch]$Off, [switch]$Elevated)
. (Join-Path $PSScriptRoot 'common.ps1')
$cfg = Get-KitConfig
if (-not $Off) {
  if ($cfg.lanTls -and -not $Elevated) { Write-Host '已启用。要更改网络请先撤销。'; exit 0 }
  if (-not $cfg.gamePin -or $cfg.lan) { throw '请先更新主机包。' }
  $net = Get-PrivateLan $cfg
}

function Remove-KitLanRules {
  # 旧版曾用随机 Name。严格匹配显示名、程序、方向和动作，保留全部 Block。
  $rules = Get-NetFirewallRule -DisplayName "$($script:FirewallRulePrefix) *" -ErrorAction SilentlyContinue
  foreach ($r in $rules) {
    if ($r.DisplayName -notmatch '^RealHome PC Screen \((TCP|UDP) [0-9]+\)$' -or $r.Direction -ne 'Inbound' -or $r.Action -ne 'Allow') { continue }
    if (($r | Get-NetFirewallApplicationFilter).Program -eq $script:Mediamtx) { $r | Remove-NetFirewallRule }
  }
}
if ($Elevated) {
  try {
    Remove-KitLanRules
    if (-not $Off) {
      $ports = @{ TCP = [int]$cfg.httpPort; UDP = [int]$cfg.udpPort }
      foreach ($proto in $ports.Keys) {
        $port = $ports[$proto]
        New-NetFirewallRule -Name "RealHome-PC-Screen-$proto" -DisplayName "$($script:FirewallRulePrefix) ($proto $port)" -Direction Inbound -Action Allow -Protocol $proto -LocalPort $port -Program $script:Mediamtx -Profile Private -InterfaceAlias $net.InterfaceAlias -LocalAddress $cfg.lanIp -RemoteAddress LocalSubnet4 -ErrorAction Stop | Out-Null
      }
    }
    exit 0
  } catch { if (-not $Off) { Remove-KitLanRules }; exit 1 }
}

# 撤销时先关闭监听。即使取消管理员确认，也不会继续对局域网提供画面。
function Set-LanMode([bool]$on) {
  $cfg.lanTls = $on
  $cfg.lanNetwork = if ($on) { $net.Name } else { '' }
  Save-KitConfig $cfg
  & (Join-Path $PSScriptRoot 'start.ps1') -Restart -NoWait
  if ($LASTEXITCODE -ne 0) { throw '启动失败，请检查证书和端口。' }
}
$argsLine = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Elevated"
if ($Off) { Set-LanMode $false; $argsLine += ' -Off' }
else {
  Write-Host "将切换到专用网络 $($net.Name) 的游戏 HTTPS，暂停 tailnet 和整屏。管理员确认后放行指定网卡上的两个端口。"
}
function Invoke-Firewall([string]$line) {
  $p = Start-Process -FilePath $script:PowerShellExe -ArgumentList $line -Verb RunAs -WindowStyle Hidden -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw '防火墙操作未完成。请检查 RealHome PC Screen 规则。' }
}
Invoke-Firewall $argsLine
if (-not $Off) {
  try { Set-LanMode $true }
  catch {
    try { Set-LanMode $false } finally { Invoke-Firewall "$argsLine -Off" }
    throw
  }
}
& (Join-Path $PSScriptRoot 'pairing.ps1')
