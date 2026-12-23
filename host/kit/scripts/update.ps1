# GPT-6（小版本、变体未知）· Codex · 2026-12-23
# 只更新已装的脚本，沿用二进制、自检结果和转发。备份只留本机，不复制到分发包。
param([switch]$NoOpen)
$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA 'RealHomeScreen'
$installed = Join-Path $dest 'scripts'
if ($src -ieq $installed) { throw '请从解压后的更新包运行。' }
foreach ($name in 'config.json','bin\mediamtx.exe','bin\ffmpeg.exe','scripts\common.ps1') {
  if (-not (Test-Path -LiteralPath (Join-Path $dest $name))) { throw '未找到完整的旧主机。请使用完整安装包。' }
}
$files = @('common','install','cast','start','stop','tray','pairing','lan','uninstall')
foreach ($name in $files) {
  $file = Join-Path $src "$name.ps1"
  $errors = $null
  [void][Management.Automation.Language.Parser]::ParseFile($file,[ref]$null,[ref]$errors)
  if ($errors -or !(Test-Path -LiteralPath $file)) { throw "更新包不完整 $name" }
}
. (Join-Path $installed 'common.ps1')
$cfg = Get-KitConfig
if (-not $cfg.publishSecret -or -not $cfg.encoder) { throw '旧配置未完成安装。' }
$backup = Join-Path $dest ('before-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($backup)
Copy-Item -LiteralPath $script:ConfigPath -Destination $backup
Copy-Item -LiteralPath $installed -Destination $backup -Recurse
Write-Host "原配置和脚本已备份到本机 $backup"
Stop-KitTray
Stop-KitProcesses
try {
  foreach ($name in $files) { Copy-Item -LiteralPath (Join-Path $src "$name.ps1") -Destination $installed -Force }
  . (Join-Path $installed 'common.ps1')
  $cfg = Get-KitConfig
  if ($cfg.lan) { Write-Host '旧版明文 LAN 已关闭，整屏口令将更换。旧放行规则可用「撤销局域网放行」清理。' }
  Initialize-ViewerPins $cfg
  Save-KitConfig $cfg
  & (Join-Path $installed 'start.ps1') -NoWait
  if ($LASTEXITCODE -ne 0) { throw '启动失败' }
} catch {
  Stop-KitProcesses
  Copy-Item -LiteralPath (Join-Path $backup 'config.json') -Destination $dest -Force
  Copy-Item -LiteralPath (Join-Path $backup 'scripts') -Destination $dest -Recurse -Force
  throw "更新未完成。已还原脚本和配置，主机保持停止。$($_.Exception.Message)"
}
if (-not $NoOpen) { Start-KitTray -NoStart }
& (Join-Path $installed 'pairing.ps1') -NoOpen:$NoOpen
Write-Host '主机已更新。请在头显使用游戏口令。'
