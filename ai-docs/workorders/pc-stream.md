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
| 5 | review | 3,4 | 在主机上安装，经 tailnet 验证画面和延迟 |
| 6 | review | 5 | Quest 先能玩：核实只看游戏的连接，平面出画，再验房间屏幕和次日重进 |
| 7 | discuss | 1 | 办公用的远程键鼠 |
| 8 | later | 5 | 游戏声音 |
| 9 | later | 6 | 世界里用标记定屏幕位置；VR 里换媒体层 |
| 10 | review | 6 | 延迟：先用配置和小改动去掉为平滑、保帧付出的等待 |
| 11 | discuss | 10 | 延迟研究：绕过浏览器视频管线、编传协同和渐进更新 |
<!-- /pwa-workorder -->

## 2026-12-23 施工 · 第 6 刀的软件交付和真机边界

> GPT-6（小版本、变体未知）· Codex · 2026-12-23。依据仓主同日「你负责处理前两刀的高端技术」。下方复审和早期安装记载保留作背景。交付范围是代码、主机更新包及本地验证。尚未更新掌机、推送网页或在头显上验收。

1. 现有 GPD 用 [脚本更新包](../../host/README.md) 保留转发、自检与原安装。游戏口令独立。找不到名单内窗口或自检不通过则不出画，旧 autoFullscreen 无效。采集进程不能随父进程退出时中止，绿色图标说明进程存在，最后停看后仍有 10 秒宽限。常用入口为既有 tailnet HTTPS。备用 LAN 需自行具备设备信任的证书和 DNS，独占游戏路径，保留原阻止规则。详见 [MediaMTX 的 TLS 配置](https://mediamtx.org/docs/references/configuration-file)和 [Windows 防火墙规则参数](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule)。
2. RealHome 收藏入口首次直达配对，可在抽屉直接打开全屏。只向 HTTPS 或回环发口令，不跟随重定向，只向原 WHEP 端点下的会话发 DELETE。改地址清掉旧口令。已加载但仍在菜单或暂停的世界不接收，失去 XR 可见性含 visible-blurred 时断开和撤纹理，恢复时重连。平面和房间切换可沿用一路接收。
3. Windows PowerShell 5.1 + MediaMTX 1.23.0 回环验游戏口令读游戏页 200、整屏 401，旧整屏口令两页 200。TLS 只验生成的配置，未操作防火墙。临时假安装验证升级保留配置、失败恢复。Node 60 项通过。无头 Chromium 本地合成 WebRTC 验打包页配对、平面 320×180 持续更新、收藏重开、pagehide/pageshow。另用源码、模拟会话和房间状态验贴图更新、移屏调用、遮挡/摘戴、退出到菜单。未用真实游戏画面。
4. 当前开发机无可操作的 Quest。待真机核对头显是否能访问内网 HTTPS、VPN 直连情况、平面实战、双扳机、真实摘戴和次日重进点击数。首次试用可直接用既有开发页和新主机包的完整 HTTPS 地址，新增页面功能待部署。设备不能访问时先测受保护的 /game/，不降级到明文。不得把模拟结果写成真机通过。

## 2026-12-23 施工 · 第 10 刀的回环实测

> GPT-6（小版本、变体未知）· Codex · 2026-12-23。依据仓主本轮「low hanging fruit」「你负责处理前两刀的高端技术」。复现见 [host/README.md](../../host/README.md) 和 [test-latency.ps1](../../host/test-latency.ps1)。

本地 Windows 开发机，主机包的 FFmpeg 9.1、vpp_amf、h264_amf、15 Mbps 设置，RTSP/TCP 回环到另一个 FFmpeg 解码。testsrc2 实时节流，1920×1080，60 Hz、3 秒、删掉中间第 60–119 帧并保留时间戳。表为同机连续两轮。耗时按毫秒时间戳匹配编码器输入和出包，常规区间取帧 15–58 和 135–178。最后一列为接收方解码总数。甲为 `-flags:v +low_delay`。乙为 `-fps_mode:v passthrough`、1/90000 编码时基以及按上一次实际强制帧计时的 IDR。

| 开关 | 常规中位数 ms | P95 ms | 静止前最后一帧等了 ms | 重复帧 | 解码帧 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 原参数 | 16 | 29 / 32 | 1018 | 60 | 180 |
| 只开甲 | 2 | 3 | 2 | 60 | 180 |
| 只开乙 | 16 | 28 | 1023 / 1022 | 0 | 120 |
| 甲乙合用 | 2 | 3 | 3 | 0 | 120 |

- 提前取包消去一帧左右的等待，单独使用仍会补旧画面。原配置空档对应的编码包共 2,362,485 字节，乙为零。vfr 对照也没有补帧。早一轮只改时间戳时，恢复瞬间会连续出两个关键帧，调整强制帧计时后只需一个。640×360 交替偏移奇数帧 350/90000 秒的附测也解出 120 帧，输出 PTS 严格递增。未改整屏编码、非 AMD 编码、码率上限、分辨率、丢包恢复或功耗设定。两个开关可分别撤销。
- Windows 回环另验了实际出画。合成 1280×720 游戏源 → FFmpeg AMF → MediaMTX 1.23.0 → RealHome WHEP → 无头 Edge。先看、断开、再看，两次都解出 H.264。独立无头 Chromium 验打包的页面和数据栏。Node 61 项通过。[统计项定义](https://www.w3.org/TR/webrtc-stats/)与[呈现回调](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback)用于解释区间值。零帧不沿用上一秒，关数据、隐藏工具条、切流会清掉采样。
- 回环不含 GPD 的实际 gfxcapture、游戏与编码争用、无线、Quest 合成和镜片，不能把这 14 毫秒直接从旧的体感总延迟中扣掉。真实游戏需比较转镜、静止恢复和帧时间，若游戏变卡优先单关 gameLowDelay。无头回归不代表无线直连、头显浏览器兼容性或实战验收。未启动第 11 刀。

## 2026-12-23 接续 · 先玩起来，再优化，最后研究

> GPT-6（小版本、变体未知）· Codex · 2026-12-23。依据仓主本轮「第一刀我们优先解决把quest给接上去，先能玩」及补充「low hanging fruit」「配置和简单的自己手搓绕路里面尽量干掉为了流畅和不丢帧而付的税」。按这个顺序把原延迟题分成容易验证的改动与后续研究。下文的具体试法是复审建议。代码基线为 RealHome 本地 main `ecd5edf`。本次只讨论和验证假设，未改运行程序、网络或真机。

仓主判断目前的延迟尚能靠装备打低等级怪、推进主线。前两个阶段保留 GenAI / 大睡的体验目标，优先让人能用，技术选项由接手者自己验证。后面再由仓主深入参与研究。**没有要求先达到某个毫秒数。** 同日早些时候 Fable 的测量与原话保留下文，原来的预测数字、待决问题和安装步骤按历史背景读。

### Quest 接入

- 主机第二次安装和经 tailnet 出画已有记录，不重复安装。保留 4K 桌面、1080p 串流上限、无线、现有码率上限和 Xbox 直连主机。先从开发版 `/realhome/dev/?screen=1` 验平面，再用房间屏幕验画面持续更新和双扳机移屏。看得见、手柄能打当前任务、退出重进不重配，记下实际几次点按。平面能用就先给人玩，房间的问题另记，不能写成 XR 已验。摘戴、停看、退出游戏、切应用分别查有没有停在旧帧、误采别的窗口或意外续看。
- 首选复用能到达的受保护入口。若头显已在 tailnet，直接试现有 HTTPS，确认连接实际是否直连。尚未验证这台 Quest 的 VPN、证书和[局域网访问支持](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)。若走家庭 LAN，先用无口令的合成画面分辨是页面访问、握手、媒体 UDP、解码还是 XR 贴图失败。先保住平面入口。若用主机自带 `/game/` 播放页，仍须保护信令，它只能验证平面观看。
- **别直接照旧说明点放行。** [lan.ps1](../../host/kit/scripts/lan.ps1) 对所有网络配置文件的 LocalSubnet 放行，还会移除该程序现有的入站阻止规则，撤销没有还原它们。[common.ps1](../../host/kit/scripts/common.ps1) 的 LAN 模式监听所有网卡，游戏和整屏共用 PIN，额外的整屏来源限制仍在。网页的 [Basic](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Authentication) 在 HTTP 上传递可读凭据。局域网做法优先可信 HTTPS、独立的仅游戏观看许可、只在指定家庭网络放行且保留旧规则。浏览器允许访问不代表信令加密。公开页的来源白名单也不等于设备身份。
- [窗口选择](../../host/kit/scripts/common.ps1)默认 `autoFullscreen=true`，游戏不在时可能选中其他全屏前台程序。[cast.ps1](../../host/kit/scripts/cast.ps1) 在窗口自检失败且目标铺满显示器时会回退到抓整屏。第二次安装记录说自检通过，不能据此说已经发生过整屏回退。只看游戏时两处都应收紧，目标不存在或采集失败就报不可用。另查 [pcScreen.js](../../src/pcScreen.js) 的 `panelShown()` 以已加载世界为条件，不能从「回菜单」推断停播。锁屏采集不到图像也不能证明旧授权已失效。
- [托盘图标](../../host/kit/scripts/tray.ps1)检查的是本包 MediaMTX 与 FFmpeg 的进程。绿色最多说明两者都在跑，包括最后一位观众离开后的采集宽限期。验收以接收状态和实际停采为准。当前「数据」页不能当成按键到镜片的延迟计。

### 最先比较的两项

以原配置作对照，单独改甲、单独改乙，最后合用。用同一段持续移动、静止一秒、恢复转镜的合成窗口，再用实际游戏验证。固定输出分辨率、码率、采集源、网络和功耗设置。每次只留确实改善的改动。

甲、**试输出端 `-flags:v +low_delay`**。主机包钉 FFmpeg 9.1。当前 AMD 路径已有 `-usage ultralowlatency -bf 0 -async_depth 1` 和强制 IDR。[AMF 包装层](https://github.com/FFmpeg/FFmpeg/blob/n9.1/libavcodec/amfenc.c#L558-L608) 的取包门槛为非负 B 帧数加上未设 [LOW_DELAY](https://github.com/FFmpeg/FFmpeg/blob/n9.1/libavcodec/options_table.h#L70) 时的一帧。它和 AMF 的 `-latency 1` 是两个开关。60 fps 的一帧约 16.7 ms，能解释开发机 73 与 58 ms 的差距是一种假设。观察编码出包、最后一帧能否及时出来、积压和游戏帧时间。提早取包也可能阻塞等待硬件。不能把吞吐 400 fps 换算成每帧只等 2.5 ms，不能仅凭整链差值断定要写 GPU 内核。

乙、**窗口路径试 `-fps_mode:v passthrough`，必要时对照 `vfr`**。[gfxcapture](https://github.com/FFmpeg/FFmpeg/blob/n9.1/libavfilter/vsrc_gfxcapture_winrt.cpp#L1288-L1369) 的 60 是上限，静止时可能没帧。[RTSP 输出标志](https://github.com/FFmpeg/FFmpeg/blob/n9.1/libavformat/rtspenc.c#L241)和[自动帧率选择](https://github.com/FFmpeg/FFmpeg/blob/n9.1/fftools/ffmpeg_mux_init.c#L782-L803)却会走固定帧率一类的处理。恢复时检查补帧、成批出包、重复时间戳、画面破损、关键帧间隔及新接收端能否起播。避免拿静止时的低 FPS 当故障，也别为保持帧数重发旧画面。

本次小实验用开发环境 Linux FFmpeg 6.1.1、libx264、无 B 帧、本机 RTSP/TCP 回环。输入为两秒 60 fps 的 128×72 测试图，删掉编号 30–89 的帧，保留时间戳。默认输出收到 120 帧，发送端 `dup_frames=60`，passthrough 和 vfr 各收到 60 帧，重复为零。只验证补帧机制。没有用 Windows 9.1、AMF 或真实时间节奏测这一项，更没有证明 137 ms 的原因。

### 其余判断与停手点

- 目标是每次显示尽量新的可用画面。拥堵时先丢尚未编码的旧输入，呈现时只取最新解码帧。不能随意丢 H.264 的参考帧或任意分片，无 B 帧也有 P 帧依赖。不要为追求零缓冲顺手关掉所有丢包恢复。保留对照，观察受损后多久重新看清动作。
- [当前接收端](../../src/pcScreenWhep.js)已请求 [jitterBufferTarget=0](https://developer.mozilla.org/en-US/docs/Web/API/RTCRtpReceiver/jitterBufferTarget)，这是偏好。若仍慢，先对照平面与 XR。小实验可在支持的浏览器用 [MediaStreamTrackProcessor](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrackProcessor/MediaStreamTrackProcessor) 只留一张最新 VideoFrame，换帧立即释放旧帧。只能省解码之后的等待。若代价超过收益，保留当前 VideoTexture。主机提示极低播放延迟需确认发送端和浏览器支持，别只改 SDP 就当生效。
- [数据栏](../../src/pcScreenModel.js) 的缓冲是区间平均、丢包是累计、帧率是解码率。按需在内存对照接收缓冲实际值/目标/最低值、解码、丢包增量、冻结和新帧呈现间隔，[统计项](https://www.w3.org/TR/webrtc-stats/)缺失显示未知。零解码帧的区间也要能看见。开发机无头浏览器能比较回归，不能测到镜片发光。无需先建全量遥测。
- 发布段是本机 RTSP/TCP，媒体段 WebRTC/UDP，tailnet 的外层还可能经 [DERP 或中继](https://tailscale.com/docs/reference/connection-types)。不要仅凭接收缓冲上涨认定无线丢包。先查直连和出包突发，必要时比较更低码率，别靠多占带宽。窗口与整屏的采集源、补帧策略和内容均不同，旧数据不能直接作因果对照。
- WebCodecs 仍有解码与合成节拍。[标准 AVC 输入](https://www.w3.org/TR/webcodecs-avc-codec-registration/)按访问单元组织，直接按条解一个普通 H.264 帧有约束，独立分块与粗图先到可以另研。用新鲜的粗图先显示，细节只补同一时刻尚有价值的区域，旧帧的细节不挡新动作。[Salsify](https://www.usenix.org/conference/nsdi18/presentation/fouladi)、[Pudica](https://www.usenix.org/conference/nsdi24/presentation/wang-shibo)、[AFR](https://www.usenix.org/conference/nsdi23/presentation/meng) 可供研究编传协同、拥塞与帧率控制，不支持对本机报确定的毫秒数。以往关于 APK、绕开播放管线、自写编码器的延迟和码率倍数均未验证。真正要自研协议、编码或重做客户端时，再和仓主一起展开。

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

## 2026-12-23：真机结果和延迟的讨论（第 10 刀的底稿；交给 Astra 做决策）

> Claude Fable 5.2 记。user 同日：「把讨论记录一下我换astra去做决策」。下面分三种：user 的原话、量到的数、Fable 的分析（估计，没实测，user 没拍）。

### 真机结果

- 第二次安装成功（那次认出了 Tailscale，内网 HTTPS 地址有了，窗口采集自检通过，托盘图标和开始菜单入口装上了；user 对托盘还没反馈）。
- user：「现在能看到画面，鼠标有一定的延迟，但是对于办公来说能容忍。」怪物猎人：「刚才是100ms左右，其实不太行，只能做到刷每日这种级别。」iPad 上：「延迟不太行」。
- 从开发机经 tailnet 读主机（`host/verify.cjs`，两端都是无线）：整屏 1920×1080、55–57 帧每秒，接收缓冲 4→30 毫秒，丢过一次包；游戏窗口那一路接收缓冲 43→137 毫秒、帧率掉到过 23。
- 开发机同机、不过无线：到显示中位 73 毫秒（见上面「试验数字」）。
- **没有遥测**：端到端延迟没有任何记录，只有全屏看里「数据」那一行的实时读数和主机日志。user 问过「你有做telemetry吗」。

### user 定了的

- 办公也送 1080p，不送更高（「办公也1080。没必要高，主要是要不要调屏幕分辨率。这个可以到时候回去和chatgpt设计」）。主机接的是 4K 屏；游戏两种用法：1080p 全屏、1080p 小窗。
- 主机不接网线（「网线嫌麻烦」）。
- 不考虑靠多占带宽硬顶的做法（「Steam的哪个spamming your roommate's wifi我不考虑。我抠。」）。
- 显卡内核相关的部分交给 Astra。

### user 的主线（原话）

「浏览器可能是为了视频看片，所以可能优先是不卡顿。但是游戏的方案一般都是说宁愿卡顿，宁愿撕裂，也要像以前的模拟信号电视一样，拿到什么立刻画上去，甚至是拿到部分的数据都立刻发上去，然后慢慢的更新……如果我们想脑洞一个神经网络方案，就是也不一定神经网络，就比如说可以先传这个低分辨率的，然后高分辨率慢慢传，反正这个以后我跟 GPT 慢慢的脑洞。但是……我们不那么激进的想法，也是至少我们要把所有不管是可以配置的还是可以绕过去的所有的缓冲都不要」

「仍然是网页的激进做法 这个不是激进，而是你没做彻底……我现在对AGI的期待是很多人类纪元的基础设施都可以慢慢架空自己手撸顺手的了，下一代甚至七层协议都可以无视了」

同一条主线的补充（user）：「包括可以丢帧，tcp vs udp」。现状（Fable 核对）：画面这一路已经是 UDP（WebRTC），握手走 TCP，经 tailnet 时外面再包一层 WireGuard（UDP）。自己写传输时要选不保序、可丢的通道（WebRTC 数据通道设成不重传，或 WebTransport 的数据报）；WebSocket 是 TCP，丢一个包后面全等，不能用。

关于玩什么：「也许目前的技术水平只配玩rpg，环世界，饥荒只能摆烂。或者应付熊熊用高等级装备赶任务这个practicality其实现在也接得住」。user 以前试过 Virtual Desktop、Steam、USB 直连，后来买了 XREAL。

关于 apk：「realhome做一个apk。不过quest安装麻烦吗，以及我还是希望保留网页端的方便」。

### 现在链路上的缓冲和等待（低垂果子的清单）

| 环节 | 现在 | 是缓冲还是等待 | 能不能关 / 绕 |
|---|---|---|---|
| 采集：等系统合成这一帧 | 0–17 毫秒 | 等待 | 采集对齐到游戏出帧；没试过 |
| `vpp_amf` + `h264_amf` | 比 x264 软件编码多约 15 毫秒 | 编码器内部的队列 | `-latency 1` 等开关实测没用；直接调显卡编码器（Astra） |
| ffmpeg → RTSP → MediaMTX → WebRTC | 1–2 毫秒 | 多一跳转发 | 自己写发送端 |
| 无线两跳 | 中位几毫秒，尾巴 30–100+ | 路由器和网卡里的重传、抢信道 | 够不着；只能在上层不重传、不等 |
| 浏览器的接收缓冲 | 8–30 毫秒，丢一次包涨到 100+ | **缓冲** | `jitterBufferTarget = 0` 已经设了，只管下限；要彻底去掉得不用浏览器的视频管线。发送端发 playout-delay 扩展能让 Chromium 走低延迟渲染，MediaMTX 不发 |
| 解码 | 约 5 毫秒 | — | 硬件解码，没什么可挤 |
| 视频元素 → 浏览器合成 → 上屏 | 8–25 毫秒 | 等节拍 | 自己解码、在渲染循环里直接贴；头显开 120 Hz |

### Fable 的分析：做彻底分四档（估计）

1. **架空浏览器的视频管线，仍是网页**：主机自己发编码好的帧，网页用 WebCodecs 解码，渲染循环里直接上屏。估 100 → 65–75 毫秒。要换掉 MediaMTX 和 `src/pcScreenWhep.js` 这一环，界面不动。
2. **编码和传输一起设计**：丢了包不重传、不等，下一帧改成不依赖丢掉的那一帧；码率逐帧跟着无线走。估中位 40–50。文献：Salsify（NSDI '18）、Pudica（NSDI '24）、AFR（NSDI '23）。
3. **不到一帧**：一帧切成几条，编一条发一条、收一条解一条（NVIDIA 有一组专利）。浏览器的解码接口只收整帧，网页做不了。
4. **自己写编解码器**：硬件 H.264 编解码不是瓶颈；自写的压缩率差一个量级，码率翻 5–10 倍，和「不多占带宽」冲突。user 提的「先传低分辨率、高分辨率慢慢补」属于可分层编码（scalable video coding；LCEVC 是一例），这个没评估，留给 user 和 GPT。

够不着的一层：无线的尾部延迟出在路由器和网卡（BLADE、Law，NSDI '26，都要改路由器）。

和 Virtual Desktop 的差距：它是头显上的原生应用，第三方报桌面约 22 毫秒、VR 整链 35–55 毫秒，前提是电脑接网线；闭源，没有官方文档可核对。

关于 apk：套壳延迟不变；原生重写等于重写 RealHome；不接网线时两跳无线还在，估计落在 50–60。Fable 的建议是不做 apk，先做第 1、2 档的试验——全程能在开发机上用时间条码自测，没改善就停。想知道原生在自家无线上的数，主机装 Sunshine、Quest 侧载 Moonlight 试一次最便宜。

关于 Quest 的麦克风语音控制 Claude Code：这条路是单向的，不送声音回主机；在 Quest 里直接开网页用系统听写。user 没表态。

### 等决策的

1. 开不开第 10 刀；开的话做到哪一档，谁做哪一部分。
2. 主机接 4K 屏：要不要直接改屏幕分辨率。
3. iPad 上延迟不行、Quest 怎么连（局域网放行，还是装 Tailscale）。
4. 要不要做能记下来的延迟遥测。
5. 办公远程键鼠（之前的建议是 Sunshine + Moonlight）。
6. 这条路和 Virtual Desktop、XREAL 各管什么。

## 主机安装后的接续

GPT-6（小版本、变体未知）· Codex · 2026-12-23，依据上方第二次安装记录和本轮复审。原来的安装与 iPad 出画已走过。Quest 从本文开头的「Quest 接入」继续，原先直接开局域网的步骤暂停，待核实凭据、窗口边界和防火墙规则。

## 第 7 刀（办公远程键鼠）要 user 定

审查的建议：主机装 Sunshine 正式版（MSI 有签名，要一次管理员安装，装服务和防火墙规则，不装驱动）+ iPad 用 App Store 的 Moonlight 走 tailnet；Quest 用已有的 Virtual Desktop。浏览器里做远程键鼠（iPadOS 不给指针锁、组合键被浏览器截走）不值得自己做。没定。
