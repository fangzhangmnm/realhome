# RealHome PC 屏幕 · 卸载。created 2026-12-22 by Claude Fable 5.2
# 停掉进程、去掉自启的快捷方式、去掉 Tailscale 的内网 HTTPS 转发（只去掉指向这一包的那一条）、
# 去掉防火墙规则（如果加过，会弹一次管理员确认）、删掉安装文件夹。
. (Join-Path $PSScriptRoot 'common.ps1')
$cfg = Get-KitConfig
Stop-KitProcesses
Stop-KitTray
Write-Host '已停止。'
$menuDir = Join-Path ([Environment]::GetFolderPath('Programs')) $script:StartMenuFolderName
if (Test-Path -LiteralPath $menuDir) { Remove-Item -LiteralPath $menuDir -Recurse -Force; Write-Host '已去掉开始菜单里的入口。' }

$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) $script:ShortcutName
if (Test-Path $lnk) { Remove-Item -Force $lnk; Write-Host '已去掉自启的快捷方式。' }

$ts = Get-TailscaleInfo
if ($ts -and $cfg.tailnetHttps) {
  try {
    $st = ([string](Invoke-Hidden $ts.exe 'serve status --json' 15).stdout) | ConvertFrom-Json
    $key = "$($ts.dnsName):$([int]$cfg.httpsPort)"
    $target = "http://127.0.0.1:$([int]$cfg.httpPort)"
    if ($st.Web -and ($st.Web.PSObject.Properties.Name -contains $key) -and $st.Web.$key.Handlers.'/'.Proxy -eq $target) {
      [void](Invoke-Hidden $ts.exe "serve --https=$([int]$cfg.httpsPort) off" 20)
      Write-Host '已去掉 Tailscale 的内网 HTTPS 转发。'
    }
  } catch { }
}

$rules = @(Get-NetFirewallRule -DisplayName "$($script:FirewallRulePrefix)*" -ErrorAction SilentlyContinue)
if ($rules.Count -gt 0) {
  Write-Host '去掉防火墙规则：会弹一次管理员确认。'
  $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  try { Start-Process -FilePath $ps -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot 'lan.ps1')`" -Elevated -Off -Program `"$script:Mediamtx`"" -Verb RunAs -WindowStyle Hidden -Wait } catch { Write-Host '没有得到管理员确认：防火墙规则还在（名字以 RealHome PC Screen 开头，可以在「高级安全 Windows Defender 防火墙」里手动删）。' -ForegroundColor Yellow }
}

# 删安装文件夹：脚本不能删自己所在的文件夹，交给一个稍后执行的命令。只删这一个文件夹。
$root = $script:KitRoot
if ($root -and (Test-Path (Join-Path $root 'scripts\common.ps1')) -and (Split-Path -Leaf $root) -ne '') {
  Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\cmd.exe') -ArgumentList "/c timeout /t 2 /nobreak >nul & rmdir /s /q `"$root`"" -WindowStyle Hidden
  Write-Host "安装文件夹两秒后删除：$root"
}
Write-Host '卸载完成。' -ForegroundColor Green
Start-Sleep -Seconds 4
