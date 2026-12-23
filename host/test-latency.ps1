# GPT-6（小版本、变体未知）· Codex · 2026-12-23
# Synthetic only. PS5.1, packed FFmpeg 9.1. No desktop, camera, private config, or real service.
param([Parameter(Mandatory=$true)][string]$Kit,[int]$Rounds=1,
      [ValidateSet('640x360','1920x1080')][string]$Size='640x360',[switch]$Jitter)
. "$Kit\scripts\common.ps1"
$c = Get-KitDefaults
$c.bitrateKbps = 15000
function Percentile($values,[double]$q) {
  $sorted = @($values | Sort-Object)
  if (!$sorted.Count) { throw 'no samples' }
  return $sorted[[int][math]::Floor(($sorted.Count-1)*$q)]
}
function Measure-Run([bool]$low,[string]$mode) {
  $l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
  $l.Start()
  $url = "rtsp://127.0.0.1:$($l.LocalEndpoint.Port)/fixture"
  $l.Stop()
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = $script:Ffmpeg
  $info.Arguments = "-hide_banner -loglevel info -nostdin -rtsp_flags listen -listen_timeout 6 -rtsp_transport tcp -i $url -map 0:v -vf showinfo=checksum=0 -fps_mode:v passthrough -f null -"
  $info.CreateNoWindow = $true
  $info.UseShellExecute = $false
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $rx = [Diagnostics.Process]::Start($info)
  $out = $rx.StandardOutput.ReadToEndAsync()
  $err = $rx.StandardError.ReadToEndAsync()
  try {
    Start-Sleep -Milliseconds 350
    # 3 s at 60 Hz. Discard frames 60..119 BEFORE capture/encode while preserving wall time and PTS.
    $cadence = if ($Jitter) { "settb=1/90000,setpts='PTS+if(eq(mod(N,2),1),350,0)'," } else { '' }
    $c.gameLowDelay = $low
    $c.gamePassthrough = $mode -eq 'passthrough'
    $plan = Get-EncoderPlan $c amf -Game
    $graph = "testsrc2=size=${Size}:rate=60:duration=3,${cadence}select='not(between(n,60,119))',format=bgra,realtime,$($plan.chain)"
    $a = @('-hide_banner','-loglevel','time+info','-nostdin','-debug_ts','-nostats','-progress','pipe:1','-f','lavfi','-i',$graph) + $plan.enc
    if ($mode -eq 'vfr') { $a += @('-fps_mode:v','vfr') }
    $a += @('-f','rtsp','-rtsp_transport','tcp',$url)
    $r = Invoke-Hidden $script:Ffmpeg (Join-CommandLine $a) 12
    if ($r.code -ne 0) { throw (($r.output -split '\r?\n'| Select-Object -Last 12) -join ' ') }
    if (!$rx.WaitForExit(4000)) { throw 'RTSP receiver timeout' }
    if ($rx.ExitCode -ne 0) { throw $err.Result }
    $frames = @($err.Result -split '\r?\n' | Where-Object {$_ -match 'Parsed_showinfo.* n:\s*\d+'})
    $keys = @($frames | Where-Object {$_ -match 'iskey:1'})
    $keyTimes = ($keys | ForEach-Object { if ($_ -match 'pts_time:([0-9.]+)') { $Matches[1] } }) -join ','
    $dupRecords = [regex]::Matches($r.stdout,'dup_frames=(\d+)')
    if (!$dupRecords.Count) { throw 'missing progress' }
    $dup = [int]$dupRecords[$dupRecords.Count-1].Groups[1].Value
    $before = @{}; $values = @(); $gap = -1; $last = -1; $count = 0; $nonmono=0
    foreach ($line in $r.output -split '\r?\n') {
      if ($line -notmatch '^(\d\d:\d\d:\d\d\.\d+) .*encoder (<-|->) type:video (?:pkt|frame)_pts:(-?\d+) (?:pkt|frame)_pts_time:([0-9.]+)') { continue }
      $when = [timespan]::Parse($Matches[1],[cultureinfo]::InvariantCulture).TotalMilliseconds
      $dir = $Matches[2]; $pts = $Matches[3]; $n = [math]::Round([double]$Matches[4] * 60)
      if ($dir -eq '<-') { $before[$pts]=$when; continue }
      if ([long]$pts -le $last) { $nonmono++ }
      $last = [long]$pts; $count++
      if (!$before.ContainsKey($pts)) { throw 'unmatched timestamp' }
      $ms = $when - $before[$pts]
      if ($ms -lt 0) { throw 'clock changed' }
      if ($n -eq 59) { $gap = $ms }
      if (($n -ge 15 -and $n -lt 59) -or ($n -ge 135 -and $n -lt 179)) { $values += $ms }
    }
    $p50 = Percentile $values 0.50; $p95 = Percentile $values 0.95
    $bytes = 0; $fillBytes = 0
    foreach ($m in [regex]::Matches($r.output, 'muxer <- pts:[^ ]+ pts_time:([0-9.]+).*? size:(\d+)')) {
      $bytes += [int]$m.Groups[2].Value
      if ([double]$m.Groups[1].Value -ge 1 -and [double]$m.Groups[1].Value -lt 2) { $fillBytes += [int]$m.Groups[2].Value }
    }
    if ($keys.Count -gt 5) { $keyTimes = "$($keys.Count) total" }
    "low=$low mode=$mode encoded=$count decoded=$($frames.Count) keys=$keyTimes bytes=$bytes gapBytes=$fillBytes dup=$dup nonmono=$nonmono steady_p50=$p50 steady_p95=$p95 last_before_gap_ms=$gap"
    if ($err.Result -match 'Error while decoding|corrupt|missing picture|non monotonically|Invalid NAL') { throw 'decoder or timestamp error' }
    if ($frames.Count -ne $count -or $nonmono -or $gap -lt 0 -or $values.Count -lt 70) { throw 'unexpected frame count or timestamp' }
    if ($mode -eq 'passthrough' -and ($count -ne 120 -or $dup -ne 0 -or $keys.Count -ne 2)) { throw 'expected exactly 120 frames without duplicates' }
    if ($r.output -match 'Non-monoton|invalid DTS|timestamp discontinuity') { throw 'timestamp error' }
  } finally { if (!$rx.HasExited) { $rx.Kill(); [void]$rx.WaitForExit(3000) } }
}
for ($i=0; $i -lt $Rounds; $i++) {
  Measure-Run $false auto
  Measure-Run $true auto
  Measure-Run $false passthrough
  Measure-Run $true passthrough
  Measure-Run $true vfr
}
