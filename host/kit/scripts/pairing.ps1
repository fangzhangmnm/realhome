# RealHome PC 屏幕 · 生成并打开「配对信息」页（地址、口令、怎么用）。created 2026-12-22 by Claude Fable 5.2
#   -NoOpen  只生成，不打开浏览器
param([switch]$NoOpen)

. (Join-Path $PSScriptRoot 'common.ps1')
$cfg = Get-KitConfig
$ts = Get-TailscaleInfo
$running = (@(Get-KitMediamtxProcess).Count -gt 0)

function Esc([string]$s) { return [System.Net.WebUtility]::HtmlEncode($s) }

$addr = ''
if ($cfg.lanTls) {
  try {
    [void](Get-PrivateLan $cfg)
    $addr = "https://$($cfg.lanName):$($cfg.httpPort)"
  } catch { }
} elseif ($ts -and $cfg.tailnetHttps) {
  $addr = "https://$($ts.dnsName):$($cfg.httpsPort)"
}
$route = if ($cfg.lanTls) { '选定的家庭网络' } else { '与这台电脑相同的 Tailscale 网络' }
$target = if ($addr) { "<code>$(Esc $addr)</code>" } else { '暂时没有可用的 HTTPS 地址，请检查网络和主机转发。' }
$direct = if ($addr) { "<p>单独看平面也可打开 <code>$(Esc $addr)/game/</code>，用户名 <code>viewer</code>，用游戏口令。</p>" } else { '' }
$desktop = if (-not $cfg.lanTls) { "<details><summary>办公用的整屏口令（也能看游戏，请勿填在头显上）</summary><p class=pin>$(Esc ([string]$cfg.pin))</p></details>" } else { '' }
$status = if ($running) { '正在待命（有人来看才开始采集）' } else { '没在运行' }
$games = (@($cfg.games) -join '、')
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

<h2>Quest 和普通屏幕 · 只看游戏</h2>
<p>接收设备先连上$(Esc $route)。Xbox 手柄连这台电脑，打开《怪物猎人：世界》，建议无边框窗口。</p>
<p>在浏览器收藏 <code>https://fangzhangmnm.github.io/realhome/dev/?screen=1</code>。首次填下面两项，选「游戏窗口」，勾选接收，打开全屏看。以后直接打开收藏。</p>
<table><tr><th>电脑地址</th><td>$target</td></tr><tr><th>游戏口令</th><td class="pin">$(Esc ([string]$cfg.gamePin))</td></tr></table>
$direct
<p>关掉全屏看，进入一个世界。双扳机同时按住，把屏幕移到面前。返回菜单停止接收。</p>
$desktop

<h2>抓哪个窗口</h2>
<p>只抓名单内的窗口（$(Esc $games)）。没有游戏时停播。要改，编辑这个文件夹里的 <code>config.json</code> 的 <code>games</code>，改完运行 <b>重新启动.cmd</b>。</p>
<p>游戏的显示模式选「无边框窗口」最稳；独占全屏时窗口采集可能是黑的。窗口里的画面不动时不出新画面（观看端显示「画面没在动」），动起来就恢复。</p>

<h2>这台电脑上发生了什么</h2>
<ul>
<li>平时只有一个待命的小程序（MediaMTX），不采集。有设备带着口令来看时才开始采集和编码，没人看 10 秒后自己停。</li>
<li>只发画面，没有声音；观看端没有任何办法操作这台电脑。</li>
<li>谁在什么时候看过：<code>logs\mediamtx.log</code>。</li>
<li>看得出它开没开：任务栏右下角的托盘里有一个显示器形状的图标——金色 = 待命，绿色 = 采集进程运行中（含停看后的 10 秒），灰色 = 没在运行。右键它可以看这一页、重新启动、停止。</li>
<li>登录 Windows 后自动待命。入口在开始菜单的「RealHome PC 屏幕」里（配对信息、启动、停止、卸载）。</li>
</ul>
<p><small>文件夹：$(Esc $script:KitRoot)</small></p>
</body></html>
"@
$out = Join-Path $script:KitRoot 'pairing.html'
[System.IO.File]::WriteAllText($out, $html, (New-Object System.Text.UTF8Encoding($true)))
if (-not $NoOpen) { Start-Process $out }
