# RealHome PC 屏幕 · 托盘图标。created 2026-12-23 by Claude Fable 5.2
# user 2026-12-23：「关键就是说我得知道它是开着的，比如说它会有个托盘图标」。
#
# 一眼看得出三种状态：灰 = 没在运行；金 = 待命（没人看，不采集）；绿 = 有设备正在看（正在采集）。
# 右键：显示配对信息、打开文件夹、启动 / 重新启动、停止并退出。双击 = 显示配对信息。
# 登录时由「启动」文件夹里的快捷方式启动它；它顺带把待命的服务起起来（另起一个进程去做，不卡图标）。
#   -NoStart   只显示图标，不去启动服务（安装脚本刚启动过时用）
#   -SelfTest  不显示图标、不进消息循环：把图标和菜单建出来、查一次状态、打印结果就退出（测试用）
param([switch]$NoStart, [switch]$SelfTest)

. (Join-Path $PSScriptRoot 'common.ps1')
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

# 只留一个图标：已经有一个在跑就退出。
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\RealHomeScreenTray', [ref]$created)
function Start-KitScript([string]$name, [string]$extra = '') {
  $a = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $PSScriptRoot $name)`" $extra"
  Start-Process -FilePath $script:PowerShellExe -ArgumentList $a -WindowStyle Hidden
}
if (-not $created -and -not $SelfTest) {
  # 图标已经在了：服务没在跑的话把它起起来，然后退出。
  if (-not $NoStart) { Start-KitScript 'start.ps1' }
  exit 0
}

# 图标：一个小显示器，屏幕部分按状态上色。现画的，不带图片文件。
function New-StateIcon([System.Drawing.Color]$fill) {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $frame = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(235, 235, 235))
  $screen = New-Object System.Drawing.SolidBrush $fill
  $g.FillRectangle($frame, 2, 4, 28, 20)
  $g.FillRectangle($screen, 5, 7, 22, 14)
  $g.FillRectangle($frame, 14, 24, 4, 3)
  $g.FillRectangle($frame, 9, 27, 14, 2)
  $g.Dispose(); $frame.Dispose(); $screen.Dispose()
  $icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
  return $icon
}
$icons = @{
  off      = New-StateIcon ([System.Drawing.Color]::FromArgb(110, 110, 110))
  standby  = New-StateIcon ([System.Drawing.Color]::FromArgb(214, 170, 70))
  watching = New-StateIcon ([System.Drawing.Color]::FromArgb(70, 190, 100))
}
$labels = @{ off = '没在运行'; standby = '待命（没人看，不采集）'; watching = '有设备正在看' }

# 现在是哪种状态：看这一包自己的 mediamtx.exe 和 ffmpeg.exe 在不在（按完整路径认，不碰别的同名进程）。
function Get-KitState {
  $m = @(Get-Process -Name mediamtx -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $script:Mediamtx })
  if ($m.Count -eq 0) { return 'off' }
  $f = @(Get-Process -Name ffmpeg -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $script:Ffmpeg })
  if ($f.Count -gt 0) { return 'watching' }
  return 'standby'
}

$notify = New-Object System.Windows.Forms.NotifyIcon
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$itemState = $menu.Items.Add('状态'); $itemState.Enabled = $false
[void]$menu.Items.Add('-')
$itemPair = $menu.Items.Add('显示配对信息（口令和地址）')
$itemFolder = $menu.Items.Add('打开文件夹')
$itemStart = $menu.Items.Add('重新启动')
$itemStop = $menu.Items.Add('停止并退出')
$notify.ContextMenuStrip = $menu

$script:state = ''
function Update-Tray {
  $s = Get-KitState
  if ($s -eq $script:state) { return }
  $script:state = $s
  $notify.Icon = $icons[$s]
  $notify.Text = "RealHome PC 屏幕：$($labels[$s])"          # 托盘提示最多 63 个字符
  $itemState.Text = "状态：$($labels[$s])"
  $itemStart.Text = $(if ($s -eq 'off') { '启动' } else { '重新启动' })
}

$itemPair.Add_Click({ Start-KitScript 'pairing.ps1' })
$notify.Add_DoubleClick({ Start-KitScript 'pairing.ps1' })
$itemFolder.Add_Click({ Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList "`"$script:KitRoot`"" })
$itemStart.Add_Click({ Start-KitScript 'start.ps1' '-Restart -NoWait' })
$itemStop.Add_Click({
  try { Stop-KitProcesses } catch { }
  $notify.Visible = $false
  [System.Windows.Forms.Application]::Exit()
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 3000
$timer.Add_Tick({ try { Update-Tray } catch { } })

Update-Tray
if ($SelfTest) {
  "state=$($script:state) text=$($notify.Text) items=$($menu.Items.Count) startText=$($itemStart.Text) icons=$($icons.Count)"
  $notify.Dispose()
  exit 0
}

if (-not $NoStart) { Start-KitScript 'start.ps1' }
$notify.Visible = $true
$timer.Start()
[System.Windows.Forms.Application]::Run()
$timer.Stop()
$notify.Visible = $false
$notify.Dispose()
