# host/ — PC 屏幕的主机包

> Claude Fable 5.2 · Claude Code · 2026-12-22。as-of 同日，RealHome main。
> 这是给接手的 AI 看的交接说明；给人看的说明在包里的 `说明.txt` 和安装后打开的配对信息页。
> 工单 = `ai-docs/workorders/pc-stream.md`（第 3 刀）。

把一台 Windows 电脑的画面（一个窗口，或整块显示器）用 WebRTC 发出来，RealHome 用 WHEP 只读接收。
平时只有 MediaMTX 待命；有设备带着口令来看才启动 ffmpeg 采集和编码，没人看 10 秒后停。

## Quest 上屏与已有主机更新

> GPT-6（小版本、变体未知）· Codex · 2026-12-23。依据本轮委托与 [工单第 6 刀](../ai-docs/workorders/pc-stream.md)。

- 已装的掌机解压 `RealHome-Quest-Update.zip` 后双击「更新已装主机.cmd」。只更新脚本，短暂停播。原脚本和含密钥的配置备份在安装目录下的 before-*，不要外发。启动失败还原并停止。保留自检结果、编码器、原二进制、自动启动和 Tailscale Serve。旧明文 LAN 会停用并换掉旧整屏口令，旧防火墙允许规则可用「撤销局域网放行」清理。本包不会恢复曾被旧版移除的系统规则。
- 首选已有 tailnet HTTPS。头显要能访问主机的内网域名。收藏 `https://fangzhangmnm.github.io/realhome/dev/?screen=1`。首次用配对页的 HTTPS 地址、游戏口令和游戏窗口。可先用主机地址加 `/game/` 区分浏览器页面问题和网络问题，用户名 viewer。整屏口令仍可看游戏，游戏口令不能看整屏。没有输入、声音或远程唤醒。只按进程名选窗口，不鉴别二进制签名。
- 无 VPN 的可选路线需要已有可信域名、证书和家庭专用网络。把证书链和私钥以 PEM 存为安装目录的 server.crt、server.key，保护私钥。在 config.json 里填 lanIp（家庭网卡 IPv4）和 lanName（解析到该地址且证书覆盖的域名），运行「允许局域网设备观看」。该模式独占端口，暂停 tailnet 和整屏。只监听所选 IPv4，启动时校验专用网络名称，放行规则限定本程序、专用网络、接口、本机地址、同子网及两个端口。保留阻止规则。切网前先撤销，不会实时追踪同名网络或地址复用。用「撤销局域网放行」恢复 tailnet。勿绕过证书警告。
- 无真实设备的回归可在 Windows 用 `host/test-screen.ps1 -Kit <全新空配置包目录>`（测试源码用 UTF-8 读取）验脚本、两套配置与回环权限。另用 `PW=<playwright 绝对路径> CHROME=<Chromium 路径> node test/screen-browser.cjs` 验本地网页、两个合成 WebRTC 端点和模拟 XR 事件。两项均不读用户屏幕。

## 文件

- `pack.sh`：打包。把 `kit/` 加上两个第三方程序拼成 `RealHome-PC-Screen/` 和完整安装及脚本更新两个 zip。
  第三方程序不进仓，按脚本里钉死的 sha256 从 `~/jupyter/third-party/` 取（没有就下载）：
  MediaMTX v1.23.0（MIT）、FFmpeg 9.1 essentials（gyan.dev 构建，GPL v3）。
  用法：`host/pack.sh <输出目录> [--config <config.json>] [--no-zip]`。`--config` 可以预先放一份配置（口令、诊断发给哪台设备）。
- `kit/*.cmd`：双击用的入口，内容是纯 ASCII，只负责调 PowerShell。
- `kit/scripts/`：全部逻辑，Windows 自带的 PowerShell 5.1。**仓里存的没有 BOM**，`pack.sh` 打包时补上（5.1 读没有 BOM 的文件按本地编码读，中文会乱）。直接把仓里的 `.ps1` 拷到 Windows 上跑会乱码。
  - `common.ps1`：配置默认值、Tailscale 探测、编码方案表、ffmpeg 命令行、生成 `mediamtx.yml`、进程管理、窗口采集自检、助手程序集（C#：找窗口、作业对象）。
  - `install.ps1`：拷到 `%LOCALAPPDATA%\RealHomeScreen`、生成口令、自检选编码方案、配 `tailscale serve`、放自启快捷方式、启动、打开配对信息页、发诊断。
  - `cast.ps1`：按需采集，由 MediaMTX 的 `runOnDemand` 调。`-Source game|screen`。
  - `start.ps1` / `stop.ps1` / `pairing.ps1` / `lan.ps1` / `uninstall.ps1`。

## 几个不显然的决定（出处都是 2026-12-22 在开发机（一台 GPD Win Max 2）上的试验，数字见工单）

- **每秒强制一个 IDR**：AMD 的低延迟档不按 `-g` 出关键帧。别的编码方案用 `-g <帧率>`。
- **`vpp_amf` 做转色和缩放**：窗口采集出来的显卡帧不能直接给 `h264_amf`，`scale_d3d11` 配不起来。色彩参数写明 bt709 / 有限范围。
- **`game` 用 `gfxcapture`、`screen` 用 `ddagrab`**：前者只抓一个窗口但画面不动就不出帧；后者整屏、会补帧。
- **采集脚本把 ffmpeg 放进作业对象**：MediaMTX 停按需命令时只结束 PowerShell，不这样 ffmpeg 会留下来接着抓。
- **窗口采集的自检用一个会动的小窗口**：拿静止的桌面测会误判成不可用。
- **默认只绑回环和 Tailscale 地址**：不触发 Windows 防火墙的提示，也不用管理员。HTTP 经 `tailscale serve` 的内网 HTTPS 进来（iOS 必须 https）。
- **`screen` 只给回环和 Tailscale 地址段**：经 `tailscale serve` 转发进来的请求，MediaMTX 看到的来源是 127.0.0.1。
- **发布要单独的口令**：同一个原因——经转发进来的设备看上去也是本机，不能只靠「来源是本机」放行发布。
- **端口**：HTTP 8889、UDP 8189、RTSP 8554（只回环）、内网 HTTPS 从 8443 起找空的。

## 怎么测（不安装）

在 Windows 上把打好的包拷到一个沙盒目录，dot-source `scripts\common.ps1`，分别调：`Get-EncoderPlans` + `Invoke-Hidden`（编码自检）、`Test-WindowCapture`（窗口采集自检）、`Write-MediamtxConfig $cfg $null`（生成只听回环的配置），再直接运行 `bin\mediamtx.exe mediamtx.yml`，用接收端连 `http://127.0.0.1:<端口>/game/whep`。接收端的页面来源要在 `webrtcAllowOrigins` 里（测试时在沙盒的 yml 里临时加）。

2026-12-22 这样测过的：五个编码方案的自检（amf / mf / x264 可用，nvenc / qsv 在 AMD 机器上按预期不可用）、窗口采集自检、找窗口（名单 / 占满屏幕的前台窗口 / 都没有）、`game` 和 `screen` 两路的按需启动和停看后结束、窗口不存在时回 400、安装路径带空格和中文、配对信息页。

**没测过的**：`install.ps1` 整体（在开发机上运行它被 Claude Code 自动模式拦了）、`tailscale serve` 那一步、自启快捷方式、`lan.ps1`、`uninstall.ps1`、nvenc 和 qsv 两个方案的真机表现。

## 装好之后怎么远程核对

`host/verify.cjs`：无头浏览器打开线上的 RealHome 开发版，填地址和口令，打开全屏看，打印状态变化和「数据」那一行（不截图）。主机包只认 RealHome 的网页来源，所以核对装好的主机要用线上的页面，不能用本地起的页面。

## 已知的限制

- 没有声音（ffmpeg 没有系统声音回环的输入；要做得另想办法，工单第 8 刀）。
- 独占全屏的游戏，窗口采集可能是黑的；建议无边框窗口。
- 已停用旧的明文 LAN。没有内网 HTTPS 或可信局域网证书时，不给头显发口令。
- 主机的局域网地址变了，需要更新 DNS 和绑定配置；tailnet 的名字不变。
