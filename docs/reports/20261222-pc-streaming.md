# 把游戏 PC 放进 RealHome，也能单独用浏览器接

> GPT-6（小版本、变体未知）· Codex · 2026-12-22。给 Fable 的调研与审查底稿。依据为仓主本轮需求、随后两条补充、RealHome 本地 main `a5c6ea6` 与下列上游资料。仅提案，未选定依赖、装机、开放网络或做真机验收。

> 同日补充 · GPT-6（小版本、变体未知）· Codex。仓主随后询问 Piik，并希望减少技术研究和干预。审查后建议**先用 Piik 试一次只看游戏窗口**，原稿 `2042cdb` 中排第一的 Moonlight‑Web 改为备选。顺序是作者建议，仓主没有指定框架。

## Fable 从这里接

优先交付一次能反复使用的开局体验。评估时把首次配置、下次开局、出错恢复各自要做的操作分开记。先找最短的可用路径。现成工具如果已经好用，可以交付经过验证的配置与使用方法。日常仍要重选窗口或频繁授权时，找出具体多余的步骤再决定写多少代码。普通浏览器应能独立使用，房间内大屏可后接。

先按本轮派工范围做安全审查。选型、对照实验、可逆实现细节由接手者根据证据判断。无 GPD 或 Quest 时，先用合成画面验证连接、权限、撤销与恢复，单独列明真机未知项。需要人参与时，一次汇总还缺的设备操作或授权。最终给出能用的路径、实测结果和剩余限制。

## 先把一场狩猎打完

仓主已确认由 GPD 核显跑 PC 版《怪物猎人：世界》和日常桌面，Xbox 手柄必需，Quest 和普通屏幕都应能接。日常目标是「即开即用」。优先把配置从每次使用挪到首次配对。希望试 RealHome，也希望摘掉头显继续用。下面假设 Windows、家中局域网、手柄够得着 GPD。商店、具体芯片、Windows 版本、Quest 型号和路由环境尚未确认。[Pocket 4](https://www.gpd.hk/newsinfo/986170.html?templateId=21804) 与 [WIN 4](https://www.gpd.hk/gpdwin42025techspecs) 有不同配置，先读实际设备型号再选编码器。

**建议让 Xbox 一直连 GPD。** 游戏在原来的 Windows 会话里跑，手柄经 USB 或原有无线连接直接进游戏。画面发给一个接收端。断开接收端时游戏照常运行，手柄仍在操纵角色，联机中没有自动暂停保障。两名玩家各自运行兼容版本，通过游戏本身联机，串流只换本人的显示器。[Steam 商店](https://store.steampowered.com/app/582010/Monster_Hunter_World/)列出合作、Xbox 手柄及部分控制器支持，启动器偶尔需要键鼠也要测，不能预设商店或跨版本互通。

| 入口 | 日常操作目标 | 主机实际允许 |
|---|---|---|
| 看游戏 | GPD 开游戏时一并允许投屏，接收端点已记住的屏幕。可选进入房间 | 当次指定源的画面。手柄、耳机留在 GPD。接收端无输入权 |
| 用桌面 | 同屋键鼠也可直连。需要异地键鼠时，在 GPD 单独同意本次控制 | 当前已解锁用户的普通桌面，键鼠可操作应用。锁屏、提权界面、凭据输入留在本机 |
| 离主机太远 | 经另一次测试后才给「远端手柄」 | 仅一路手柄，禁键鼠。必须实测双摇杆、模拟扳机和断线归零 |
| 结束 | 接收端退出或 GPD 托盘停止 | 停流、释放远程输入、撤销许可，保留游戏进程。主机上始终看得出谁在看 |

首轮建议验证**当前桌面**。跨公网、远程开机与解锁、多屏切换、文件传输、麦克风回传暂缓。游戏声音先用直连耳机，主机端关闭音频采集和发送，接收端静音仍会传音频。若要头显发声，先证实能单独选择允许传输的游戏音轨，符合家族音频约束再开。纯网页在主机用 [getDisplayMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia) 每次都要用户触发、选源，系统音频可用性也不固定，长期方案需要 PC 端软件。

## 最小的实物试验

1. **先测本地。** GPD 插电，保留现有功耗、散热和驱动设置。在同一训练场做转镜头、翻滚、连击，再跑有特效的任务。记实际渲染分辨率、FPS、帧时间尾部和热稳态。若本地已不稳，先降游戏画质或锁到能稳的帧率。串流会增加采集和编码负担，不能提高本机算力。
2. **有现成客户端就拿来做对照。** 现有 Steam 或 Meta 链路若能出画，沿用同一场景测一次，不再为它做第二套入口。没有客户端就用本机屏，普通显示器直接接视频输出。只为大屏时，支持 DP 视频输出的 USB-C 可试[兼容的 XREAL 直连](https://tutorials.xreal.com/docs/glasses/pro-plus/first-use/setup/)，先核对具体眼镜。Quest 可选 [HDMI Link](https://www.meta.com/blog/hdmi-link-launch/)，GPD 输出 HDMI，经能实际采集 1080p60 的 UVC/UAC 采集卡和 USB 3 接头显。选静音并核实音源。无需无线串流服务，仍有采集与显示延迟，需布线，也进不了 RealHome 的房间。
3. **一次只试一个网页候选。** 先评估下节的 Piik。先在隔离的测试 Windows 和普通浏览器用无私人内容的画面验证权限，再到 GPD、Quest 浏览器平面页。若候选达标，第一版就停在独立网页。安装器、权限或内网限制不合格就换路径，别花几周改一个远控服务。
4. **只有画面进房间确实值得时再加 WebXR。** 同样的视频先测平面，再测轻量房间。任一阶段慢，保留上一阶段入口。网页只能做到办公时，游戏保留直连或原生客户端。

## 首试 Piik，保留两种 Moonlight 网页方案

### TNTcraftHIM/Piik

[Piik v3.2.1](https://github.com/TNTcraftHIM/Piik/releases/tag/v3.2.1) 的 [Windows 采集端](https://raw.githubusercontent.com/TNTcraftHIM/Piik/v3.2.1/crates/native/README.md)用 Windows Graphics Capture 抓窗口，D3D11 转换，支持 H.264 硬编和 WebRTC。它和 Moonlight‑Web 共享部分底层技术，各自处理信令、入房和输入授权。无需叠装 Sunshine 或再部署 Piik Server。若集成，先查接收端取得媒体轨的位置，不能假定协议、接口或认证可互换。

1. **只看。** 在 [Piik App](https://piik.tv/docs/zh/app) 明确选局域网访问，建有准入限制的私有房间。核查实际监听、地址、外联及访问范围，不用公共演示站、自动公网隧道或路由器映射。先共享测试窗口，关闭源声音、语音及远控。用未批准的第二台设备验证无法看到画面。Xbox 直接连 GPD，不需要为此安装虚拟手柄。
2. **再进。** 普通浏览器和 Quest 平面页分别验证证书、进房观看、断线、关闭观看页、重开主机分享页和重启。按[播放说明](https://piik.tv/docs/zh/sharing)，接收端停看不影响主机的分享，主机刷新或关闭发起分享的页面则会结束采集，房间仍可保留。记录是否每次都得回 GPD 点分享。实测是否回退到软件编码、播放缓冲增加多少延迟。
3. **办公另测。** [远控说明](https://github.com/TNTcraftHIM/Piik/blob/v3.2.1/docs/guide/remote-control.zh-CN.md)要求用于控制的浏览器处于 HTTPS 或 localhost。选每次询问，拒绝观众自动取得控制。新分享不自动启用控制。获准时可同时获得键鼠和受支持的手柄输入，不能把它当作仅手柄权限。实测切源、断开、锁屏与主机紧急停止。共享窗口的边界不能保证限制所有键盘操作。
4. **何时换。** 若主要卡在反复选源，先核查能否由 GPD 本地一键发起。若传输延迟过高，同条件用原生 Moonlight 对照。若需要细分权限，评估下节受限访客。若只想把游戏画面贴进房间而 Piik 必须大改，评估后文 MediaMTX 只读路径。

### 备选 linckosz/moonlight-web

[v0.5.1 说明](https://github.com/linckosz/moonlight-web/blob/v0.5.1/README.md)和[发布记录](https://github.com/linckosz/moonlight-web/releases/tag/v0.5.1)描述了单机采集、硬件编码、浏览器解码和应用快捷方式。它自带 Windows 主机，可以先省去 Sunshine。上游声称的延迟不计入本机成绩。未找到这台 Quest 与 GPD 组合的可靠实测。

**普通配对给得太多。** [安全说明 §6.4](https://github.com/linckosz/moonlight-web/blob/v0.5.1/docs/wiki/06-Security.md)把扫描、发唤醒请求、重启和改主机列表等操作给已配对设备。当前主机已睡时该进程未必可用，这项权限也不能推导出能唤醒自己。[设置 §7](https://github.com/linckosz/moonlight-web/blob/v0.5.1/docs/wiki/07-Settings-Reference.md)还列出默认允许加入会话、默认不要求加入 PIN。应用快捷方式沿用原登录权限。**不在 Quest 留主账号、管理会话或普通配对。**

先在主机的分享面板创建局域网限时 **Viewer** 邀请，接收端用独立访客环境，链接和六位码分开交付。先选测试桌面，主机本地启动游戏。上游允许从主机菜单发起，也允许在已有会话中邀请，须检查是否引起第二路编码。Viewer 只能收看，Gamer 给手柄，Desktop 给键鼠，Full 不用。访客的消息权限由主机工作进程执行，撤权会释放按键。确认所审构建确实开启分享，且访客无法打开主机管理、另启应用或绕过限制。只看仍可能看到整个屏幕，包括切窗、通知、输入法候选和密码管理器。**选择应用卡片不等于仅捕获该窗口。**

试用前需要核对三件事。

- [访客机制](https://github.com/linckosz/moonlight-web/blob/v0.5.1/docs/wiki/06-Security.md)依赖邀请和浏览器 Cookie，限制一个浏览器并不能证明硬件身份。短期可在有效期内重连。最短档为一小时，到期按分钟清理。关标签页、掉线都不会撤销邀请。过期需要重新邀请，不把永久链接放进书签、世界、云端或公开页面。验证撤销时现有流是否真断。
- [Windows 打包说明 §9](https://github.com/linckosz/moonlight-web/blob/v0.5.1/docs/wiki/09-Installers-and-Packaging.md)写明此版本安装器和主程序未签名，会尝试静默安装 ViGEmBus，x64 还涉及虚拟 HID、计划任务和防火墙变更。先核来源、签名、具体构建、驱动必要性、退出与卸载残留。校验下载摘要不能证明发布者身份。**不直接在日用机点过警告**。若不能移除不需要的高权限组件或取得可信构建，换方案。
- 明确拒绝 Internet Access，复查升级保留的设置。关闭 UPnP、自动加入和远程管理，核对 `multi_session_enabled=false`、`share_guests_admin_windows=false`、`lan_http_clients=[]`。查 STUN、引介服务、更新和驱动下载的实际外联，不能用一个“仅内网”开关代替验证。断外网仍能串测试桌面才算局域网可用。联机游戏本身需要联网，分开测。

### 备选与停止条件

| 路径 | 适合验证什么 | 何时不继续 |
|---|---|---|
| [Sunshine](https://docs.lizardbyte.dev/projects/sunshine/latest/index.html) + [Moonlight 原生客户端](https://github.com/moonlight-stream/moonlight-docs/wiki/Setup-Guide) | 有可装应用的电脑、平板或电视时，建立游戏延迟和桌面操控对照。Windows 支持 AMD AMF。先选内置 Desktop，在 GPD 手动启动游戏 | Sunshine 的浏览器界面用于管理与配对。[官方客户端列表](https://github.com/moonlight-stream/moonlight-docs/wiki/Frequently-Asked-Questions)不能证明 Quest 兼容。原生方案不直接提供 Three.js 纹理 |
| [MrCreativ3001/moonlight-web-stream v3.1.0](https://github.com/MrCreativ3001/moonlight-web-stream/releases/tag/v3.1.0) + Sunshine | 已用 Sunshine 时加一个非官方网页网关，部署在 GPD 本机，浏览器用 WebRTC。比换整套采集端省事 | 多一层受信任进程。按[安装说明](https://github.com/MrCreativ3001/moonlight-web-stream)先只在本机完成首位管理员初始化和配对，禁默认用户、公共 STUN 和自动开放。网关能启动或结束会话，须单独验证权限。不能把网关配对凭据交给网页 |
| [OBS](https://mediamtx.org/docs/publish/obs-studio) → 同机 [MediaMTX](https://mediamtx.org/docs/read/webrtc) → 浏览器 | 若最在意只看或只捕获游戏窗口，GPD 用选定源发布到回环地址。浏览器经 WHEP 只读 WebRTC 媒体。可以独立做房间屏幕 | 多一个采集配置，无键鼠控制。试 H.264 禁 B 帧、硬件编码、不二次转码。用[独立发布和只读权限](https://mediamtx.org/docs/features/authentication)，拒绝匿名和其他路径，关录像、回放及无关监听。核对[局域网 ICE 地址与媒体 UDP](https://mediamtx.org/docs/features/webrtc-specific-features)。编码拖慢本机就停 |
| [Virtual Desktop](https://www.vrdesktop.net/) 或已有 [Steam Link](https://store.steampowered.com/remoteplay/) | 已有时作 Quest 大屏手感对照。串二维游戏，不给游戏增加双眼渲染任务 | 仍要开独立客户端。Valve 的头显路径列出 SteamVR 和显卡要求，不用它推断核显一定可用 |

Sunshine 对照也要收权限。按[配置说明](https://docs.lizardbyte.dev/projects/sunshine/v2026.914.233613/md_docs_2configuration.html)，管理限本机 `origin_web_ui_allowed=pc`，UPnP 关闭，局域网加密选强制 `lan_encryption_mode=2`，实测客户端兼容性。仅网关使用时限制到回环并核实防火墙，原生客户端直连时只给获准设备开放必要的流量。只看时主机禁 `keyboard`、`mouse`、`controller`、`native_pen_touch`，清理可启动的应用和命令，只留[无命令的 Desktop](https://docs.lizardbyte.dev/projects/sunshine/v2026.914.233613/md_docs_2getting__started.html)。这些输入开关按全局处理，办公时直接改开会把别的已配对客户端一起放进来。若做不到独占与撤权，停在隔离对照。

## Fable 先审哪几件事

下列是**拟议产品行为**，超出了上游邀约的现成保证。能接受限时邀请就沿用现有界面。只有反复输码确实成为障碍时才做薄薄一层本机授权。不能实现服务端约束的候选，只保留测试用途。

1. **配对和开播分开。** 初次在 GPD 面前确认接收设备，保存可单独吊销的低权限配对记录。接收端只记干净的固定入口和显示偏好。平常主机处于关闭状态。点击本机「投到我的屏幕」时才临时允许已选接收端读取当前源，接收端点一次即可接回。新设备、换源、改远程键鼠都要主机明确同意。办公桌面能操作终端、邮箱和已登录的浏览器，按本机用户权限对待。拒绝多个接收端抢占。别让远程键鼠能批准自己的提权请求。
2. **主机负责失效。** 在本机停止、锁屏、切用户、进入安全桌面、超时或撤销时，让原会话失效，停采集、断开现存媒体与输入通道。恢复时重新检查。局域网短暂抖动时先释放远程按键，再在原许可内重连同一设备，不重启游戏，不复用旧输入。页面关掉或失联不能指望最后一个消息必达。主机有独立心跳超时和物理停止入口。移交旧设备、浏览器数据清空时能从 GPD 删除其授权。
3. **睡眠保持离线。** Quest 看见「电脑未开投屏」即可。不给扫描、唤醒、重启、远程解锁和登录前服务。Windows 的[现代待机唤醒源](https://learn.microsoft.com/windows-hardware/design/device-experiences/modern-standby-wake-sources)还与网卡、电源和固件有关，必须测睡眠中点入口会不会叫醒机器。以后真要唤醒，单独评审一个人确认的电源动作，醒后仍锁屏、没有观看许可。LLM 无需常驻，也不接触画面、按键或凭据。
4. **只让接收端看见专用地址。** 推荐主机在可信家庭网络提供 HTTPS，同一私有源供应接收页面和它所需的接口，管理面仅本机，验证 IPv4、IPv6、访客网和其他网卡的隔离。无端口转发。浏览器信令 HTTPS/WSS 和 WebRTC 媒体要分别验证，HTTP 反代不自动转发 UDP。校验 Host、Origin、会话、动作和到期状态，参照 [OWASP WebSocket 指引](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)。不能仅靠前端隐藏按钮。审查公网外联和日志，保留局部计数即可。
5. **把证书当作首次体验的一部分。** 默认自签证书无法保证 Quest 信任、安装 PWA 或进入 XR。优先使用已有可信内网 HTTPS，若没有，可评估自有域名、内网 DNS 指向私有地址及 [DNS-01](https://letsencrypt.org/docs/challenge-types/) 自动续期。需有域名控制权，证书名可能公开，勿用真实主机名。核对外部服务授权。证书或内网解析做不通，退回直连或原生，不以忽略证书、裸 HTTP、开公网或安装陌生根证书解决。

建议把「一键」放在 GPD 开游戏的动作上。保留原来的本地启动项，另做一个可选的「玩并投屏」启动项，只能启动固定应用、放行一台已登记设备看画面，随游戏结束收回。主机只在 Windows 用户登录后待命。现成访客邀请没有证明支持这一流程，先查是否有窄权限的本机接口。若只能把管理员令牌放进网页，就不做快捷启动。离线网页只显示未连接的空屏。

## RealHome 接法

**先分开运行。** 普通设备独立打开私有接收页，Quest 先用二维窗口。若要从 RealHome 进入，先在平面菜单显式导航到已确认的私有入口，不带票据、不传来路，外部窗口隔离 opener。已经在沉浸态时先退出。只为打开网页无须改引擎。公开站点不开机探测内网，不让 glb、世界名或同步元数据指定连接目标。Chrome 已有[本地网络访问权限](https://developer.chrome.com/blog/local-network-access)，Quest 对应版本、主页安装、全屏和音频手势要单测。

**房间里出现屏幕需要另一种集成。** 在私有源运行最小的 RealHome 构建和已审过的接收逻辑，共用同一条流。首版用内置轻量房间，不同步世界库，不带云登录，也不要把完整的主机管理应用并进 RealHome。换源后已有 PWA 的存储与登录不会自动跟来。若要同一份自制房间，先手工导入一次。跨源网页或 iframe 无法直接充当 WebGL 视频纹理。

| 接点，基于 `a5c6ea6` | 建议 |
|---|---|
| [启动与入场](../../src/app.js#L120)、[入场手势](../../src/app.js#L385)、[现有菜单](../../index.html#L182) | 首页仍直接显示世界。用户点屏幕后才加载串流模块。先出平面首帧，再由明确手势进入 [immersive-vr](https://developer.mozilla.org/en-US/docs/Web/API/XRSystem/requestSession)。不要在异步握手后假设还有手势，处理[播放被拒](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)。保留二维独立入口，绕开现有自动进 VR 或锁鼠标的分支 |
| [Moonlight‑Web 专用传输表 §5](https://github.com/linckosz/moonlight-web/blob/v0.5.1/docs/wiki/05-Streaming-and-Transports.md)、[本仓 VideoTexture](../../src/vendor/three/build/three.core.js#L29423) | 若走 Piik，先确认接收页的媒体流能否交给视频元素。若走 Moonlight‑Web，进场实验明确选 `webrtc-media-udp`、H.264，拿真实媒体流接 `video.srcObject`。默认优先走的 `webrtc-dc-udp` 经 WebCodecs 到 canvas，拿不到同样的视频轨。先验证受限访客能选模式、能在同一页拿到媒体轨，协议和许可均允许。再用相同媒体模式复测平面作对照。若须大改上游，改试 [MediaMTX reader 的 onTrack](https://mediamtx.org/docs/read/web-browsers) 或留在平面 |
| [场景与销毁](../../src/scene.js#L75)、[主循环](../../src/app.js#L1191)、[单次渲染决定](../adr/0001-single-pass-render-no-vr-two-pass.md) | 用单块固定在房间的平面、VideoTexture、MeshBasicMaterial，实测 sRGB，按实帧宽高比留边。屏幕由运行时拥有，与 worldRoot 并列，切世界主动撤下。不要给每眼再开一套解码、复制 canvas 像素或添加第二次渲染。第一版只在平面菜单定位置与尺寸。验证遮挡、文字清晰度和头动稳定性 |
| [平面控制](../../src/controls.js#L16)、[XR 控制](../../src/xrControls.js#L65)、[逐帧输入与重载](../../src/app.js#L1214) | 给房间和远程会话明确的输入焦点。现有键盘全局监听、鼠标锁定、平面手柄转头与行走、XR 未知手别兼作双手快捷键都要管。远控时房间收到中立输入，保留头部追踪、物理和本地退出。手柄直连 GPD 时不要等待网页找到手柄。勿转发 Quest Touch 或把它当 Xbox |
| [XR 事件](../../src/app.js#L185)、[启动失败恢复](../../src/glResilience.js)、[错误显示](../../index.html#L39) | 监听断线、页面隐藏、失焦、[XR visible-blurred / hidden](https://developer.mozilla.org/en-US/docs/Web/API/XRSession/visibilitychange_event)、摘机、会话结束、切世界和运行中 WebGL 丢失。释放按键和指针，立刻遮黑、停声、关会话，清轨道、纹理和事件。防旧连接异步回调复活。启动重试只恢复外壳，不自动恢复控制。错误栏不给出含令牌的 URL |
| [离线缓存](../../service-worker.js#L91)、[部署清单](../../.github/workflows/deploy.yml) | 两种 SW 都会写入成功的普通同源 GET，读取时忽略查询串。独立接收页先不用 RealHome 的 SW。私有构建若复用，缓存只准静态外壳，会话、信令、邀请、诊断全部网络直通并加 no-store。不要把令牌、图像或按键放进 Cache、IDB、世界、云姿态或日志。现有 GitHub Pages 只放静态文件，开发与正式同源，不能靠路径隔离权限 |

[Piik 自有代码](https://github.com/TNTcraftHIM/Piik#license)采用 MIT，依赖另计。两个 Moonlight 网页项目的 GPL-3.0 代码先独立运行。若要抽取客户端、修改或随私有构建以外的页面分发，先核对所选版本的许可证、依赖和源码交付安排。家族约定要求依赖随仓，改缓存或图库前先读家族模式库。范围不包括推送或发布。

### Quest 手柄前例

家族已有二维浏览器里「蓝牙手柄变成键盘导航」的记录。[Meta 支持页](https://www.meta.com/help/quest/3644196869183457/)也建议排查游戏手柄的注视光标。只有选择远端手柄时才检测。按键激活后，若刚同按 View + Menu，5 秒内手柄消失，或无手柄、只有方向键等导航输入且 2.5 秒内没有打字键，给一次可关闭的提示。先检查“使用注视光标”，View + Menu 的切换行为按系统版本实测。滚轮单独不足为据。别把键盘导航猜成完整 Xbox 输入，更不能靠它补模拟量。二维浏览器、主屏入口和沉浸模式分别测枚举、B 键返回、摇杆、扳机、震动、断开、重连与双输入。最近的一次家族测试只能证明提示规则和节拍换算。

## 真机验收顺序

以下数值是首轮**建议目标**，没有这台设备的跑分。优先保住本地帧时间、操作和整场稳定性。先让 GPD 有线接路由器，Quest 在近处用 5 GHz 或更好的实测链路。只能双无线时单列成绩。保持分辨率、画质、供电、训练动作一致，一次只换一个条件。

| 次序 | 测法 | 继续的条件 |
|---|---|---|
| 本地 → 编码 | 同场景各 10 分钟。优先试 H.264 SDR、720p60、约 8–12 Mbps，确认实际使用 AMF 硬编。本地稳 30 就按 30 单独对照，别把重复帧计作 60。再试 1080p60、约 15–25 Mbps | 游戏帧时间 p95 比无串流增加不超过约 10%，无持续降频或编码积压。否则先降源负载和输出，仍不行用有线 |
| 普通屏 → Quest 平面 → 房间 | 每档热机后，做 30 次相同翻滚或菜单切换。另做 5–10 分钟连续转镜。测实际刷新率、跳帧和最长冻结。60 fps 视频在 72 Hz 屏有不均匀节拍，切换可用的刷新档做对照 | 接收端相对本机屏新增显示延迟暂取 p50 ≤ 35 ms、p95 ≤ 55 ms。进房相对平面再增加尽量不超过一帧。游戏手感或稳定性不过就停在上一档 |
| 联机、声音、断线 | 合格路径跑一场至少 30 分钟的实际联机。统计意外断流、超过 100 ms 的冻结、声画漂移和重复输入。故障演练另在训练区做，断网、摘机、杀页面、锁屏、撤权、第二台设备抢占各一次 | 正常一场零断流、零卡键、零双按，长冻结逐次复核。掉流后游戏进程与手柄仍在。失权后旧连接不能看或控制。主机离线时原 RealHome 仍可进入缓存世界 |
| 办公和日常启动 | 普通桌面读小字、滚动、拖选、中文输入法、组合键、鼠标边缘、切窗口和缩放。试浏览器保留键，禁剪贴板时也应能打字。热启动连续 10 次，另测重启与邀请过期 | 许可有效时目标为点一次、5 秒内见可用画面，无需重配。分别记主机和接收端动作次数。若键盘被系统截走，保留主机键鼠或原生客户端，标明缺失能力 |

**测量方法。** 用同一台高速相机同时拍本机和接收屏的同一变化，Quest 经镜片取景。240 fps 每格约 4.17 ms，逐次相减再算分位数。只能分开拍时记录按键到像素的完整分布，标出测量误差。不要取头显投屏录像代替镜片，也不要把网络往返时延当作按键到像素的总延迟。拍摄限合成标记或训练画面，不留真实办公内容。

原生 PC 客户端可用统计浮层。浏览器 RTP 路每秒取 [getStats](https://www.w3.org/TR/webrtc-stats/) 差分，记丢包、解码帧、丢帧和冻结。队列均值为 `ΔjitterBufferDelay / ΔjitterBufferEmittedCount`，解码均值为 `ΔtotalDecodeTime / ΔframesDecoded`，秒转毫秒，零分母或换轨跳过。另测 [视频帧回调](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback) 和 XR 帧间隔。DataChannel 路按播放器自己的解码和呈现统计，缺数据写未知。把「本地也掉帧」「接收端才掉」「只有房间掉」「只有联机掉」分开，依次查主机、网络与解码、场景负载和游戏联机链路。

**本次证据边界。** RealHome 的 `node test/run.mjs` 14 项通过。另以 Node VM 加内存假缓存驱动现有 SW，模拟同源 `GET /pc/session` 和开发路径，成功响应即使带 no-store 也写缓存并能离线重读，跨源 GET 与 POST 跳过。与 [Cache API 行为](https://developer.mozilla.org/en-US/docs/Web/API/Cache)相符。现有站点没有这个接口。家族手柄提示 8 项与节拍 1 项通过。没有安装候选、接触真实桌面或测到任何端到端延迟。首个审查结论应是允许哪个构建在隔离环境试用，随后才是是否值得接入房间。
