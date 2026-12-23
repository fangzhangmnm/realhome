# RealHome PC 屏幕 · 生成并打开「配对信息」页（地址、口令、怎么用）。created 2026-12-22 by Claude Fable 5.2
#   -NoOpen  只生成，不打开浏览器
param([switch]$NoOpen)

. (Join-Path $PSScriptRoot 'common.ps1')
$cfg = Get-KitConfig
$ts = Get-TailscaleInfo
$lanIps = @(Get-LanAddresses)
$running = (@(Get-KitMediamtxProcess).Count -gt 0)

function Esc([string]$s) { return [System.Net.WebUtility]::HtmlEncode($s) }

$tailnetAddr = ''
if ($ts) {
  if ($cfg.tailnetHttps) { $tailnetAddr = "https://$($ts.dnsName):$($cfg.httpsPort)" }
  else { $tailnetAddr = "http://$($ts.ip4):$($cfg.httpPort)" }
}
$rows = ''
if ($tailnetAddr) {
  $rows += "<tr><th>tailnet 里的设备<br><small>iPad、别的电脑、装了 Tailscale 的头显</small></th><td><code>$(Esc $tailnetAddr)</code><br><small>游戏窗口和整个屏幕都能看</small></td></tr>"
} else {
  $rows += "<tr><th>tailnet 里的设备</th><td>这台电脑上的 Tailscale 没在运行，这一行暂时没有地址。</td></tr>"
}
if ($cfg.lan) {
  if ($lanIps.Count -gt 0) {
    $list = ($lanIps | ForEach-Object { "<code>http://$(Esc $_):$($cfg.httpPort)</code>" }) -join '<br>'
    $rows += "<tr><th>局域网里的设备<br><small>没装 Tailscale 的 Quest</small></th><td>$list<br><small>只能看游戏窗口。这个地址是路由器分的，变了要重填；在路由器里给这台电脑固定地址可以避免。</small></td></tr>"
  } else {
    $rows += "<tr><th>局域网里的设备</th><td>已放行，但现在没找到局域网地址（没连网？）。</td></tr>"
  }
} else {
  $rows += "<tr><th>局域网里的设备<br><small>没装 Tailscale 的 Quest</small></th><td>还没放行。要用的话，运行这个文件夹里的 <b>允许局域网设备观看.cmd</b>（会弹一次管理员确认，给防火墙加两条只对本地子网开放的规则）。</td></tr>"
}

$status = if ($running) { '正在待命（有人来看才开始采集）' } else { '没在运行' }
$games = (@($cfg.games) -join '、')
$fsNote = if ($cfg.autoFullscreen) { '；名单里的都没开时，抓当前占满整块屏幕的前台窗口' } else { '' }

$html = @"
<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>RealHome PC 屏幕 · 配对信息</title>
<style>
body{font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif;max-width:760px;margin:32px auto;padding:0 20px;color:#222;background:#fafafa}
h1{font-size:22px} h2{font-size:17px;margin-top:28px}
code{background:#eee;padding:2px 6px;border-radius:4px;font-size:15px;user-select:all}
.pin{font:700 34px/1.2 ui-monospace,Consolas,monospace;letter-spacing:6px;user-select:all}
table{border-collapse:collapse;width:100%} th,td{border:1px solid #ddd;padding:10px 12px;text-align:left;vertical-align:top} th{width:34%;font-weight:600;background:#f2f2f2}
small{color:#666} li{margin:4px 0}
</style></head><body>
<h1>RealHome PC 屏幕 · 配对信息</h1>
<p>状态：$(Esc $status)　·　编码方案：$(Esc ([string]$cfg.encoder))</p>

<h2>口令</h2>
<p class="pin">$(Esc ([string]$cfg.pin))</p>

<h2>电脑地址</h2>
<table>$rows</table>

<h2>怎么看</h2>
<ol>
<li>在要看的设备上打开 <code>https://fangzhangmnm.github.io/realhome/dev/</code>，右上角菜单 →「PC 屏幕」。</li>
<li>「电脑地址」填上表里对应的一行，「口令」填上面的数字，勾上「接收这台电脑的画面」。</li>
<li>点顶栏的屏幕图标 = 全屏看；进入一个世界 = 房间里有一块屏幕。</li>
</ol>
<p>两种画面，在 RealHome 的「画面来源」里选：<b>游戏窗口</b>只抓游戏那一个窗口；<b>整个屏幕</b>是整块显示器，只给 tailnet 里的设备。</p>
<p>不经过 RealHome 也能看：浏览器直接打开「电脑地址」加 <code>/game/</code>（或 <code>/screen/</code>），用户名 <code>viewer</code>，密码是上面的口令。</p>

<h2>抓哪个窗口</h2>
<p>优先抓这些程序的窗口：$(Esc $games)$(Esc $fsNote)。要改，编辑这个文件夹里的 <code>config.json</code> 的 <code>games</code>，改完运行 <b>重新启动.cmd</b>。</p>
<p>游戏的显示模式选「无边框窗口」最稳；独占全屏时窗口采集可能是黑的。窗口里的画面不动时不出新画面（观看端显示「画面没在动」），动起来就恢复。</p>

<h2>这台电脑上发生了什么</h2>
<ul>
<li>平时只有一个待命的小程序（MediaMTX），不采集。有设备带着口令来看时才开始采集和编码，没人看 10 秒后自己停。</li>
<li>只发画面，没有声音；观看端没有任何办法操作这台电脑。</li>
<li>谁在什么时候看过：<code>logs\mediamtx.log</code>。</li>
<li>看得出它开没开：任务栏右下角的托盘里有一个显示器形状的图标——金色 = 待命，绿色 = 有设备正在看，灰色 = 没在运行。右键它可以看这一页、重新启动、停止。</li>
<li>登录 Windows 后自动待命。入口在开始菜单的「RealHome PC 屏幕」里（配对信息、启动、停止、允许局域网设备观看、卸载）。</li>
</ul>
<p><small>文件夹：$(Esc $script:KitRoot)</small></p>
</body></html>
"@
$out = Join-Path $script:KitRoot 'pairing.html'
[System.IO.File]::WriteAllText($out, $html, (New-Object System.Text.UTF8Encoding($true)))
if (-not $NoOpen) { Start-Process $out }
