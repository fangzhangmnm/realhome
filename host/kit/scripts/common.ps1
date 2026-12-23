# RealHome PC 屏幕 · 主机包的公共函数。created 2026-12-22 by Claude Fable 5.2
# 给 install / start / stop / cast / pairing / lan / uninstall 共用。Windows 自带的 PowerShell 5.1 能跑。
#
# 这一包做的事：在这台电脑上跑 MediaMTX（媒体服务器），有人来看时才启动 ffmpeg 采集画面、
# 用显卡编码、发给 MediaMTX；浏览器用 WHEP 只读接收。没有任何输入通道。
# 不装驱动、不装服务、不要管理员（「允许局域网设备观看」那一步除外，那一步单独做、会弹管理员确认）。

$ErrorActionPreference = 'Stop'
$script:KitRoot = Split-Path -Parent $PSScriptRoot
$script:BinDir = Join-Path $script:KitRoot 'bin'
$script:LogDir = Join-Path $script:KitRoot 'logs'
$script:ConfigPath = Join-Path $script:KitRoot 'config.json'
$script:YmlPath = Join-Path $script:KitRoot 'mediamtx.yml'
$script:PidPath = Join-Path $script:KitRoot 'mediamtx.pid'
$script:Ffmpeg = Join-Path $script:BinDir 'ffmpeg.exe'
$script:Mediamtx = Join-Path $script:BinDir 'mediamtx.exe'
$script:HelperDll = Join-Path $script:KitRoot 'helper.dll'
$script:ShortcutName = 'RealHome PC Screen.lnk'
$script:FirewallRulePrefix = 'RealHome PC Screen'
$script:StartMenuFolderName = 'RealHome PC ' + [char]0x5C4F + [char]0x5E55      # 「RealHome PC 屏幕」（用码点写，不依赖脚本文件的编码）
$script:PowerShellExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

function New-RandomDigits([int]$n) {
  $bytes = New-Object byte[] $n
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $s = ''
  foreach ($b in $bytes) { $s += [string]($b % 10) }
  return $s
}
function New-RandomToken([int]$n) {
  $bytes = New-Object byte[] $n
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  return -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

# 配置的默认值。config.json 里写了的照写的来，没写的用这里的。
function Get-KitDefaults {
  return [ordered]@{
    pin            = ''          # 观看口令（6 位数字）；安装时生成
    gamePin        = ''          # 仅 game，给头显等观看设备
    publishSecret  = ''          # 本机 ffmpeg 往 MediaMTX 发布用的口令；安装时生成，不给人看
    httpPort       = 8889        # MediaMTX 的 HTTP（握手）端口
    udpPort        = 8189        # 画面走的 UDP 端口
    rtspPort       = 8554        # 只在本机回环上，给 ffmpeg 发布用
    httpsPort      = 8443        # Tailscale 内网 HTTPS 转发用的端口
    lan            = $false      # 旧版明文 LAN 开关，保留供迁移判断，不再启用
    lanTls         = $false      # 备用，独占游戏 HTTPS。需要本机已有受信证书
    lanIp          = ''
    lanName        = ''
    lanNetwork     = ''
    gameLowDelay   = $true       # 仅游戏窗口 + AMF。设为 false 回到原来的出包门槛
    gamePassthrough = $true      # 仅游戏窗口 + AMF。设为 false 恢复 RTSP 默认帧率策略
    maxHeight      = 1080        # 画面超过这么高才缩小
    fps            = 60
    bitrateKbps    = 15000
    screenOutput   = 0           # 「整个屏幕」抓第几块显示器
    games          = @('MonsterHunterWorld.exe')   # 「游戏窗口」只抓这些程序的窗口
    encoder        = ''          # 安装时自检选出来的编码方案名
    windowCaptureOk = $false      # 这台机器上「只抓一个窗口」能不能用（安装时自检）
    tailnetHttps   = $false      # Tailscale 的内网 HTTPS 转发配好没有（安装时写）
  }
}
function Get-KitConfig {
  $cfg = Get-KitDefaults
  if (Test-Path $script:ConfigPath) {
    $raw = Get-Content -Raw -Encoding UTF8 $script:ConfigPath | ConvertFrom-Json
    foreach ($p in $raw.PSObject.Properties) { $cfg[$p.Name] = $p.Value }
  }
  return $cfg
}
function Save-KitConfig($cfg) {
  $json = ($cfg | ConvertTo-Json -Depth 5)
  [System.IO.File]::WriteAllText($script:ConfigPath, $json, (New-Object System.Text.UTF8Encoding($false)))
}

# --- Tailscale ---
function Find-TailscaleExe {
  $candidates = @(
    (Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Tailscale\tailscale.exe')
  )
  foreach ($c in $candidates) { if ($c -and (Test-Path $c)) { return $c } }
  $cmd = Get-Command tailscale.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}
# 返回 @{ exe; ip4; dnsName }；没装或没登录时返回 $null。
function Get-TailscaleInfo {
  $exe = Find-TailscaleExe
  if (-not $exe) { return $null }
  try {
    $r = Invoke-Hidden $exe 'status --json' 15
    $json = [string]$r.stdout
    if (-not $json.Trim()) { return $null }
    $st = $json | ConvertFrom-Json
    if ($st.BackendState -ne 'Running') { return $null }
    $ip4 = $null
    foreach ($ip in $st.Self.TailscaleIPs) { if ($ip -match '^\d+\.\d+\.\d+\.\d+$') { $ip4 = $ip } }
    $dns = [string]$st.Self.DNSName
    if ($dns.EndsWith('.')) { $dns = $dns.Substring(0, $dns.Length - 1) }
    if (-not $ip4) { return $null }
    return @{ exe = $exe; ip4 = $ip4; dnsName = $dns }
  } catch { return $null }
}

# 使用过旧版明文 LAN 的主机换掉原口令。其余主机的整屏凭据保留。
function Initialize-ViewerPins($cfg) {
  if ($cfg.lan -or -not $cfg.pin) { $cfg.pin = New-RandomDigits 8 }
  $cfg.lan = $false
  if (-not $cfg.gamePin -or $cfg.gamePin -eq $cfg.pin) {
    do { $cfg.gamePin = New-RandomDigits 10 } while ($cfg.gamePin -eq $cfg.pin)
  }
}

# 只允许选定的专用网络、地址和接口。证书由设备信任链验证，不自动安装根证书。
function Get-PrivateLan($cfg) {
  $ip = [ipaddress]$cfg.lanIp
  if ($ip.ToString() -ne $cfg.lanIp -or $cfg.lanIp -notmatch '^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)') { throw 'lanIp 需要这台电脑的家庭局域网 IPv4 地址' }
  if ([Uri]::CheckHostName([string]$cfg.lanName) -ne 'Dns') { throw 'lanName 需要与证书相符的局域网域名' }
  foreach ($f in 'server.crt','server.key') {
    if (-not (Test-Path -LiteralPath (Join-Path $script:KitRoot $f) -PathType Leaf)) { throw "缺少 $f" }
  }
  $a = @(Get-NetIPAddress -IPAddress $cfg.lanIp -AddressFamily IPv4 -AddressState Preferred)
  if ($a.Count -ne 1) { throw '找不到指定网卡' }
  $net = Get-NetConnectionProfile -InterfaceIndex $a[0].InterfaceIndex
  if ($net.NetworkCategory -ne 'Private' -or ($cfg.lanNetwork -and $net.Name -ne $cfg.lanNetwork)) { throw '不在指定的家庭专用网络上' }
  if (-not ([Net.Dns]::GetHostAddresses($cfg.lanName) -contains $ip)) { throw '域名没有指向指定的局域网地址' }
  return $net
}

# --- 编码方案 ---
# 每个方案 = 采集之后在滤镜链里接什么（chain）+ 编码器参数（enc）。安装时按顺序自检，第一个能用的记进配置。
# amf 在 AMD 核显上实测过；其余几个是照文档写的备选，靠自检把关。
function Get-EncoderPlans($cfg, [switch]$Game) {
  $h = [int]$cfg.maxHeight; $b = [int]$cfg.bitrateKbps; $f = [int]$cfg.fps
  $color = @('-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv')
  $swChain = "hwdownload,format=bgra,scale=w=-2:h='min(ih\,$h)':flags=fast_bilinear:out_color_matrix=bt709:out_range=tv"
  # AMF 的 ultralowlatency 之外，FFmpeg 默认还要等下一帧。只改游戏窗口。
  $amfOptions = @()
  $forceKey = 'expr:gte(t,n_forced*1)'
  if ($Game -and $cfg.gameLowDelay) { $amfOptions += @('-flags:v','+low_delay') }
  if ($Game -and $cfg.gamePassthrough) {
    # 稀疏帧保持原时间戳。用 RTP 视频的 90 kHz 时基避免舍入到 1/60 秒。
    $amfOptions += @('-fps_mode:v','passthrough','-enc_time_base:v','1:90000')
    # 从上一次实际强制帧计时，静止后只发一次关键帧，不追补空档里的关键帧。
    $forceKey = 'expr:if(isnan(prev_forced_t),1,gte(t,prev_forced_t+1))'
  }
  $plans = @()
  $plans += @{
    name = 'amf'
    chain = "vpp_amf=w=-2:h='min(ih\,$h)':format=nv12:color_profile=bt709:out_color_range=studio"
    # AMD 的低延迟档不按 -g 出关键帧（实测只有开头一个），所以每秒强制一个 IDR，后来的观看端才接得上。
    enc = @('-c:v', 'h264_amf', '-usage', 'ultralowlatency', '-quality', 'speed', '-rc', 'cbr', '-b:v', "${b}k", '-bf', '0', '-async_depth', '1',
            '-force_key_frames', $forceKey, '-forced_idr', '1') + $color + $amfOptions
  }
  $plans += @{
    name = 'nvenc'
    chain = ''
    enc = @('-c:v', 'h264_nvenc', '-preset', 'p1', '-tune', 'ull', '-zerolatency', '1', '-rc', 'cbr', '-b:v', "${b}k", '-bf', '0', '-g', "$f")
  }
  $plans += @{
    name = 'qsv'
    chain = 'hwmap=derive_device=qsv,format=qsv'
    enc = @('-c:v', 'h264_qsv', '-preset', 'veryfast', '-look_ahead', '0', '-async_depth', '1', '-low_power', '1', '-b:v', "${b}k", '-maxrate', "${b}k", '-bf', '0', '-g', "$f")
  }
  $plans += @{
    name = 'mf'
    chain = "$swChain,format=nv12"
    enc = @('-c:v', 'h264_mf', '-hw_encoding', '1', '-scenario', 'display_remoting', '-rate_control', 'cbr', '-b:v', "${b}k", '-bf', '0', '-g', "$f") + $color
  }
  $plans += @{
    name = 'x264'
    chain = "$swChain,format=yuv420p"
    enc = @('-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-profile:v', 'main', '-b:v', "${b}k", '-maxrate', "${b}k", '-bufsize', "$([int]($b / 2))k", '-bf', '0', '-g', "$f") + $color
  }
  return $plans
}
function Get-EncoderPlan($cfg, [string]$name, [switch]$Game) {
  foreach ($p in (Get-EncoderPlans $cfg -Game:$Game)) { if ($p.name -eq $name) { return $p } }
  return $null
}

# 把参数数组拼成 Windows 命令行（每个参数加引号，里面的引号转义）。
function Join-CommandLine([string[]]$parts) {
  $out = @()
  foreach ($a in $parts) {
    if ($a -notmatch '[\s"]' -and $a.Length -gt 0) { $out += $a; continue }
    $s = $a -replace '(\\*)"', '$1$1\"'
    $s = $s -replace '(\\+)$', '$1$1'
    $out += '"' + $s + '"'
  }
  return ($out -join ' ')
}

# ffmpeg 的参数：采集源 + 滤镜链 + 编码器 + 输出。$output 传 @('-f','null','-') 或 rtsp 地址那一组。
function Get-FfmpegArgs($plan, [string]$sourceFilter, [string[]]$output, [string[]]$extra = @()) {
  $graph = $sourceFilter
  if ($plan.chain) { $graph = "$sourceFilter,$($plan.chain)" }
  return @('-hide_banner', '-loglevel', 'warning', '-nostdin', '-f', 'lavfi', '-i', $graph) + $extra + $plan.enc + $output
}

# 跑一个进程，等它结束或超时；窗口不显示。返回 @{ code; output; stdout; timedOut }：
# output = 标准输出和标准错误合在一起（给日志看），stdout = 只有标准输出（要解析的时候用）。
# 两路输出各用一个异步的「读到结尾」来收。不用事件逐行收：事件回调的先后不保证，拼出来的行会乱序
# （2026-12-22 出过：tailscale status --json 的行被拼乱，解析失败，装成了「没有 Tailscale」）。
# 也不用 PowerShell 的 `& exe 2>$null`：5.1 里 $ErrorActionPreference = 'Stop' 时，原生程序往标准错误写一行就会抛异常。
function Invoke-Hidden([string]$file, [string]$arguments, [int]$timeoutSec) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $file
  $psi.Arguments = $arguments
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardError = $true
  $psi.RedirectStandardOutput = $true
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
  $p = New-Object System.Diagnostics.Process
  $p.StartInfo = $psi
  [void]$p.Start()
  $tOut = $p.StandardOutput.ReadToEndAsync()
  $tErr = $p.StandardError.ReadToEndAsync()
  $timedOut = $false
  if (-not $p.WaitForExit($timeoutSec * 1000)) {
    $timedOut = $true
    try { $p.Kill() } catch { }
    [void]$p.WaitForExit(3000)
  }
  $out = ''; $err = ''
  try { if ($tOut.Wait(5000)) { $out = [string]$tOut.Result } } catch { }
  try { if ($tErr.Wait(5000)) { $err = [string]$tErr.Result } } catch { }
  $code = -1
  try { $code = $p.ExitCode } catch { }
  return @{ code = $code; output = ($out + $err); stdout = $out; timedOut = $timedOut }
}

# --- MediaMTX 配置 ---
# 正常通过 tailnet 看。可选的局域网模式独占监听，只开放游戏路径。
function Write-MediamtxConfig($cfg, $ts) {
  if (-not $cfg.publishSecret -or -not $cfg.pin -or -not $cfg.gamePin -or $cfg.pin -eq $cfg.gamePin) { throw '请先完成主机配对配置' }
  $tls = 'false'
  if ($cfg.lanTls) {
    [void](Get-PrivateLan $cfg)
    $httpAddr = "$($cfg.lanIp):$($cfg.httpPort)"; $udpAddr = "$($cfg.lanIp):$($cfg.udpPort)"
    $ipsFromIf = 'false'; $extraHosts = "[`"$($cfg.lanIp)`"]"
    $tls = 'true'
  } elseif ($ts) {
    # HTTPS 转发没配成的话，HTTP 直接绑在 Tailscale 地址上（tailnet 里的设备仍能用 http 打开自带的播放页）。
    if ($cfg.tailnetHttps) { $httpAddr = "127.0.0.1:$($cfg.httpPort)" } else { $httpAddr = "$($ts.ip4):$($cfg.httpPort)" }
    $udpAddr = "$($ts.ip4):$($cfg.udpPort)"
    $ipsFromIf = 'false'; $extraHosts = "[`"$($ts.ip4)`"]"
  } else {
    # 没有 Tailscale 也没开局域网：只有本机能看（用来自检）。
    $httpAddr = "127.0.0.1:$($cfg.httpPort)"; $udpAddr = "127.0.0.1:$($cfg.udpPort)"
    $ipsFromIf = 'false'; $extraHosts = '["127.0.0.1"]'
  }
  $ps = (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')
  $cast = Join-Path $PSScriptRoot 'cast.ps1'
  # YAML 单引号字符串里，单引号写成两个。路径里的反斜杠在单引号字符串里不用转义。
  $cmdGame = ("`"$ps`" -NoProfile -ExecutionPolicy Bypass -File `"$cast`" -Source game") -replace "'", "''"
  $cmdScreen = ("`"$ps`" -NoProfile -ExecutionPolicy Bypass -File `"$cast`" -Source screen") -replace "'", "''"
  $logFile = (Join-Path $script:LogDir 'mediamtx.log') -replace "'", "''"
  $yml = @"
# 由 scripts/common.ps1 的 Write-MediamtxConfig 生成；改 config.json 之后重新运行 start 即可，别手改这个文件。
logLevel: info
logDestinations: [file]
logFile: '$logFile'

rtsp: true
rtspAddress: 127.0.0.1:$($cfg.rtspPort)
rtspTransports: [tcp]
rtmp: false
hls: false
srt: false
moq: false
ui: false
api: false
metrics: false
pprof: false
playback: false

webrtc: true
webrtcAddress: '$httpAddr'
webrtcEncryption: $tls
webrtcServerKey: server.key
webrtcServerCert: server.crt
webrtcAllowOrigins: ["https://fangzhangmnm.github.io", "https://*.weebpaint.com"]
webrtcLocalUDPAddress: '$udpAddr'
webrtcLocalTCPAddress: ''
webrtcIPsFromInterfaces: $ipsFromIf
webrtcAdditionalHosts: $extraHosts
webrtcICEServers2: []

authMethod: internal
authInternalUsers:
  - user: publisher
    pass: '$($cfg.publishSecret)'
    ips: ["127.0.0.1", "::1"]
    permissions:
      - action: publish
  - user: viewer
    pass: '$($cfg.gamePin)'
    ips: []
    permissions:
      - action: read
        path: game
"@
  if (-not $cfg.lanTls) {
    $yml += @"

  - user: viewer
    pass: '$($cfg.pin)'
    ips: ["127.0.0.1", "::1", "100.64.0.0/10", "fd7a:115c:a1e0::/48"]
    permissions:
      - action: read
        path: screen
      - action: read
        path: game
"@
  }
  $yml += @"


pathDefaults:
  record: false
  overridePublisher: false

paths:
  game:
    runOnDemand: '$cmdGame'
    runOnDemandRestart: false
    runOnDemandStartTimeout: 8s
    runOnDemandCloseAfter: 10s
"@
  if (-not $cfg.lanTls) {
    $yml += @"

  screen:
    runOnDemand: '$cmdScreen'
    runOnDemandRestart: false
    runOnDemandStartTimeout: 8s
    runOnDemandCloseAfter: 10s
"@
  }
  [System.IO.File]::WriteAllText($script:YmlPath, $yml, (New-Object System.Text.UTF8Encoding($false)))
}

# --- 进程 ---
function Get-KitMediamtxProcess {
  $list = @(Get-CimInstance Win32_Process -Filter "Name='mediamtx.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -eq $script:Mediamtx })
  return $list
}
function Stop-KitProcesses {
  foreach ($p in (Get-KitMediamtxProcess)) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch { } }
  $ff = @(Get-CimInstance Win32_Process -Filter "Name='ffmpeg.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -eq $script:Ffmpeg })
  foreach ($p in $ff) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch { } }
  $me = $PID
  $casts = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ProcessId -ne $me -and $_.CommandLine -like "*$(Join-Path $PSScriptRoot 'cast.ps1')*" })
  foreach ($p in $casts) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch { } }
  if (Test-Path $script:PidPath) { Remove-Item $script:PidPath -Force -ErrorAction SilentlyContinue }
}
# 托盘图标那个进程（按命令行里的脚本路径认）。
function Stop-KitTray {
  $me = $PID
  $trays = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ProcessId -ne $me -and $_.CommandLine -like "*$(Join-Path $PSScriptRoot 'tray.ps1')*" })
  foreach ($p in $trays) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch { } }
}
function Start-KitTray([switch]$NoStart) {
  $a = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $PSScriptRoot 'tray.ps1')`""
  if ($NoStart) { $a += ' -NoStart' }
  Start-Process -FilePath $script:PowerShellExe -ArgumentList $a -WindowStyle Hidden
}

# 建一个快捷方式。WScript.Shell 遇到路径里的非 ASCII 字符可能出错，所以先在临时目录里用 ASCII 名字建好，再挪到位、改成要的名字。
# 目标一律是 powershell.exe 加脚本路径（都是 ASCII），不直接指向中文名的 .cmd。
function New-KitShortcut([string]$dir, [string]$name, [string]$scriptName, [string]$scriptArgs = '', [switch]$Hidden) {
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
  $tmp = Join-Path $env:TEMP ('rh-' + [guid]::NewGuid().ToString('N') + '.lnk')
  $ws = New-Object -ComObject WScript.Shell
  $lnk = $ws.CreateShortcut($tmp)
  $lnk.TargetPath = $script:PowerShellExe
  $a = '-NoProfile -ExecutionPolicy Bypass'
  if ($Hidden) { $a += ' -WindowStyle Hidden' }
  $a += " -File `"$(Join-Path $PSScriptRoot $scriptName)`""
  if ($scriptArgs) { $a += " $scriptArgs" }
  $lnk.Arguments = $a
  $lnk.WorkingDirectory = $script:KitRoot
  $lnk.WindowStyle = $(if ($Hidden) { 7 } else { 1 })
  $lnk.Description = 'RealHome PC Screen'
  $lnk.Save()
  $final = Join-Path $dir "$name.lnk"
  if (Test-Path -LiteralPath $final) { Remove-Item -LiteralPath $final -Force }
  Move-Item -LiteralPath $tmp -Destination $final -Force
  return $final
}

function Start-KitMediamtx {
  if (-not (Test-Path $script:LogDir)) { New-Item -ItemType Directory -Path $script:LogDir | Out-Null }
  $p = Start-Process -FilePath $script:Mediamtx -ArgumentList "`"$script:YmlPath`"" -WorkingDirectory $script:KitRoot -WindowStyle Hidden -PassThru
  [System.IO.File]::WriteAllText($script:PidPath, [string]$p.Id)
  return $p
}

# MediaMTX 的 HTTP 在本机上该用哪个地址去探（和 Write-MediamtxConfig 里绑的地址对应）。
function Get-KitLocalHttpHost($cfg, $ts) {
  if ($cfg.lanTls) { return $cfg.lanIp }
  if ($ts -and -not $cfg.tailnetHttps) { return $ts.ip4 }
  return '127.0.0.1'
}
# 探一下本机的 MediaMTX 起来没有：端口连得上就算（自带的播放页要口令，会回 401，所以不看状态码）。
function Test-KitHttp($cfg, $ts, [int]$timeoutSec = 10) {
  $h = Get-KitLocalHttpHost $cfg $ts
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  while ((Get-Date) -lt $deadline) {
    $c = New-Object System.Net.Sockets.TcpClient
    try {
      $ar = $c.BeginConnect($h, [int]$cfg.httpPort, $null, $null)
      if ($ar.AsyncWaitHandle.WaitOne(1500) -and $c.Connected) { $c.Close(); return $true }
    } catch { } finally { try { $c.Close() } catch { } }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

# 「只抓一个窗口」自检：开一个小窗口（看得见，几秒后自己关），里面一个来回动的方块，用窗口采集抓它 20 帧、编码后丢弃。
# 窗口采集只在画面有变化时出帧，所以要一个会动的窗口才测得出来。返回 @{ ok; detail }。
# $Opacity 只给测试用（正常安装时窗口是看得见的）。
function Test-WindowCapture($cfg, $plan, [double]$Opacity = 1.0) {
  $form = $null; $p = $null
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'RealHome PC Screen'
    $form.StartPosition = 'CenterScreen'
    $form.ClientSize = New-Object System.Drawing.Size(480, 200)
    $form.FormBorderStyle = 'FixedToolWindow'
    $form.TopMost = ($Opacity -ge 1.0)
    $form.ShowInTaskbar = $false
    $form.BackColor = [System.Drawing.Color]::FromArgb(24, 26, 30)
    $form.Opacity = $Opacity
    $label = New-Object System.Windows.Forms.Label
    $label.Text = '正在自检窗口采集，几秒后自动关闭…'
    $label.ForeColor = [System.Drawing.Color]::White
    $label.AutoSize = $true
    $label.Location = New-Object System.Drawing.Point(16, 16)
    $form.Controls.Add($label)
    $bar = New-Object System.Windows.Forms.Panel
    $bar.Size = New-Object System.Drawing.Size(60, 60)
    $bar.BackColor = [System.Drawing.Color]::FromArgb(232, 160, 60)
    $bar.Location = New-Object System.Drawing.Point(0, 100)
    $form.Controls.Add($bar)
    $form.Show()
    [System.Windows.Forms.Application]::DoEvents()
    $hwnd = $form.Handle.ToInt64()

    $ffArgs = Get-FfmpegArgs $plan "gfxcapture=hwnd=${hwnd}:max_framerate=30:capture_cursor=0" @('-f', 'null', '-') @('-frames:v', '20')
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $script:Ffmpeg
    $psi.Arguments = Join-CommandLine $ffArgs
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not $p.HasExited -and $sw.Elapsed.TotalSeconds -lt 12) {
      $bar.Left = [int](($sw.Elapsed.TotalMilliseconds * 0.25) % 420)
      [System.Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 15
    }
    if (-not $p.HasExited) { try { $p.Kill() } catch { }; return @{ ok = $false; detail = 'timeout (no frames captured)' } }
    return @{ ok = ($p.ExitCode -eq 0); detail = "exit code $($p.ExitCode) after $([int]$sw.Elapsed.TotalMilliseconds) ms" }
  } catch {
    # 自检出错时保守关闭游戏窗口。
    if ($p -and -not $p.HasExited) { try { $p.Kill() } catch { } }
    return @{ ok = $false; detail = "self-test error: $($_.Exception.Message)" }
  } finally {
    if ($form) { try { $form.Close(); $form.Dispose() } catch { } }
  }
}

# --- 助手程序集（找窗口、子进程随父进程一起结束）---
# 安装时编译成 helper.dll，之后每次采集直接载入（省掉每次现编译的一秒）。
function Get-HelperSource {
  return @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace RealHomeScreen {
  public class WindowInfo {
    public long Hwnd; public string Exe; public string Title; public string ClassName;
    public bool Foreground; public bool CoversMonitor; public int Width; public int Height;
  }

  public static class Windows {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder s, ref uint n);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cb; public RECT rcMonitor; public RECT rcWork; public uint flags; }

    static string ExeName(uint pid) {
      IntPtr p = OpenProcess(0x1000, false, pid);          // PROCESS_QUERY_LIMITED_INFORMATION
      if (p == IntPtr.Zero) return "";
      try {
        StringBuilder sb = new StringBuilder(1024); uint n = (uint)sb.Capacity;
        if (!QueryFullProcessImageName(p, 0, sb, ref n)) return "";
        string full = sb.ToString(); int i = full.LastIndexOf('\\');
        return i >= 0 ? full.Substring(i + 1) : full;
      } finally { CloseHandle(p); }
    }

    // 所有看得见、没最小化、有标题的顶层窗口。
    public static List<WindowInfo> List() {
      SetProcessDPIAware();                                // 窗口和显示器的矩形都按物理像素比
      List<WindowInfo> list = new List<WindowInfo>();
      IntPtr fg = GetForegroundWindow();
      EnumWindows(delegate (IntPtr h, IntPtr l) {
        if (!IsWindowVisible(h) || IsIconic(h)) return true;
        int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4);      // DWMWA_CLOAKED
        if (cloaked != 0) return true;
        StringBuilder t = new StringBuilder(512); GetWindowText(h, t, t.Capacity);
        if (t.Length == 0) return true;
        StringBuilder c = new StringBuilder(256); GetClassName(h, c, c.Capacity);
        uint pid; GetWindowThreadProcessId(h, out pid);
        RECT r; if (!GetWindowRect(h, out r)) return true;
        WindowInfo w = new WindowInfo();
        w.Hwnd = h.ToInt64(); w.Title = t.ToString(); w.ClassName = c.ToString(); w.Exe = ExeName(pid);
        w.Foreground = (h == fg); w.Width = r.R - r.L; w.Height = r.B - r.T;
        IntPtr m = MonitorFromWindow(h, 2);
        MONITORINFO mi = new MONITORINFO(); mi.cb = Marshal.SizeOf(typeof(MONITORINFO));
        if (GetMonitorInfo(m, ref mi)) {
          w.CoversMonitor = r.L <= mi.rcMonitor.L && r.T <= mi.rcMonitor.T && r.R >= mi.rcMonitor.R && r.B >= mi.rcMonitor.B;
        }
        list.Add(w);
        return true;
      }, IntPtr.Zero);
      return list;
    }

    // 第二个参数仅为兼容旧签名。绝不根据窗口是否全屏扩大范围。
    public static WindowInfo Pick(string[] exeNames, bool allowFullscreen) {
      List<WindowInfo> list = List();
      WindowInfo best = null;
      foreach (WindowInfo w in list) {
        foreach (string e in exeNames) {
          if (e != null && e.Length > 0 && string.Equals(w.Exe, e, StringComparison.OrdinalIgnoreCase)) {
            if (best == null || (w.Foreground && !best.Foreground) || (w.Foreground == best.Foreground && (long)w.Width * w.Height > (long)best.Width * best.Height)) best = w;
          }
        }
      }
      return best;
    }
  }

  // 把子进程放进一个「句柄一关就全杀」的作业里：这个进程（包括被强行结束时）一没，子进程跟着没。
  // MediaMTX 停采集时只结束它直接启动的那个进程，没有这一层的话 ffmpeg 会留下来接着抓。
  public static class Job {
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint len);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [StructLayout(LayoutKind.Sequential)] struct BASIC { public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags; public UIntPtr MinWS, MaxWS; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint PriorityClass, SchedulingClass; }
    [StructLayout(LayoutKind.Sequential)] struct IOC { public ulong a, b, c, d, e, f; }
    [StructLayout(LayoutKind.Sequential)] struct EXT { public BASIC Basic; public IOC Io; public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed; }
    static IntPtr job = IntPtr.Zero;
    public static bool Attach(Process p) {
      if (job == IntPtr.Zero) {
        job = CreateJobObject(IntPtr.Zero, null);
        EXT info = new EXT(); info.Basic.LimitFlags = 0x2000;              // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        int len = Marshal.SizeOf(typeof(EXT)); IntPtr mem = Marshal.AllocHGlobal(len);
        try { Marshal.StructureToPtr(info, mem, false); if (!SetInformationJobObject(job, 9, mem, (uint)len)) return false; }
        finally { Marshal.FreeHGlobal(mem); }
      }
      return AssignProcessToJobObject(job, p.Handle);
    }
  }
}
'@
}
function Build-Helper {
  if (Test-Path $script:HelperDll) { Remove-Item $script:HelperDll -Force }
  Add-Type -TypeDefinition (Get-HelperSource) -OutputAssembly $script:HelperDll -OutputType Library
}
function Import-Helper {
  if (-not ('RealHomeScreen.Windows' -as [type])) {
    if (Test-Path $script:HelperDll) { Add-Type -Path $script:HelperDll }
    else { Add-Type -TypeDefinition (Get-HelperSource) }
  }
}
