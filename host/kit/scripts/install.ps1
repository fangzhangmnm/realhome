# RealHome PC 屏幕 · 安装。created 2026-12-22 by Claude Fable 5.2
# 不要管理员。做的事（每一步都会在窗口里说）：
#   1. 把这一包拷到 %LOCALAPPDATA%\RealHomeScreen
#   2. 生成口令（已有就保留）
#   3. 自检：试几种编码方案，选第一个能用的；弹一个小窗口几秒钟，试一下「只抓一个窗口」能不能用
#   4. 配 Tailscale 的内网 HTTPS 转发（只对 tailnet 里的设备开放）
#   5. 在「启动」文件夹放一个快捷方式（登录后自动待命，并在托盘里显示一个图标）；在开始菜单里放一组入口
#   6. 现在就启动（托盘里出现图标），并打开配对信息页
#   -NoOpen       装完不打开配对信息页
#   -Dest <路径>  装到别的位置（测试用）
param([switch]$NoOpen, [string]$Dest = '')

$ErrorActionPreference = 'Stop'
function Say([string]$s) { Write-Host $s }
function Step([string]$s) { Write-Host ''; Write-Host "== $s" -ForegroundColor Cyan }
# 诊断信息（不含口令：机型、显卡、自检结果、端口）除了留在安装文件夹里，再放一份到安装包旁边
# （用「一步安装」启动时，RHSETUPDIR = 那个启动文件所在的文件夹）。安装包如果放在自己的同步盘里，
# 这份文件会跟着同步回去，方便在另一台设备上核对。放不了不影响使用。
function Send-Diagnostics([string]$path) {
  try {
    if (-not (Test-Path $path)) { return }
    $dir = $env:RHSETUPDIR
    if (-not $dir -or -not (Test-Path $dir)) { return }
    $copy = Join-Path $dir "diagnostics-$($env:COMPUTERNAME).txt"
    Copy-Item -Force $path $copy
    Say "诊断信息（不含口令）另放了一份在安装包旁边：$copy"
  } catch { }
}

try {
  $srcRoot = Split-Path -Parent $PSScriptRoot
  if (-not $Dest) { $Dest = Join-Path $env:LOCALAPPDATA 'RealHomeScreen' }

  Step '1/6 拷贝文件'
  $same = ((Resolve-Path $srcRoot).Path.TrimEnd('\') -ieq $Dest.TrimEnd('\'))
  if (-not $same) {
    if (Test-Path (Join-Path $Dest 'scripts\common.ps1')) {
      Say '发现已经装过：先停掉旧的。'
      try { & (Join-Path $Dest 'scripts\stop.ps1') | Out-Null } catch { }
      Start-Sleep -Milliseconds 800
    }
    if (-not (Test-Path $Dest)) { New-Item -ItemType Directory -Path $Dest | Out-Null }
    foreach ($item in (Get-ChildItem -LiteralPath $srcRoot -Force)) {
      # 已有的 config.json 保留（口令不变）；其余覆盖。
      if ($item.Name -eq '更新已装主机.cmd') { continue }
      if ($item.Name -eq 'config.json' -and (Test-Path (Join-Path $Dest 'config.json'))) { continue }
      Copy-Item -LiteralPath $item.FullName -Destination $Dest -Recurse -Force
    }
    Say "装到：$Dest"
  } else { Say "就在安装位置上运行：$Dest" }

  . (Join-Path $Dest 'scripts\common.ps1')
  if (-not (Test-Path $script:Ffmpeg) -or -not (Test-Path $script:Mediamtx)) { throw "bin 文件夹里缺 ffmpeg.exe 或 mediamtx.exe" }
  if (-not (Test-Path $script:LogDir)) { New-Item -ItemType Directory -Path $script:LogDir | Out-Null }
  Stop-KitProcesses
  Stop-KitTray

  Step '2/6 口令'
  $cfg = Get-KitConfig
  Initialize-ViewerPins $cfg
  Say '游戏口令与整屏口令已分开，头显只需游戏口令。'
  if (-not $cfg.publishSecret) { $cfg.publishSecret = New-RandomToken 16 }
  Save-KitConfig $cfg

  Step '3/6 自检（采集这块屏幕一小段、编码后直接丢弃，不保存也不发送）'
  $diag = New-Object System.Collections.Generic.List[string]
  $diag.Add("RealHome PC Screen diagnostics  $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
  try {
    $os = Get-CimInstance Win32_OperatingSystem; $cs = Get-CimInstance Win32_ComputerSystem; $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
    $diag.Add("machine: $($cs.Manufacturer) $($cs.Model)")
    $diag.Add("os: $($os.Caption) $($os.Version)")
    $diag.Add("cpu: $($cpu.Name)")
    foreach ($g in (Get-CimInstance Win32_VideoController)) { $diag.Add("gpu: $($g.Name) driver $($g.DriverVersion) $($g.CurrentHorizontalResolution)x$($g.CurrentVerticalResolution)@$($g.CurrentRefreshRate)") }
  } catch { $diag.Add("sysinfo failed: $($_.Exception.Message)") }
  # 网络和防火墙的现状（只读）：画面这一路连不上时，多半要看这几行。
  try {
    foreach ($n in (Get-NetConnectionProfile)) { $diag.Add("network: $($n.InterfaceAlias) category=$($n.NetworkCategory)") }
    foreach ($r in (Get-NetFirewallRule -DisplayName 'Tailscale*' -ErrorAction SilentlyContinue)) { $diag.Add("firewall rule: $($r.DisplayName) dir=$($r.Direction) action=$($r.Action) enabled=$($r.Enabled) profile=$($r.Profile)") }
  } catch { $diag.Add("netinfo failed: $($_.Exception.Message)") }

  Build-Helper
  Import-Helper
  $diag.Add('helper.dll: built')

  $chosen = $null
  $screenSrc = "ddagrab=output_idx=$([int]$cfg.screenOutput):framerate=30"
  foreach ($plan in (Get-EncoderPlans $cfg)) {
    $ffArgs = Get-FfmpegArgs $plan $screenSrc @('-f', 'null', '-') @('-frames:v', '20')
    $r = Invoke-Hidden $script:Ffmpeg (Join-CommandLine $ffArgs) 20
    $ok = ($r.code -eq 0 -and -not $r.timedOut)
    $tail = (($r.output -split "`r?`n") | Where-Object { $_ } | Select-Object -Last 4) -join ' | '
    $diag.Add("encoder $($plan.name): " + $(if ($ok) { 'OK' } else { "FAIL code=$($r.code) timeout=$($r.timedOut) :: $tail" }))
    Say ("  {0,-6} {1}" -f $plan.name, $(if ($ok) { '可用' } else { '不可用' }))
    if ($ok) { $chosen = $plan; break }
  }
  if (-not $chosen) {
    $cfg.encoder = ''
    Save-KitConfig $cfg
    $diag.Add('RESULT: no usable encoder')
    throw '几种编码方案都没通过自检（多半是这台电脑现在没有可采集的屏幕，比如在远程桌面里或者锁着屏）。'
  }
  $cfg.encoder = $chosen.name
  Say "选用编码方案：$($chosen.name)"

  # 「只抓一个窗口」自检：开一个看得见的小窗口，几秒后自己关。
  Say '接下来会弹出一个小窗口几秒钟（自检用，会自己关）。'
  $wc = Test-WindowCapture $cfg $chosen
  $cfg.windowCaptureOk = [bool]$wc.ok
  $diag.Add("window capture (gfxcapture): " + $(if ($wc.ok) { 'OK' } else { 'FAIL' }) + " :: $($wc.detail)")
  Say ("只抓一个窗口：" + $(if ($cfg.windowCaptureOk) { '可用' } else { '不可用（游戏窗口停用）' }))
  Save-KitConfig $cfg

  Step '4/6 Tailscale 内网 HTTPS'
  $ts = Get-TailscaleInfo
  $cfg.tailnetHttps = $false
  if (-not $ts) {
    Say '这台电脑上的 Tailscale 没在运行：跳过。之后要用 tailnet 看的话，连上 Tailscale 再运行一次安装。'
    $diag.Add('tailscale: not running')
  } else {
    $diag.Add("tailscale: $($ts.dnsName) $($ts.ip4)")
    $target = "http://127.0.0.1:$([int]$cfg.httpPort)"
    $port = [int]$cfg.httpsPort
    $picked = 0
    $statusJson = ''
    try { $statusJson = [string](Invoke-Hidden $ts.exe 'serve status --json' 15).stdout } catch { }
    $st = $null
    if ($statusJson.Trim()) { try { $st = $statusJson | ConvertFrom-Json } catch { } }
    for ($i = 0; $i -lt 10 -and $picked -eq 0; $i++) {
      $try = $port + $i
      $inUse = $false; $ours = $false
      if ($st -and $st.TCP -and ($st.TCP.PSObject.Properties.Name -contains "$try")) {
        $inUse = $true
        $key = "$($ts.dnsName):$try"
        if ($st.Web -and ($st.Web.PSObject.Properties.Name -contains $key)) {
          $h = $st.Web.$key.Handlers
          if ($h -and ($h.PSObject.Properties.Name -contains '/') -and $h.'/'.Proxy -eq $target) { $ours = $true }
        }
      }
      if (-not $inUse -or $ours) { $picked = $try }
    }
    if ($picked -eq 0) {
      Say '8443 起的十个端口都被别的转发占着：跳过。'
      $diag.Add('tailscale serve: no free port')
    } else {
      $r = Invoke-Hidden $ts.exe "serve --bg --https=$picked $target" 30
      $diag.Add("tailscale serve --https=${picked}: code=$($r.code) timeout=$($r.timedOut) :: " + ((($r.output -split "`r?`n") | Where-Object { $_ } | Select-Object -Last 3) -join ' | '))
      if ($r.code -eq 0 -and -not $r.timedOut) {
        $cfg.httpsPort = $picked
        $cfg.tailnetHttps = $true
        Say "内网 HTTPS 地址：https://$($ts.dnsName):$picked （只有 tailnet 里的设备打得开）"
      } else {
        Say '没配成（详情在 diagnostics.txt）。tailnet 里的设备改用 http 地址。'
      }
    }
  }
  Save-KitConfig $cfg

  Step '5/6 登录后自动待命 + 开始菜单入口'
  # 「启动」文件夹：登录后显示托盘图标，并把待命的服务起起来。
  $lnkPath = Join-Path ([Environment]::GetFolderPath('Startup')) $script:ShortcutName
  if (Test-Path -LiteralPath $lnkPath) { Remove-Item -LiteralPath $lnkPath -Force }
  [void](New-KitShortcut ([Environment]::GetFolderPath('Startup')) ([System.IO.Path]::GetFileNameWithoutExtension($script:ShortcutName)) 'tray.ps1' '' -Hidden)
  Say "自启快捷方式：$lnkPath"
  # 开始菜单：一组入口（名字用码点拼，不依赖脚本文件的编码）。建不成不影响使用。
  try {
    $menuDir = Join-Path ([Environment]::GetFolderPath('Programs')) $script:StartMenuFolderName
    $n = @{
      pair  = ([char]0x914D + [char]0x5BF9 + [char]0x4FE1 + [char]0x606F -join '')                         # 配对信息
      start = ([char]0x542F + [char]0x52A8 -join '')                                                     # 启动
      stop  = ([char]0x505C + [char]0x6B62 -join '')                                                     # 停止
      lan   = ([char]0x5141 + [char]0x8BB8 + [char]0x5C40 + [char]0x57DF + [char]0x7F51 + [char]0x8BBE + [char]0x5907 + [char]0x89C2 + [char]0x770B -join '')   # 允许局域网设备观看
      unin  = ([char]0x5378 + [char]0x8F7D -join '')                                                     # 卸载
    }
    [void](New-KitShortcut $menuDir $n.pair 'pairing.ps1' '' -Hidden)
    [void](New-KitShortcut $menuDir $n.start 'tray.ps1' '' -Hidden)
    [void](New-KitShortcut $menuDir $n.stop 'stop.ps1' '' -Hidden)
    [void](New-KitShortcut $menuDir $n.lan 'lan.ps1')
    [void](New-KitShortcut $menuDir $n.unin 'uninstall.ps1')
    Say "开始菜单：$menuDir"
    $diag.Add('start menu: OK')
  } catch { $diag.Add("start menu: FAIL $($_.Exception.Message)"); Say '开始菜单入口没建成（不影响使用）。' }

  Step '6/6 启动'
  Write-MediamtxConfig $cfg $ts
  [void](Start-KitMediamtx)
  $up = Test-KitHttp $cfg $ts 15
  $diag.Add("mediamtx http: " + $(if ($up) { 'OK' } else { 'FAIL' }))
  $diag.Add("mode: lanTls=$([bool]$cfg.lanTls) tailnetHttps=$([bool]$cfg.tailnetHttps) httpPort=$($cfg.httpPort) udpPort=$($cfg.udpPort) httpsPort=$($cfg.httpsPort)")
  if ($up -and -not $cfg.lanTls -and $cfg.tailnetHttps -and $ts) {
    # 第一次用这个 HTTPS 地址时 Tailscale 要现签证书（几秒到几十秒）。这里先走一次，之后设备来连就不用等。
    # 播放页要口令，回 401 是正常的：只要拿到了 HTTP 应答，就说明证书签好了、转发通了。
    try { [void](Invoke-WebRequest -UseBasicParsing -Uri "https://$($ts.dnsName):$($cfg.httpsPort)/game/" -TimeoutSec 60); $diag.Add('https warm-up: OK (200)') }
    catch {
      $resp = $_.Exception.Response
      if ($resp) { $diag.Add("https warm-up: OK (HTTP $([int]$resp.StatusCode))") } else { $diag.Add("https warm-up: FAIL $($_.Exception.Message)") }
    }
  }
  try {
    $mlog = Join-Path $script:LogDir 'mediamtx.log'
    if (Test-Path $mlog) { foreach ($l in (Get-Content $mlog -Tail 8)) { $diag.Add("mediamtx.log: $l") } }
  } catch { }
  $diag.Add("RESULT: " + $(if ($up) { 'installed' } else { 'installed but mediamtx not answering' }))
  $diagPath = Join-Path $Dest 'diagnostics.txt'
  [System.IO.File]::WriteAllLines($diagPath, $diag, (New-Object System.Text.UTF8Encoding($false)))

  if (-not $up) { throw 'MediaMTX 启动后没有应答（看 logs\mediamtx.log）。' }
  Start-KitTray -NoStart
  Say '已启动，正在待命。任务栏右下角的托盘里多了一个显示器形状的图标：金色 = 待命，绿色 = 有设备正在看，灰色 = 没在运行。'

  Send-Diagnostics $diagPath

  & (Join-Path $Dest 'scripts\pairing.ps1') -NoOpen:$NoOpen
  Write-Host ''
  Write-Host '装好了。配对信息页已经打开（以后可以运行「显示配对信息.cmd」再看）。' -ForegroundColor Green
  exit 0
} catch {
  Write-Host ''
  Write-Host "安装没完成：$($_.Exception.Message)" -ForegroundColor Red
  try {
    if ($diag -and $Dest) {
      $diag.Add("RESULT: install failed: $($_.Exception.Message)")
      $dp = Join-Path $Dest 'diagnostics.txt'
      [System.IO.File]::WriteAllLines($dp, $diag, (New-Object System.Text.UTF8Encoding($false)))
      Send-Diagnostics $dp
    }
  } catch { }
  exit 1
}
