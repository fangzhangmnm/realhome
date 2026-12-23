# PC 屏幕（把家里游戏机的画面放进 RealHome，也能单独用浏览器看）

> Claude Fable 5.2 · Claude Code · 2026-12-22。接 GPT 的调研（`docs/reports/20261222-pc-streaming.md`，交接版 8a95b48）。
> 依据：user 2026-12-22「接手 RealHome 远程 PC 串流项目，读 GPT 的交接，独立审查并施工。我尽量不干预技术细节，目标是尽快实际用起来」；主机是哪台：user 同日指定了 tailnet 里的另一台掌机（不是开发用的这台；名字记在 Almost Singularity 的交接里）。
> as-of 2026-12-22，RealHome main。认领、中断点、交接在 Almost Singularity（`asctl context realhome`）。

<!-- pwa-workorder:v1 -->
| 刀号 | 状态 | 前置 | 标题 |
| --- | --- | --- | --- |
| 1 | review | - | 独立审查候选和安全，选定路径 |
| 2 | review | - | 合成画面和真窗口跑通发布到接收，量延迟 |
| 3 | review | 1,2 | 主机包：按需采集、硬编、只读发布、安装和卸载 |
| 4 | review | 2 | RealHome 里的全屏看和房间里的屏幕 |
| 5 | todo | 3,4 | 在主机上安装，经 tailnet 验证画面和延迟 |
| 6 | todo | 5 | Quest 真机：局域网放行、https 页面连 http 地址、VR 里的房间屏幕 |
| 7 | discuss | 1 | 办公用的远程键鼠 |
| 8 | later | 5 | 游戏声音 |
| 9 | later | 6 | 世界里用标记定屏幕位置；VR 里换媒体层 |
<!-- /pwa-workorder -->

## 选定的路径（第 1 刀的结论）

主机（Windows）上：ffmpeg 抓窗口或整屏 → 显卡编码 H.264 → 发布到本机的 MediaMTX（只在回环上）→ 浏览器用 WHEP 只读接收（一次 HTTP POST 交换 SDP，之后画面走 WebRTC / UDP）。平时 MediaMTX 待命、不采集；有设备带着口令来看才启动采集（`runOnDemand`），没人看 10 秒后停。接收端只建 recvonly 的收发器，没有任何输入通道。

GPT 的报告把 Piik 排第一。三项独立审查（各读源码 / 一手资料，报告全文在施工会话的临时目录，结论抄在这里）：

- **Piik v3.2.1 不当主路径**：新装后第一次开播默认走它的公网隧道（piik.cc）；局域网模式的自签证书每次启动都换；分享归发起分享的页面，刷新或关闭就停，没有命令行开播、不记上次的窗口；信令只接受它自己页面的来源，RealHome 接不进去；采集端会向路由器申请端口映射；单人维护，3.x 架构发布才 7 天，局域网缓冲涨到 500 ms 以上的 issue（#595）还开着。GPT 报告里「远控才要 HTTPS」不对（只看也要），其余几条属实。
- **Moonlight 一族**（linckosz/moonlight-web v0.5.1、MrCreativ3001/moonlight-web-stream v3.1.0、Sunshine）都不比这条路省事，也没有延迟更低的证据。linckosz 的安装器无签名，会装 ViGEmBus、3 个静默提权的计划任务、1 个 LocalSystem 服务、改 SAS 策略，装虚拟 HID 驱动时临时把自签证书放进受信任的根；它的接口拒绝一切跨站请求。MrCreativ3001 的网关没有 CORS、角色权限里没有输入这一项、默认明文 HTTP 加 Google STUN。Sunshine 的 MSI 有签名，但只看只能全局关输入、只能整屏、没有浏览器客户端。
- **浏览器平台**：Chromium 142 起「https 页面连局域网 http 地址」有正式机制（本地网络访问：弹一次权限；目标是私网 IP 字面量或 fetch 带 `targetAddressSpace: "local"` 时豁免混合内容）。Quest 浏览器 158 = Chromium 158，但它开没开这个机制没查到资料。WebKit（iPad / iPhone）直接按混合内容拦掉，所以 iOS 必须用可信证书的 https 地址。recvonly 的 WebRTC、`requestVideoFrameCallback`、`getStats` 不要安全上下文；WebXR 要。three r180 的 VideoTexture 靠视频帧回调更新，Chromium 在 XR 帧循环里会触发它。浏览器端压延迟只有 `jitterBufferTarget`（只管下限）；更低的渲染延迟要发送端发 playout-delay 扩展，MediaMTX 不发。

## 试验数字（第 2 刀；都在开发机上：一台 GPD Win Max 2，7840U / 780M，Windows 11）

- WSL 里合成画面（x264 → RTSP → MediaMTX → WHEP → 无头 Chrome），720p60 回环：到显示 p50 49 ms，接收缓冲约 8 ms，解码约 1 ms。
- Windows 上真窗口采集（`gfxcapture` → `vpp_amf` → `h264_amf` → MediaMTX → Windows 无头 Edge，同一个时钟，1080p）：到显示 p50 73 ms、p95 约 93 ms。同一条链换成 x264 软件编码是 58 ms，换成 Media Foundation 硬编是 104 ms。AMD 的几个低延迟开关（`-latency 1` 等）没有可见影响。
- 这些是同一台机器上的数，不含无线网和头显。经 tailnet / 无线到 iPad、Quest 的数要在第 5、6 刀量。
- 780M 硬编吞吐：1080p 约 400 帧每秒（不是瓶颈）。

查到并已处理的几件事：

1. **AMD 编码器在 `ultralowlatency` / `lowlatency` 档不按 `-g` 出关键帧**（4 秒里只有开头一个 IDR），后来的观看端永远解不出画面。现在每秒强制一个 IDR（`-force_key_frames expr:gte(t,n_forced*1) -forced_idr 1`）。
2. **窗口采集的显卡帧不能直接喂给 `h264_amf`**（DirectX 错），`scale_d3d11` 也配不起来；`vpp_amf` 可以，全程在显卡上。要写明色彩参数（bt709、有限范围），否则灰阶偏 5 左右。
3. **窗口采集只在画面有变化时出帧**：静止的窗口只出第一帧；屏幕外的窗口也只出第一帧。所以接收端不能拿「没有新的包」当断线（见下）。整屏采集用 `ddagrab`，它会补帧，帧率恒定。
4. **发布端没了之后，浏览器大约 7 秒才报断开**（MediaMTX 那头立刻就关了）。
5. **按需采集没起来时 MediaMTX 回的是 400**（正文 `source of path … has timed out`），不是 404。
6. **MediaMTX 结束按需命令时只结束它直接启动的那个进程**：采集脚本把 ffmpeg 放进「句柄一关就全杀」的作业对象里，脚本一没 ffmpeg 跟着没。

## 主机包（第 3 刀）

源码在 `host/`（脚本进仓，两个第三方程序不进仓，`host/pack.sh` 打包时按钉死的 sha256 从检疫桶目录取）。细节见 `host/README.md`。

- 两路画面：`game` = 只抓一个窗口（名单里的程序优先，否则抓占满整块屏幕的前台窗口）；`screen` = 整块显示器。
- 两种连法：默认只走 tailnet（不要管理员：HTTP 只听回环，由 `tailscale serve` 的内网 HTTPS 转发进来；UDP 只绑在 Tailscale 地址上，Tailscale 自带的防火墙规则已放行）；可选再放行局域网（单独一个脚本，弹一次管理员确认，加两条只对本地子网、只对这个程序、只两个端口的入站规则）。
- 权限：发布要一个只有本机知道的口令（防止经转发进来的设备冒充本机往里推画面）；看 `game` 口令对就行；看 `screen` 还要求来源是回环或 Tailscale 地址段——局域网里直接连来的设备看不了整屏。只接受 RealHome 页面来源的跨站请求。
- 不装驱动、不装服务；登录后由「启动」文件夹里的快捷方式自启；卸载脚本全部撤掉。

**没有整体验证过的**：安装脚本本身。在开发机上运行它被 Claude Code 自动模式的安全检查拦下了（安装会加自启、配内网转发、常驻一个采集服务），所以只在回环上分别测了部件：脚本语法、编码方案自检、窗口采集自检、找窗口、生成配置、按需启动和停止、路径带空格和中文、配对信息页。没测到：拷贝文件那一步、`tailscale serve` 那一步、自启快捷方式、局域网放行和卸载（都要动系统设置）。非 AMD 显卡的两个编码方案（nvenc、qsv）是照文档写的，靠安装时的自检把关；Media Foundation 和 x264 两个备用方案在这台机器上测过。

## RealHome 一侧（第 4 刀）

- `src/pcScreenWhep.js`（连一次）、`src/pcScreenReceiver.js`（重连状态机，可在 Node 里用假连接测）、`src/pcScreenModel.js`（纯逻辑）、`src/pcScreenPanel.js`（房间里的屏幕，three）、`src/pcScreenFullView.js`（全屏看）、`src/pcScreen.js`（接线）。界面部分由一个 Opus 子代理按规格施工，主会话审过并改了四处。
- 设置在抽屉的「PC 屏幕」一节：电脑地址、口令、画面来源、开关、屏幕宽度。只存在本机（`worldStore` 的 settings），不同步。
- **只有有地方在显示画面时才连主机**（全屏看开着，或在世界里）；停在菜单里是「待命」。
- 断没断看连接状态；一阵没有新的包只标 `quiet`（「画面没在动」），不重连。握手成功但画面这一路没连上单独报（多半是防火墙）。
- 房间里的屏幕挂在 `scene` 下、和 `worldRoot` 并列；每个世界记一个位置；VR 里同时按住两个扳机、平面模式按 T 把它挪到面前。
- 网址带 `?screen=1` 直接打开全屏看。
- 测试：`node test/run.mjs` 58 项。无头浏览器里复核过：停在菜单不连、打开全屏看才连、关掉就断、切来源、错口令、进世界后房间屏幕出画面。**XR 那一半（扳机、VR 里贴图更新、会话可见性）无头测不了，没测。**

## 安全审查（按 GPT 报告「先审哪几件事」的五条对照）

1. 配对和开播分开：配对 = 在接收设备上填一次地址和口令；开播 = 主机上有可抓的窗口（或选了整屏）且有设备来看。没有做「每次在主机上点同意」——按需采集是为了即开即用；整屏那一路靠「只给 tailnet」收紧。
2. 主机负责失效：没人看 10 秒后停采集；改口令（`config.json` 的 `pin`）后重启即失效；卸载脚本撤掉一切。锁屏时采集不到东西。没有做独立的心跳和「谁在看」的托盘提示，只有日志（`logs\mediamtx.log`）。
3. 睡眠保持离线：主机睡着就连不上，接收端显示「连不上电脑」；没有任何唤醒、扫描、远程解锁。
4. 只让接收端看见专用地址：默认只有回环和 Tailscale 地址在听；局域网要单独放行；没有端口映射、没有 STUN / TURN、不连任何第三方。
5. 证书：tailnet 用 Tailscale 的内网 HTTPS（可信证书）；局域网是明文 HTTP（口令在局域网里是明文传的——只保护「游戏窗口」这一路）。

## 送达和回传（第 5 刀的入口）

- 这个 tailnet 没开 Tailscale 的传文件功能（`tailscale file cp` 报 missing required Taildrop capability），所以主机包推到了 TinyLili 的临时区：`Spaces/20260912 临时区/20261222 RealHome PC 屏幕主机包`（一个 zip、一个「一步安装」的启动文件、一页说明）。主机上从同步过去的文件夹里双击启动文件，或者从内网地址下载。
- 安装时把一份不含口令的诊断信息（机型、显卡、自检结果、网络类别、端口）放在启动文件旁边（`diagnostics-<电脑名>.txt`），它会跟着同步回来；接手的 AI 读这一份就知道装成什么样了。
- 包里预置了观看口令，原件在开发机的本地目录里（不进仓；位置记在 Almost Singularity 的交接里）。
- 2026-12-22 用线上的开发版（`https://fangzhangmnm.github.io` 这个来源）连过开发机回环上的主机包配置：无头 Chromium 149 不授予本地网络权限时请求被拒，授予之后连上、1080p 出画面。说明两件事：主机包「只认 RealHome 来源」的检查对线上的页面放行；新版 Chromium 确实在执行本地网络访问那一套。

## 2026-12-23：主机上第一次安装的结果

- user 在主机上装了：安装成功，编码方案自检选了 amf（那台也是 AMD），服务在待命。
- **毛病**：配对信息页写「这台电脑上的 Tailscale 没在运行」，实际开着。原因是 12-22 最后一次加固时把收集程序输出改成了用事件逐行收，事件回调的先后不保证，`tailscale status --json` 的行被拼乱、解析失败。那次改完只查了语法、没重测这个函数。后果：服务只绑在回环上，别的设备连不上。已改成两路输出各用一个异步的「读到结尾」来收，在开发机上重测了探测 Tailscale、读内网转发状态、编码自检、出错时的输出。
- user 同日：「关键就是说我得知道它是开着的，比如说它会有个托盘图标」；装在 AppData 里「不是我最习惯的方式，不过也可以吧」。加了托盘图标（`tray.ps1`：灰 = 没在运行，金 = 待命，绿 = 有设备正在看；右键看配对信息、重启、停止）和开始菜单里的一组入口；自启快捷方式改成启动托盘图标，由它把服务起起来。托盘脚本只做过不显示图标的自检，图标和菜单的实际表现没看过。
- 诊断文件没有同步回开发机（原因没查：可能安装文件不是从同步盘那个文件夹里运行的）。

## 还要人做的（第 5、6 刀的入口）

1. 在主机上双击「安装 RealHome PC 屏幕.cmd」（在 TinyLili 临时区那个文件夹里）。
2. iPad 上打开 RealHome 开发版，填配对信息页上的地址和口令。
3. Quest：先在主机上运行「允许局域网设备观看.cmd」（管理员确认一次），再在 Quest 浏览器里试。https 页面连 http 地址在 Quest 上通不通是未知数；不通的话两条路：Quest 装 Tailscale，或用主机自带的播放页（只能平面看）。

## 第 7 刀（办公远程键鼠）要 user 定

审查的建议：主机装 Sunshine 正式版（MSI 有签名，要一次管理员安装，装服务和防火墙规则，不装驱动）+ iPad 用 App Store 的 Moonlight 走 tailnet；Quest 用已有的 Virtual Desktop。浏览器里做远程键鼠（iPadOS 不给指针锁、组合键被浏览器截走）不值得自己做。没定。
