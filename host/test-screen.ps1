# GPT-6（小版本、变体未知）· Codex · 2026-12-23
# 用 pack.sh 的全新、未安装、无 config.json 的包验证。只在回环开临时端口，绝不运行 cast。
param([Parameter(Mandatory=$true)][string]$Kit,[switch]$Playback)
$ErrorActionPreference = 'Stop'
if ((Test-Path "$Kit\config.json") -or (Test-Path "$Kit\mediamtx.yml")) { throw 'Use a fresh, unconfigured kit' }
. "$Kit\scripts\common.ps1"
foreach ($f in Get-ChildItem "$Kit\scripts\*.ps1") {
  $errors = $null
  [void][Management.Automation.Language.Parser]::ParseFile($f.FullName,[ref]$null,[ref]$errors)
  if ($errors) { throw "$($f.Name) $errors" }
}
Import-Helper
$cfg = Get-KitDefaults
# Game settings must not alter full desktop or non-AMF encoders.
foreach ($encoder in 'amf','nvenc','qsv','mf','x264') {
  $desk = (Get-EncoderPlan $cfg $encoder).enc
  $game = (Get-EncoderPlan $cfg $encoder -Game).enc
  if ($encoder -eq 'amf') {
    if ($game -notcontains '+low_delay' -or $game -notcontains 'passthrough' -or $game -notcontains '1:90000') { throw 'game AMF settings' }
    if ($desk -contains '+low_delay' -or $desk -contains 'passthrough') { throw 'desktop changed' }
    $cfg.gameLowDelay = $false; $cfg.gamePassthrough = $false
    $game = (Get-EncoderPlan $cfg $encoder -Game).enc
    $cfg.gameLowDelay = $true; $cfg.gamePassthrough = $true
  }
  if (($desk -join ' ') -ne ($game -join ' ')) { throw "unexpected encoder change $encoder" }
}
$cfg.lan = $true
$cfg.pin = '111111'
Initialize-ViewerPins $cfg
if ($cfg.lan -or $cfg.pin -eq '111111' -or $cfg.pin -eq $cfg.gamePin) { throw 'migration' }
$cfg.publishSecret = New-RandomToken 16
function Get-FreePort {
  $l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
  $l.Start()
  try { return $l.LocalEndpoint.Port } finally { $l.Stop() }
}
$cfg.httpPort = Get-FreePort
$cfg.rtspPort = Get-FreePort
$udp = [Net.Sockets.UdpClient]::new([Net.IPEndPoint]::new([Net.IPAddress]::Loopback,0))
$cfg.udpPort = $udp.Client.LocalEndPoint.Port
$udp.Close()
function Check-Config {
  $r = Invoke-Hidden $script:Mediamtx "--validate-conf=`"$script:YmlPath`"" 8
  if ($r.code -ne 0) { throw $r.output }
}
# Stub the NIC check and validate TLS config without starting any LAN listener.
function Get-PrivateLan($cfg) { return @{Name='test'} }
$cfg.lanTls = $true; $cfg.lanIp = '192.168.42.42'
Write-MediamtxConfig $cfg $null
Check-Config
$text = [IO.File]::ReadAllText($script:YmlPath)
if ($text -match 'path: screen|Source screen|(?m)^  screen:' -or $text -notmatch 'webrtcEncryption: true' -or $text -notmatch "192.168.42.42:$($cfg.httpPort)") { throw 'LAN scope' }
$cfg.lanTls = $false
$cfg.tailnetHttps = $true
Write-MediamtxConfig $cfg @{ip4='100.96.0.42'}
Check-Config
$text = [IO.File]::ReadAllText($script:YmlPath)
if (!$text.Contains("webrtcAddress: '127.0.0.1:$($cfg.httpPort)'") -or !$text.Contains("webrtcLocalUDPAddress: '100.96.0.42:$($cfg.udpPort)'")) { throw 'tailnet binding' }
Write-MediamtxConfig $cfg $null
$text = [IO.File]::ReadAllText($script:YmlPath) -replace '(?m)^    runOnDemand: .+$', "    runOnDemand: ''"
if ($text.Contains('cast.ps1') -or $text -match '192.168|100.96' -or !$text.Contains("webrtcLocalUDPAddress: '127.0.0.1:$($cfg.udpPort)'")) { throw 'not isolated' }
if ($Playback) {
  $webPort = Get-FreePort
  $origin = "http://127.0.0.1:$webPort"
  $text = $text -replace '(?m)^webrtcAllowOrigins:.*$', "webrtcAllowOrigins: [`"$origin`"]"
}
[IO.File]::WriteAllText($script:YmlPath,$text)
Check-Config
function Check-Read($path,$pin,$expected) {
  $req = [Net.HttpWebRequest]::Create("http://127.0.0.1:$($cfg.httpPort)/$path/")
  $req.Proxy = $null; $req.AllowAutoRedirect = $false; $req.Timeout = 4000
  $req.Headers['Authorization'] = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("viewer:$pin"))
  try { $res = $req.GetResponse() } catch { $res = $_.Exception.GetBaseException().Response }
  if (-not $res) { throw 'no response' }
  $code = [int]$res.StatusCode; $res.Close()
  if ($code -ne $expected) { throw "$path got $code expected $expected" }
}
[void][IO.Directory]::CreateDirectory($script:LogDir)
$info = New-Object Diagnostics.ProcessStartInfo
$info.FileName = $script:Mediamtx
# Windows 文件监听不支持 WSL 的 UNC 路径。用唯一的本机临时目录。
$testDir = Join-Path $env:TEMP ('realhome-loop-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($testDir)
$conf = Join-Path $testDir 'test.yml'
Copy-Item -LiteralPath $script:YmlPath -Destination $conf
$info.Arguments = '"'+$conf+'"'
$info.WorkingDirectory = $testDir
$info.CreateNoWindow = $true
$info.UseShellExecute = $false
$p = [Diagnostics.Process]::Start($info)
try {
  if (!(Test-KitHttp $cfg $null 5) -or $p.HasExited) { throw 'temporary server failed' }
  Check-Read game $cfg.gamePin 200
  Check-Read screen $cfg.gamePin 401
  Check-Read screen $cfg.pin 200
  Check-Read game $cfg.pin 200
  Check-Read game 'invalid' 401
  if ($Playback) { . "$PSScriptRoot\test-playback.ps1" }
  Write-Output 'OK PS5 scripts + helper, migration, TLS/game, tailnet, loopback MediaMTX access matrix'
} finally {
  if (!$p.HasExited) { $p.Kill(); [void]$p.WaitForExit(4000) }
  [IO.File]::Delete($conf)
  [IO.Directory]::Delete($testDir)
}
