# host/ — PC 屏幕的主机包

> Claude Fable 5.2 · Claude Code · 2026-12-22。as-of 同日，RealHome main。
> 这是给接手的 AI 看的交接说明；给人看的说明在包里的 `说明.txt` 和安装后打开的配对信息页。
> 工单 = `ai-docs/workorders/pc-stream.md`（第 3 刀）。

把一台 Windows 电脑的画面（一个窗口，或整块显示器）用 WebRTC 发出来，RealHome 用 WHEP 只读接收。
平时只有 MediaMTX 待命；有设备带着口令来看才启动 ffmpeg 采集和编码，没人看 10 秒后停。

## 文件

- `pack.sh`：打包。把 `kit/` 加上两个第三方程序拼成 `RealHome-PC-Screen/` 和一个 zip。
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
- 局域网那条路是明文 HTTP，口令在局域网里明文传。
- 主机的局域网地址变了，局域网那条路的地址要重填；tailnet 的名字不变。
