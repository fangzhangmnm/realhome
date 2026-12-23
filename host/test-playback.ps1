# GPT-6（小版本、变体未知）· Codex · 2026-12-23
# Only called by test-screen.ps1 -Playback in a loopback-only fixture with capture hooks removed.
if (-not $Playback -or !$text.Contains("runOnDemand: ''") -or $text.Contains('cast.ps1') -or $origin -ne "http://127.0.0.1:$webPort") { throw 'Requires test-screen.ps1 -Playback' }
$edge = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
$whep = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\src\pcScreenWhep.js'))
$page = @"
<!doctype html><meta charset="utf-8"><video muted autoplay playsinline></video>
<script type=module>
$whep
const video = document.querySelector("video");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function watch(ms) {
  const c = await whepConnect({url:"http://127.0.0.1:$($cfg.httpPort)/game/whep",user:"viewer",pass:"$($cfg.gamePin)"});
  try {
    video.srcObject = c.stream;
    await video.play();
    await wait(ms);
    const sample = await c.progress();
    return sample.width === 1280 && sample.height === 720 && sample.frames > 5 ? sample.frames : 0;
  } finally { video.srcObject = null; await c.close(); }
}
try {
  const a = await watch(3500);
  const b = await watch(900);
  await fetch('/result/' + a + '/' + b);
} catch (e) { await fetch('/error/' + (e.kind || e.name) + '/' + (e.status || 0)); }
</script>
"@
function New-TestProcess([string]$exe,[string[]]$parts) {
  $psi = New-Object Diagnostics.ProcessStartInfo
  $psi.FileName = $exe
  $psi.Arguments = Join-CommandLine $parts
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.WorkingDirectory = $testDir
  return [Diagnostics.Process]::Start($psi)
}
$http = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$webPort)
$profile = Join-Path $testDir 'edge-test-profile'
$web = $null; $publisher = $null
try {
  $http.Start()
  $web = New-TestProcess $edge @('--headless=new',"--user-data-dir=$profile",'--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run','--no-default-browser-check','--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',$origin)
  $until = (Get-Date).AddSeconds(22)
  $result = ''
  $read = $http.AcceptTcpClientAsync()
  while (!$result -and (Get-Date) -lt $until) {
    if (!$read.Wait(200)) { continue }
    $client = $read.Result
    $read = $http.AcceptTcpClientAsync()
    try {
      $client.ReceiveTimeout = 1500
      $stream = $client.GetStream()
      $reader = [IO.StreamReader]::new($stream)
      try { $line = $reader.ReadLine() } catch { continue }
      if (!$line) { continue }
      while ($reader.ReadLine()) { }
      $body = ''
      if ($line -match '^GET / HTTP/') {
        if (!$publisher) {
          $plan = Get-EncoderPlan $cfg amf -Game
          $graph = "testsrc2=size=1280x720:rate=60:duration=14,select='not(between(n,90,149))',format=bgra,realtime"
          $url = "rtsp://publisher:$($cfg.publishSecret)@127.0.0.1:$($cfg.rtspPort)/game"
          $ff = Get-FfmpegArgs $plan $graph @('-f','rtsp','-rtsp_transport','tcp',$url)
          $publisher = New-TestProcess $script:Ffmpeg $ff
          Start-Sleep -Milliseconds 550
        }
        $body = $page
      } elseif ($line -match '^GET /((?:result|error)/[A-Za-z0-9-]+/\d+) HTTP/') { $result = $Matches[1] }
      $buf = [Text.Encoding]::UTF8.GetBytes($body)
      $h = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: text/html; charset=utf-8`r`nCache-Control: no-store`r`nContent-Length: $($buf.Length)`r`nConnection: close`r`n`r`n")
      $stream.Write($h,0,$h.Length); $stream.Write($buf,0,$buf.Length)
    } finally { $client.Close() }
  }
  if ($result -notmatch '^result/[1-9]\d*/[1-9]\d*$') { throw "Headless WHEP failed $result" }
  Write-Output "OK Edge WHEP decoded 1280x720, fresh sessions $result"
} finally {
  $http.Stop()
  foreach ($child in @($publisher,$web)) { if ($child -and !$child.HasExited) { $child.Kill(); [void]$child.WaitForExit(3000) } }
  for ($i=0; $i -lt 12 -and (Test-Path -LiteralPath $profile); $i++) {
    Start-Sleep -Milliseconds 300
    try { [IO.Directory]::Delete($profile,$true) } catch { }
  }
}
