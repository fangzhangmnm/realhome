# RealHome PC 屏幕 · 按需采集。created 2026-12-22 by Claude Fable 5.2
# 由 MediaMTX 在「有人来看、而且还没在发布」时启动；没人看了由 MediaMTX 结束它。
#   -Source game    抓游戏窗口（只抓那一个窗口的内容）
#   -Source screen  抓整块显示器
# 退出码：0 = 采集正常结束（窗口关了）；3 = 没有可抓的窗口；其他 = ffmpeg 的退出码。
param([Parameter(Mandatory = $true)][ValidateSet('game', 'screen')][string]$Source)

. (Join-Path $PSScriptRoot 'common.ps1')
$cfg = Get-KitConfig
if (-not (Test-Path $script:LogDir)) { New-Item -ItemType Directory -Path $script:LogDir | Out-Null }
$log = Join-Path $script:LogDir "cast-$Source.log"
if (Test-Path $log) { Move-Item -Force $log "$log.prev" }
function Write-Log([string]$s) { Add-Content -Path $log -Encoding UTF8 -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $s) }

try {
  Import-Helper
  $plan = Get-EncoderPlan $cfg ([string]$cfg.encoder)
  if (-not $plan) { $plan = Get-EncoderPlan $cfg 'x264' }
  $fps = [int]$cfg.fps

  if ($Source -eq 'screen') {
    $src = "ddagrab=output_idx=$([int]$cfg.screenOutput):framerate=${fps}:draw_mouse=1"
    Write-Log "整屏：显示器 $($cfg.screenOutput)，编码方案 $($plan.name)"
  } else {
    $w = [RealHomeScreen.Windows]::Pick([string[]]@($cfg.games), [bool]$cfg.autoFullscreen)
    if (-not $w) { Write-Log '没有可抓的窗口（名单里的程序都没开，也没有占满屏幕的前台窗口）'; exit 3 }
    if ($cfg.windowCaptureOk -eq $false) {
      # 这台机器上窗口采集自检没过：窗口占满整块屏幕时改抓那块屏幕，否则放弃。
      if (-not $w.CoversMonitor) { Write-Log "窗口采集不可用，而 $($w.Exe) 没有占满屏幕"; exit 3 }
      $src = "ddagrab=output_idx=$([int]$cfg.screenOutput):framerate=${fps}:draw_mouse=1"
      Write-Log "游戏窗口（改抓整屏）：$($w.Exe)，编码方案 $($plan.name)"
    } else {
      $src = "gfxcapture=hwnd=$($w.Hwnd):max_framerate=${fps}:capture_cursor=1"
      Write-Log "游戏窗口：$($w.Exe) $($w.Width)x$($w.Height)，编码方案 $($plan.name)"
    }
  }

  $url = "rtsp://publisher:$($cfg.publishSecret)@127.0.0.1:$([int]$cfg.rtspPort)/$Source"
  $ffArgs = Get-FfmpegArgs $plan $src @('-f', 'rtsp', '-rtsp_transport', 'tcp', $url)

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $script:Ffmpeg
  $psi.Arguments = Join-CommandLine $ffArgs
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardError = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  # 这个脚本被结束时（MediaMTX 停采集就是直接结束它），ffmpeg 跟着结束。
  if (-not [RealHomeScreen.Job]::Attach($p)) { Write-Log '警告：没能把 ffmpeg 放进作业，停采集时它可能留下来' }
  $n = 0
  while (($line = $p.StandardError.ReadLine()) -ne $null) {
    if ($n -lt 400) { Write-Log "ffmpeg: $line"; $n++ }
  }
  $p.WaitForExit()
  Write-Log "ffmpeg 结束，退出码 $($p.ExitCode)"
  exit $p.ExitCode
} catch {
  Write-Log "出错：$($_.Exception.Message)"
  exit 1
}
